import { EventStatus, RegistrationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { safePercent } from "@/lib/sharedHelpers";
import { listAttendeesWithBadges } from "@/modules/attendeeRegistry";
import {
  getEventQuickSummary,
  syncEventReadinessScore,
} from "@/modules/eventHub";
import { detectRoomAndSpeakerCollisions } from "@/modules/schedulePlanner";
import { getEventSponsorPerksSummary } from "@/modules/sponsorRelations";
import { recalculateEventInventoryState } from "@/modules/ticketBroker";
import {
  calculateVenueOverhead,
  listVenuesWithUtilization,
} from "@/modules/venueCoordinator";

export async function computeDemandSurgeFactor(
  eventId: string
): Promise<number> {
  const [tiers, checkedInCount, sessionCount] = await Promise.all([
    prisma.ticketTier.findMany({ where: { eventId } }),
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
    getEventQuickSummary(eventId),
    prisma.registration.findMany({
      where: {
        eventId,
        status: {
          in: [
            RegistrationStatus.CONFIRMED,
            RegistrationStatus.CHECKED_IN,
            RegistrationStatus.PENDING,
          ],
        },
      },
      select: { paidCents: true },
    }),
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
    prisma.organizer.findMany({ orderBy: { name: "asc" } }),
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
      module: "eventHub.ts",
      fanOut: 8,
      imports: [
        "prisma",
        "sharedHelpers",
        "venueCoordinator",
        "ticketBroker",
        "attendeeRegistry",
        "sponsorRelations",
        "schedulePlanner",
        "eventAnalytics",
      ],
    },
    {
      module: "venueCoordinator.ts",
      fanOut: 7,
      imports: [
        "prisma",
        "sharedHelpers",
        "eventHub",
        "ticketBroker",
        "schedulePlanner",
        "sponsorRelations",
        "eventAnalytics",
      ],
    },
    {
      module: "ticketBroker.ts",
      fanOut: 7,
      imports: [
        "prisma",
        "sharedHelpers",
        "eventHub",
        "venueCoordinator",
        "attendeeRegistry",
        "sponsorRelations",
        "eventAnalytics",
      ],
    },
    {
      module: "attendeeRegistry.ts",
      fanOut: 7,
      imports: [
        "prisma",
        "sharedHelpers",
        "eventHub",
        "ticketBroker",
        "sponsorRelations",
        "schedulePlanner",
        "eventAnalytics",
      ],
    },
    {
      module: "sponsorRelations.ts",
      fanOut: 7,
      imports: [
        "prisma",
        "sharedHelpers",
        "eventHub",
        "venueCoordinator",
        "ticketBroker",
        "attendeeRegistry",
        "eventAnalytics",
      ],
    },
    {
      module: "schedulePlanner.ts",
      fanOut: 7,
      imports: [
        "prisma",
        "sharedHelpers",
        "eventHub",
        "venueCoordinator",
        "attendeeRegistry",
        "sponsorRelations",
        "eventAnalytics",
      ],
    },
    {
      module: "eventAnalytics.ts",
      fanOut: 8,
      imports: [
        "prisma",
        "sharedHelpers",
        "eventHub",
        "venueCoordinator",
        "ticketBroker",
        "attendeeRegistry",
        "sponsorRelations",
        "schedulePlanner",
      ],
    },
  ];
}
