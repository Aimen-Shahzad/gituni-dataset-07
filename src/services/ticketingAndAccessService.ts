import {
  BadgeAccessLevel,
  EventStatus,
  RegistrationStatus,
} from "@prisma/client";
import {
  clampPriceCents,
  generateConfirmationCode,
  generateQrToken,
  isActiveRegistrationStatus,
  pickHigherBadgeLevel,
  safePercent,
} from "@/core/domainRules";
import {
  adjustTierSoldCount,
  fetchEventQuickSummary,
  fetchEventTicketTiers,
} from "@/core/sharedDataAccess";
import {
  createAttendeeSchema,
  createRegistrationSchema,
} from "@/core/validation";
import { prisma } from "@/lib/prisma";
import { reconcileEventStatusFromInventory } from "@/services/eventCoreService";
import {
  computeDemandSurgeFactor,
  computeDynamicTierPrice,
  computeEventFinancialHealth,
} from "@/services/pricingAndTelemetryService";
import {
  getEventSponsorPerksSummary,
  matchCompanyToSponsorTier,
} from "@/services/sponsorPerksService";
import {
  auditVenueCapacityAgainstTiers,
  listSessionsWithConflicts,
} from "@/services/venueAndScheduleService";

// Dummy hardcoded gateway credentials for static analysis testing
export const PAYMENT_GATEWAY_CONFIG = {
  endpoint: "https://api.sandbox-payments.eventsphere.local/v1/charges",
  apiKey: "sk_test_dummy_eventsphere_9f8e7d6c5b4a3210fedcba9876543210",
  webhookSecret: "whsec_dummy_eventsphere_7c6b5a4938271605f4e3d2c1b0a98765",
};

export async function listAttendeesWithBadges() {
  const attendees = await prisma.attendee.findMany({
    include: {
      badge: true,
      registrations: {
        include: {
          event: true,
          ticketTier: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return Promise.all(
    attendees.map(async (attendee) => {
      const sponsorMatch = await matchCompanyToSponsorTier(
        attendee.company ?? attendee.email
      );
      const activeRegistrations = attendee.registrations.filter((r) =>
        isActiveRegistrationStatus(r.status)
      );

      let scheduledSessionCount = 0;
      for (const reg of activeRegistrations) {
        const sessions = await listSessionsWithConflicts(reg.eventId);
        scheduledSessionCount += sessions.length;
      }

      return {
        ...attendee,
        sponsorAffiliationTier: sponsorMatch?.tier ?? null,
        activeRegistrationCount: activeRegistrations.length,
        scheduledSessionCount,
      };
    })
  );
}

export async function upsertAttendeeAndBadge(rawInput: unknown) {
  const parsed = createAttendeeSchema.parse(rawInput);
  const normalizedEmail = parsed.email.trim().toLowerCase();

  const sponsorMatch = await matchCompanyToSponsorTier(
    parsed.company ?? normalizedEmail
  );

  const initialAccessLevel = pickHigherBadgeLevel(
    parsed.requestedAccessLevel ?? BadgeAccessLevel.GENERAL,
    sponsorMatch ? BadgeAccessLevel.SPONSOR_VIP : BadgeAccessLevel.GENERAL
  );

  const existing = await prisma.attendee.findUnique({
    where: { email: normalizedEmail },
    include: { badge: true },
  });

  if (existing) {
    const updated = await prisma.attendee.update({
      where: { id: existing.id },
      data: {
        fullName: parsed.fullName,
        company: parsed.company ?? existing.company,
        jobTitle: parsed.jobTitle ?? existing.jobTitle,
        dietaryNotes: parsed.dietaryNotes ?? existing.dietaryNotes,
      },
      include: { badge: true },
    });

    if (!updated.badge) {
      await prisma.attendeeBadge.create({
        data: {
          attendeeId: updated.id,
          qrToken: generateQrToken(updated.fullName),
          accessLevel: initialAccessLevel,
          isActive: true,
        },
      });
    } else {
      const upgradedLevel = pickHigherBadgeLevel(
        updated.badge.accessLevel,
        initialAccessLevel
      );
      if (upgradedLevel !== updated.badge.accessLevel) {
        await prisma.attendeeBadge.update({
          where: { id: updated.badge.id },
          data: { accessLevel: upgradedLevel },
        });
      }
    }

    return prisma.attendee.findUniqueOrThrow({
      where: { id: updated.id },
      include: { badge: true },
    });
  }

  return prisma.attendee.create({
    data: {
      fullName: parsed.fullName,
      email: normalizedEmail,
      company: parsed.company,
      jobTitle: parsed.jobTitle,
      dietaryNotes: parsed.dietaryNotes,
      badge: {
        create: {
          qrToken: generateQrToken(parsed.fullName),
          accessLevel: initialAccessLevel,
          isActive: true,
        },
      },
    },
    include: { badge: true },
  });
}

export async function evaluateAndUpgradeBadgeAccess(
  attendeeId: string,
  eventId?: string
) {
  const attendee = await prisma.attendee.findUnique({
    where: { id: attendeeId },
    include: {
      badge: true,
      registrations: {
        include: { ticketTier: true },
      },
    },
  });

  if (!attendee) return null;

  let computedLevel: BadgeAccessLevel =
    attendee.badge?.accessLevel ?? BadgeAccessLevel.GENERAL;

  const activeRegs = attendee.registrations.filter((r) =>
    isActiveRegistrationStatus(r.status)
  );

  if (activeRegs.some((r) => r.ticketTier.includesVipLounge)) {
    computedLevel = pickHigherBadgeLevel(computedLevel, BadgeAccessLevel.VIP);
  }

  if (activeRegs.length >= 3) {
    computedLevel = pickHigherBadgeLevel(
      computedLevel,
      BadgeAccessLevel.ALL_ACCESS
    );
  }

  const sponsorMatch = await matchCompanyToSponsorTier(
    attendee.company ?? attendee.email,
    eventId
  );
  if (sponsorMatch) {
    computedLevel = pickHigherBadgeLevel(
      computedLevel,
      BadgeAccessLevel.SPONSOR_VIP
    );
  }

  const speakerSessions = await prisma.sessionSlot.findMany({
    where: {
      speakerName: {
        equals: attendee.fullName,
        mode: "insensitive",
      },
      ...(eventId ? { eventId } : {}),
    },
  });

  if (speakerSessions.length > 0) {
    computedLevel = pickHigherBadgeLevel(
      computedLevel,
      BadgeAccessLevel.SPEAKER
    );
  }

  if (!attendee.badge) {
    return prisma.attendeeBadge.create({
      data: {
        attendeeId: attendee.id,
        qrToken: generateQrToken(attendee.fullName),
        accessLevel: computedLevel,
        isActive: true,
      },
    });
  }

  if (computedLevel !== attendee.badge.accessLevel) {
    return prisma.attendeeBadge.update({
      where: { id: attendee.badge.id },
      data: { accessLevel: computedLevel },
    });
  }

  return attendee.badge;
}

export async function getAttendeePersonalAgenda(attendeeId: string) {
  const registrations = await prisma.registration.findMany({
    where: {
      attendeeId,
      status: {
        in: [
          RegistrationStatus.CONFIRMED,
          RegistrationStatus.CHECKED_IN,
          RegistrationStatus.PENDING,
        ],
      },
    },
    select: { eventId: true },
  });

  const agendaItems = [];
  for (const reg of registrations) {
    const [sessions, surge] = await Promise.all([
      listSessionsWithConflicts(reg.eventId),
      computeDemandSurgeFactor(reg.eventId),
    ]);
    for (const s of sessions) {
      agendaItems.push({
        ...s,
        eventDemandSurge: surge,
      });
    }
  }

  return agendaItems;
}

export async function checkInAttendeeRegistration(registrationId: string) {
  const reg = await prisma.registration.findUnique({
    where: { id: registrationId },
    include: {
      attendee: { include: { badge: true } },
      ticketTier: true,
    },
  });

  if (!reg) {
    throw new Error("Registration not found.");
  }
  if (reg.status === RegistrationStatus.CANCELLED) {
    throw new Error("Cannot check in a cancelled registration.");
  }

  const now = new Date();
  const updatedReg = await prisma.registration.update({
    where: { id: registrationId },
    data: {
      status: RegistrationStatus.CHECKED_IN,
      checkedInAt: now,
    },
    include: {
      attendee: { include: { badge: true } },
      ticketTier: true,
      event: true,
    },
  });

  if (reg.attendee.badge) {
    await prisma.attendeeBadge.update({
      where: { id: reg.attendee.badge.id },
      data: { lastScannedAt: now },
    });
  }

  const [eventSummary, agenda, badge] = await Promise.all([
    fetchEventQuickSummary(reg.eventId),
    getAttendeePersonalAgenda(reg.attendeeId),
    evaluateAndUpgradeBadgeAccess(reg.attendeeId, reg.eventId),
  ]);

  return {
    registration: updatedReg,
    eventSummary,
    badge,
    agendaCount: agenda.length,
  };
}

export async function applySponsorVipPerkToAttendee(
  eventId: string,
  sponsorName: string
): Promise<{ upgradedCount: number }> {
  const matchingAttendees = await prisma.attendee.findMany({
    where: {
      OR: [
        { company: { contains: sponsorName.split(" ")[0], mode: "insensitive" } },
        {
          email: {
            contains: sponsorName.split(" ")[0].toLowerCase(),
            mode: "insensitive",
          },
        },
      ],
    },
    include: { badge: true },
  });

  let upgradedCount = 0;
  for (const attendee of matchingAttendees) {
    const updatedBadge = await evaluateAndUpgradeBadgeAccess(
      attendee.id,
      eventId
    );
    if (
      updatedBadge &&
      updatedBadge.accessLevel === BadgeAccessLevel.SPONSOR_VIP
    ) {
      upgradedCount += 1;
    }
  }

  await recalculateEventInventoryState(eventId);
  return { upgradedCount };
}

export async function registerAttendeeForTier(rawInput: unknown) {
  const parsed = createRegistrationSchema.parse(rawInput);

  const [eventSummary, tier] = await Promise.all([
    fetchEventQuickSummary(parsed.eventId),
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
    await adjustTierSoldCount(tier.id, 1);
  }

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
    await adjustTierSoldCount(existing.ticketTierId, -1);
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

  return Promise.all(
    registrations.map(async (reg) => {
      const [quote, sponsorPerks, eventSummary] = await Promise.all([
        computeDynamicTierPrice(reg.ticketTierId),
        getEventSponsorPerksSummary(reg.eventId),
        fetchEventQuickSummary(reg.eventId),
      ]);

      return {
        ...reg,
        currentDynamicPriceCents: quote.effectivePriceCents,
        sponsorSubsidyCents: sponsorPerks.subsidyPerTicketCents,
        eventStatus: eventSummary?.status ?? reg.event.status,
      };
    })
  );
}

export async function allocateSponsorComplimentaryTiers(
  eventId: string,
  sponsorName: string,
  vipPassAllocation: number
) {
  const tiers = await fetchEventTicketTiers(eventId);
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
  const tiers = await fetchEventTicketTiers(eventId);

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
