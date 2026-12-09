import { EventStatus, RegistrationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  clampPriceCents,
  createRegistrationSchema,
  generateConfirmationCode,
  isActiveRegistrationStatus,
  safePercent,
} from "@/lib/sharedHelpers";
import {
  evaluateAndUpgradeBadgeAccess,
  upsertAttendeeAndBadge,
} from "@/modules/attendeeRegistry";
import {
  computeDemandSurgeFactor,
  computeEventFinancialHealth,
} from "@/modules/eventAnalytics";
import {
  getEventQuickSummary,
  reconcileEventStatusFromInventory,
} from "@/modules/eventHub";
import {
  computeSponsorSubsidyPerTicket,
  getEventSponsorPerksSummary,
  matchCompanyToSponsorTier,
} from "@/modules/sponsorRelations";
import {
  auditVenueCapacityAgainstTiers,
  calculateVenueOverhead,
} from "@/modules/venueCoordinator";

export interface DynamicTierQuote {
  ticketTierId: string;
  tierName: string;
  basePriceCents: number;
  surgeMultiplier: number;
  sponsorSubsidyCents: number;
  earlyBirdDiscountCents: number;
  effectivePriceCents: number;
  remainingSeats: number;
  fillPercent: number;
}

export async function computeDynamicTierPrice(
  ticketTierId: string
): Promise<DynamicTierQuote> {
  const tier = await prisma.ticketTier.findUnique({
    where: { id: ticketTierId },
    include: { event: true },
  });

  if (!tier) {
    throw new Error("Ticket tier not found.");
  }

  const [surgeMultiplier, sponsorSubsidyCents, venueOverhead] =
    await Promise.all([
      computeDemandSurgeFactor(tier.eventId),
      computeSponsorSubsidyPerTicket(tier.eventId),
      calculateVenueOverhead(
        tier.event.venueId,
        tier.event.startsAt,
        tier.event.endsAt,
        tier.eventId
      ),
    ]);

  const now = new Date();
  const isEarlyBird =
    tier.earlyBirdUntil !== null && now.getTime() < tier.earlyBirdUntil.getTime();
  const earlyBirdDiscountCents = isEarlyBird
    ? Math.round(tier.priceCents * 0.12)
    : 0;

  // Venue overhead pressure adds a minor venue recovery fee on VIP passes when overhead is high
  const venueRecoveryCents =
    tier.includesVipLounge && venueOverhead.netOverheadCents > 2500000
      ? 2500
      : 0;

  const surgedBase = Math.round(tier.priceCents * surgeMultiplier);
  const effectivePriceCents = clampPriceCents(
    surgedBase + venueRecoveryCents - earlyBirdDiscountCents - sponsorSubsidyCents,
    tier.priceCents === 0 ? 0 : 2500
  );

  return {
    ticketTierId: tier.id,
    tierName: tier.name,
    basePriceCents: tier.priceCents,
    surgeMultiplier,
    sponsorSubsidyCents,
    earlyBirdDiscountCents,
    effectivePriceCents,
    remainingSeats: Math.max(0, tier.quota - tier.soldCount),
    fillPercent: safePercent(tier.soldCount, tier.quota),
  };
}

export async function registerAttendeeForTier(rawInput: unknown) {
  const parsed = createRegistrationSchema.parse(rawInput);

  const [eventSummary, tier] = await Promise.all([
    getEventQuickSummary(parsed.eventId),
    prisma.ticketTier.findUnique({ where: { id: parsed.ticketTierId } }),
  ]);

  if (!eventSummary) {
    throw new Error("Event not found.");
  }
  if (!tier || tier.eventId !== parsed.eventId) {
    throw new Error("Ticket tier does not belong to the selected event.");
  }
  if (eventSummary.status === EventStatus.CANCELLED) {
    throw new Error("Cannot register for a cancelled event.");
  }

  const [quote, capacityAudit, attendeeWithBadge, sponsorMatch] =
    await Promise.all([
      computeDynamicTierPrice(tier.id),
      auditVenueCapacityAgainstTiers(parsed.eventId),
      upsertAttendeeAndBadge({
        fullName: parsed.fullName,
        email: parsed.email,
        company: parsed.company,
        jobTitle: parsed.jobTitle,
        dietaryNotes: parsed.dietaryNotes,
      }),
      matchCompanyToSponsorTier(parsed.company ?? parsed.email, parsed.eventId),
    ]);

  const existingReg = await prisma.registration.findUnique({
    where: {
      eventId_attendeeId: {
        eventId: parsed.eventId,
        attendeeId: attendeeWithBadge.id,
      },
    },
  });

  if (existingReg && existingReg.status !== RegistrationStatus.CANCELLED) {
    throw new Error("This attendee is already registered for this event.");
  }

  const seatsAvailableInTier = tier.soldCount < tier.quota;
  const venueHasSpace = !capacityAudit.overCapacity || sponsorMatch !== null;
  const nextStatus =
    seatsAvailableInTier && venueHasSpace
      ? RegistrationStatus.CONFIRMED
      : RegistrationStatus.WAITLISTED;

  // Sponsor employees get 50% off VIP or general pricing via sponsor partnership perk
  const paidCents = sponsorMatch
    ? clampPriceCents(Math.round(quote.effectivePriceCents * 0.5), 0)
    : quote.effectivePriceCents;

  const registration = existingReg
    ? await prisma.registration.update({
        where: { id: existingReg.id },
        data: {
          ticketTierId: tier.id,
          status: nextStatus,
          paidCents,
          checkedInAt: null,
        },
        include: {
          attendee: { include: { badge: true } },
          ticketTier: true,
          event: true,
        },
      })
    : await prisma.registration.create({
        data: {
          eventId: parsed.eventId,
          ticketTierId: tier.id,
          attendeeId: attendeeWithBadge.id,
          status: nextStatus,
          paidCents,
          confirmationCode: generateConfirmationCode(eventSummary.slug),
        },
        include: {
          attendee: { include: { badge: true } },
          ticketTier: true,
          event: true,
        },
      });

  if (nextStatus === RegistrationStatus.CONFIRMED) {
    await prisma.ticketTier.update({
      where: { id: tier.id },
      data: { soldCount: { increment: 1 } },
    });
  }

  // Tightly coupled cascades across attendeeRegistry, eventHub, and eventAnalytics
  const [upgradedBadge, inventory, financials] = await Promise.all([
    evaluateAndUpgradeBadgeAccess(attendeeWithBadge.id, parsed.eventId),
    recalculateEventInventoryState(parsed.eventId),
    computeEventFinancialHealth(parsed.eventId),
  ]);

  return {
    registration,
    quote,
    upgradedBadge,
    inventory,
    financials,
    sponsorDiscountApplied: sponsorMatch !== null,
  };
}

export async function cancelRegistrationAndRebalance(registrationId: string) {
  const existing = await prisma.registration.findUnique({
    where: { id: registrationId },
    include: { ticketTier: true },
  });

  if (!existing) {
    throw new Error("Registration not found.");
  }

  const wasCountingAgainstQuota = isActiveRegistrationStatus(existing.status);

  const updated = await prisma.registration.update({
    where: { id: registrationId },
    data: { status: RegistrationStatus.CANCELLED },
    include: {
      attendee: { include: { badge: true } },
      ticketTier: true,
      event: true,
    },
  });

  if (wasCountingAgainstQuota && existing.ticketTier.soldCount > 0) {
    await prisma.ticketTier.update({
      where: { id: existing.ticketTierId },
      data: { soldCount: { decrement: 1 } },
    });
  }

  const [inventory, badge] = await Promise.all([
    recalculateEventInventoryState(existing.eventId),
    evaluateAndUpgradeBadgeAccess(existing.attendeeId, existing.eventId),
  ]);

  return {
    registration: updated,
    inventory,
    badge,
  };
}

export async function listRegistrationsEnriched(eventId?: string) {
  const registrations = await prisma.registration.findMany({
    where: eventId ? { eventId } : undefined,
    include: {
      event: { include: { venue: true } },
      ticketTier: true,
      attendee: { include: { badge: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const enriched = await Promise.all(
    registrations.map(async (reg) => {
      const [quote, sponsorPerks, eventSummary] = await Promise.all([
        computeDynamicTierPrice(reg.ticketTierId),
        getEventSponsorPerksSummary(reg.eventId),
        getEventQuickSummary(reg.eventId),
      ]);

      return {
        ...reg,
        currentDynamicPriceCents: quote.effectivePriceCents,
        sponsorSubsidyCents: sponsorPerks.subsidyPerTicketCents,
        eventStatus: eventSummary?.status ?? reg.event.status,
      };
    })
  );

  return enriched;
}

export async function allocateSponsorComplimentaryTiers(
  eventId: string,
  sponsorName: string,
  vipPassAllocation: number
) {
  const tiers = await prisma.ticketTier.findMany({
    where: { eventId },
    orderBy: { priceCents: "desc" },
  });

  const vipTier = tiers.find((t) => t.includesVipLounge) ?? tiers[0];
  if (!vipTier) {
    return {
      allocated: false,
      reason: `No ticket tiers available for ${sponsorName} VIP passes.`,
    };
  }

  const audit = await auditVenueCapacityAgainstTiers(eventId);
  const bump =
    !audit.overCapacity && vipPassAllocation > 0
      ? Math.min(vipPassAllocation, Math.max(0, audit.remainingVenueHeadroom))
      : 0;

  if (bump > 0) {
    await prisma.ticketTier.update({
      where: { id: vipTier.id },
      data: { quota: { increment: bump } },
    });
  }

  const inventory = await recalculateEventInventoryState(eventId);
  return {
    allocated: true,
    tierId: vipTier.id,
    tierName: vipTier.name,
    quotaAdjustedBy: bump,
    inventory,
  };
}

export async function recalculateEventInventoryState(eventId: string): Promise<{
  totalQuota: number;
  totalSold: number;
  remainingSeats: number;
  fillRatePercent: number;
  reconciledStatus: EventStatus;
}> {
  const tiers = await prisma.ticketTier.findMany({
    where: { eventId },
  });

  const totalQuota = tiers.reduce((acc, t) => acc + t.quota, 0);
  const totalSold = tiers.reduce((acc, t) => acc + t.soldCount, 0);
  const remainingSeats = Math.max(0, totalQuota - totalSold);
  const fillRatePercent = safePercent(totalSold, totalQuota);

  const reconciledStatus = await reconcileEventStatusFromInventory(
    eventId,
    totalSold,
    totalQuota
  );

  return {
    totalQuota,
    totalSold,
    remainingSeats,
    fillRatePercent,
    reconciledStatus,
  };
}
