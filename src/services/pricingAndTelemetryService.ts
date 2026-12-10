import { EventStatus, RegistrationStatus } from "@prisma/client";
import {
  clampPriceCents,
  computeHoursBetween,
  safePercent,
} from "@/core/domainRules";
import {
  fetchActiveEventRegistrations,
  fetchEventQuickSummary,
  fetchEventTicketTiers,
  fetchOrganizersOrdered,
} from "@/core/sharedDataAccess";
import { prisma } from "@/lib/prisma";
import { syncEventReadinessScore } from "@/services/eventCoreService";
import {
  computeSponsorSubsidyPerTicket,
  getEventSponsorPerksSummary,
} from "@/services/sponsorPerksService";
import {
  listAttendeesWithBadges,
  recalculateEventInventoryState,
} from "@/services/ticketingAndAccessService";
import {
  detectRoomAndSpeakerCollisions,
  listVenuesWithUtilization,
} from "@/services/venueAndScheduleService";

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

export async function computeDemandSurgeFactor(
  eventId: string
): Promise<number> {
  const [tiers, checkedInCount, sessionCount] = await Promise.all([
    fetchEventTicketTiers(eventId),
    prisma.registration.count({
      where: { eventId, status: RegistrationStatus.CHECKED_IN },
    }),
    prisma.sessionSlot.count({ where: { eventId } }),
  ]);

  const totalQuota = tiers.reduce((sum, t) => sum + t.quota, 0);
  const totalSold = tiers.reduce((sum, t) => sum + t.soldCount, 0);
  const fillRatio = totalQuota > 0 ? totalSold / totalQuota : 0;

  let factor = 1.0;
  if (fillRatio >= 0.85) factor += 0.25;
  else if (fillRatio >= 0.6) factor += 0.14;
  else if (fillRatio >= 0.35) factor += 0.06;
  else if (fillRatio < 0.1) factor -= 0.05;

  if (sessionCount >= 4) factor += 0.04;
  if (checkedInCount > 0) factor += 0.02;

  return Math.round(Math.max(0.9, Math.min(1.35, factor)) * 100) / 100;
}

export async function calculateVenueOverhead(
  venueId: string,
  startsAt: Date,
  endsAt: Date,
  eventId?: string
): Promise<{
  billableHours: number;
  baseRentalCents: number;
  avSurchargeCents: number;
  sponsorBoothOffsetCents: number;
  netOverheadCents: number;
}> {
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
  });

  if (!venue) {
    return {
      billableHours: 0,
      baseRentalCents: 0,
      avSurchargeCents: 0,
      sponsorBoothOffsetCents: 0,
      netOverheadCents: 0,
    };
  }

  const billableHours = Math.min(72, computeHoursBetween(startsAt, endsAt));
  const baseRentalCents = billableHours * venue.hourlyRateCents;
  const avSurchargeCents = venue.hasAvSuite ? 150000 : 45000;

  let sponsorBoothOffsetCents = 0;
  if (eventId) {
    const sponsorPerks = await getEventSponsorPerksSummary(eventId);
    sponsorBoothOffsetCents = Math.min(
      Math.round(baseRentalCents * 0.35),
      Math.round(sponsorPerks.totalContributionCents * 0.15)
    );
  }

  const netOverheadCents = Math.max(
    0,
    baseRentalCents + avSurchargeCents - sponsorBoothOffsetCents
  );

  return {
    billableHours,
    baseRentalCents,
    avSurchargeCents,
    sponsorBoothOffsetCents,
    netOverheadCents,
  };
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

export async function computeEventFinancialHealth(eventId: string): Promise<{
  ticketRevenueCents: number;
  sponsorRevenueCents: number;
  totalGrossRevenueCents: number;
  venueOverheadCents: number;
  netMarginCents: number;
  marginPercent: number;
  breakevenReached: boolean;
}> {
  const [eventSummary, activeRegistrations, sponsorPerks] = await Promise.all([
    fetchEventQuickSummary(eventId),
    fetchActiveEventRegistrations(eventId),
    getEventSponsorPerksSummary(eventId),
  ]);

  const ticketRevenueCents = activeRegistrations.reduce(
    (sum, r) => sum + r.paidCents,
    0
  );
  const sponsorRevenueCents = sponsorPerks.totalContributionCents;
  const totalGrossRevenueCents = ticketRevenueCents + sponsorRevenueCents;

  const venueOverhead = eventSummary
    ? await calculateVenueOverhead(
        eventSummary.venueId,
        eventSummary.startsAt,
        eventSummary.endsAt,
        eventId
      )
    : { netOverheadCents: 0 };

  const venueOverheadCents = venueOverhead.netOverheadCents;
  const netMarginCents = totalGrossRevenueCents - venueOverheadCents;
  const marginPercent = safePercent(netMarginCents, totalGrossRevenueCents);

  return {
    ticketRevenueCents,
    sponsorRevenueCents,
    totalGrossRevenueCents,
    venueOverheadCents,
    netMarginCents,
    marginPercent,
    breakevenReached: netMarginCents >= 0,
  };
}

export async function computeOrganizerScorecard(organizerId: string) {
  const organizer = await prisma.organizer.findUnique({
    where: { id: organizerId },
    include: { events: true },
  });

  if (!organizer) return null;

  const eventScores = await Promise.all(
    organizer.events.map(async (evt) => {
      const [readiness, financials, inventory] = await Promise.all([
        syncEventReadinessScore(evt.id),
        computeEventFinancialHealth(evt.id),
        recalculateEventInventoryState(evt.id),
      ]);
      return {
        eventId: evt.id,
        title: evt.title,
        readinessScore: readiness.score,
        netMarginCents: financials.netMarginCents,
        fillRatePercent: inventory.fillRatePercent,
      };
    })
  );

  const avgReadiness =
    eventScores.length > 0
      ? Math.round(
          eventScores.reduce((sum, e) => sum + e.readinessScore, 0) /
            eventScores.length
        )
      : 0;

  return {
    organizerId: organizer.id,
    organizerName: organizer.name,
    organization: organizer.organization,
    eventCount: organizer.events.length,
    avgReadinessScore: avgReadiness,
    totalNetMarginCents: eventScores.reduce((s, e) => s + e.netMarginCents, 0),
    events: eventScores,
  };
}

export async function getDashboardTelemetry() {
  const [
    events,
    venues,
    attendees,
    organizers,
    totalSessions,
    totalRegistrations,
    totalSponsors,
  ] = await Promise.all([
    prisma.event.findMany({
      include: {
        venue: true,
        organizer: true,
        ticketTiers: true,
        _count: {
          select: {
            registrations: true,
            sessions: true,
            eventSponsors: true,
          },
        },
      },
      orderBy: { startsAt: "asc" },
    }),
    listVenuesWithUtilization(),
    listAttendeesWithBadges(),
    fetchOrganizersOrdered(),
    prisma.sessionSlot.count(),
    prisma.registration.count({
      where: { status: { not: RegistrationStatus.CANCELLED } },
    }),
    prisma.sponsor.count(),
  ]);

  let totalTicketRevenueCents = 0;
  let totalSponsorRevenueCents = 0;
  let totalVenueOverheadCents = 0;
  let totalCollisions = 0;

  const eventHighlights = await Promise.all(
    events.map(async (event) => {
      const [financials, readiness, collisions, sponsorPerks, inventory] =
        await Promise.all([
          computeEventFinancialHealth(event.id),
          syncEventReadinessScore(event.id),
          detectRoomAndSpeakerCollisions(event.id),
          getEventSponsorPerksSummary(event.id),
          recalculateEventInventoryState(event.id),
        ]);

      totalTicketRevenueCents += financials.ticketRevenueCents;
      totalSponsorRevenueCents += financials.sponsorRevenueCents;
      totalVenueOverheadCents += financials.venueOverheadCents;
      totalCollisions += collisions.length;

      return {
        id: event.id,
        title: event.title,
        slug: event.slug,
        category: event.category,
        status: event.status,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        venueName: event.venue.name,
        venueCity: event.venue.city,
        organizerName: event.organizer.name,
        soldTickets: inventory.totalSold,
        totalQuota: inventory.totalQuota,
        fillRatePercent: inventory.fillRatePercent,
        grossRevenueCents: financials.totalGrossRevenueCents,
        netMarginCents: financials.netMarginCents,
        readinessScore: readiness.score,
        readinessGrade: readiness.grade,
        sponsorCount: sponsorPerks.sponsorCount,
        sessionCount: event._count.sessions,
        collisionCount: collisions.length,
      };
    })
  );

  const publishedCount = events.filter(
    (e) => e.status === EventStatus.PUBLISHED || e.status === EventStatus.SOLD_OUT
  ).length;
  const vipBadgeHolders = attendees.filter(
    (a) =>
      a.badge &&
      ["VIP", "SPONSOR_VIP", "ALL_ACCESS"].includes(a.badge.accessLevel)
  ).length;

  return {
    kpis: {
      totalEvents: events.length,
      publishedCount,
      totalVenues: venues.length,
      totalRegistrations,
      totalAttendees: attendees.length,
      vipBadgeHolders,
      totalSponsors,
      totalSessions,
      totalCollisions,
      totalTicketRevenueCents,
      totalSponsorRevenueCents,
      totalGrossRevenueCents: totalTicketRevenueCents + totalSponsorRevenueCents,
      totalVenueOverheadCents,
      netPortfolioMarginCents:
        totalTicketRevenueCents +
        totalSponsorRevenueCents -
        totalVenueOverheadCents,
    },
    eventHighlights,
    venues,
    organizers,
    couplingSnapshot: getCrossModuleDependencySnapshot(),
  };
}

export function getCrossModuleDependencySnapshot() {
  return [
    {
      module: "services/eventCoreService.ts",
      fanOut: 8,
      imports: [
        "prisma",
        "core/validation",
        "core/domainRules",
        "core/sharedDataAccess",
        "services/pricingAndTelemetryService",
        "services/ticketingAndAccessService",
        "services/venueAndScheduleService",
        "services/sponsorPerksService",
      ],
    },
    {
      module: "services/pricingAndTelemetryService.ts",
      fanOut: 7,
      imports: [
        "prisma",
        "core/domainRules",
        "core/sharedDataAccess",
        "services/eventCoreService",
        "services/ticketingAndAccessService",
        "services/venueAndScheduleService",
        "services/sponsorPerksService",
      ],
    },
    {
      module: "services/ticketingAndAccessService.ts",
      fanOut: 8,
      imports: [
        "prisma",
        "core/validation",
        "core/domainRules",
        "core/sharedDataAccess",
        "services/eventCoreService",
        "services/pricingAndTelemetryService",
        "services/venueAndScheduleService",
        "services/sponsorPerksService",
      ],
    },
    {
      module: "services/venueAndScheduleService.ts",
      fanOut: 8,
      imports: [
        "prisma",
        "core/validation",
        "core/domainRules",
        "core/sharedDataAccess",
        "services/pricingAndTelemetryService",
        "services/ticketingAndAccessService",
        "services/sponsorPerksService",
        "services/eventCoreService",
      ],
    },
    {
      module: "services/sponsorPerksService.ts",
      fanOut: 8,
      imports: [
        "prisma",
        "core/validation",
        "core/domainRules",
        "core/sharedDataAccess",
        "services/eventCoreService",
        "services/pricingAndTelemetryService",
        "services/ticketingAndAccessService",
        "services/venueAndScheduleService",
      ],
    },
    {
      module: "controllers/eventOperationsController.ts",
      fanOut: 4,
      imports: [
        "core/sharedDataAccess",
        "services/eventCoreService",
        "services/venueAndScheduleService",
        "services/pricingAndTelemetryService",
      ],
    },
    {
      module: "controllers/ticketingAndAccessController.ts",
      fanOut: 4,
      imports: [
        "core/validation",
        "core/sharedDataAccess",
        "services/ticketingAndAccessService",
        "services/pricingAndTelemetryService",
      ],
    },
    {
      module: "controllers/partnersAndVenuesController.ts",
      fanOut: 3,
      imports: [
        "services/venueAndScheduleService",
        "services/sponsorPerksService",
        "services/eventCoreService",
      ],
    },
  ];
}
