import { EventStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  computeHoursBetween,
  createVenueSchema,
  rangesOverlap,
  safePercent,
  slugify,
} from "@/lib/sharedHelpers";
import { computeEventFinancialHealth } from "@/modules/eventAnalytics";
import { getEventQuickSummary } from "@/modules/eventHub";
import {
  detectRoomAndSpeakerCollisions,
  estimateSessionRoomDemand,
} from "@/modules/schedulePlanner";
import { getEventSponsorPerksSummary } from "@/modules/sponsorRelations";
import { recalculateEventInventoryState } from "@/modules/ticketBroker";

export async function listVenuesWithUtilization() {
  const venues = await prisma.venue.findMany({
    include: {
      events: {
        include: {
          ticketTiers: true,
          sessions: true,
          eventSponsors: true,
        },
        orderBy: { startsAt: "asc" },
      },
    },
    orderBy: { capacity: "desc" },
  });

  const enriched = await Promise.all(
    venues.map(async (venue) => {
      const activeEvents = venue.events.filter(
        (e) => e.status !== EventStatus.CANCELLED
      );

      let totalCommittedSeats = 0;
      let totalEstimatedOverheadCents = 0;
      let totalSponsorshipBackedCents = 0;

      for (const evt of activeEvents) {
        const sold = evt.ticketTiers.reduce((acc, t) => acc + t.soldCount, 0);
        totalCommittedSeats += sold;

        const [overhead, sponsorPerks, health] = await Promise.all([
          calculateVenueOverhead(venue.id, evt.startsAt, evt.endsAt, evt.id),
          getEventSponsorPerksSummary(evt.id),
          computeEventFinancialHealth(evt.id),
        ]);

        totalEstimatedOverheadCents += overhead.netOverheadCents;
        totalSponsorshipBackedCents += sponsorPerks.totalContributionCents;
        void health;
      }

      const avgFillRate =
        activeEvents.length > 0
          ? safePercent(
              totalCommittedSeats,
              venue.capacity * activeEvents.length
            )
          : 0;

      return {
        ...venue,
        activeEventCount: activeEvents.length,
        totalCommittedSeats,
        avgFillRatePercent: avgFillRate,
        totalEstimatedOverheadCents,
        totalSponsorshipBackedCents,
      };
    })
  );

  return enriched;
}

export async function createVenue(rawInput: unknown) {
  const parsed = createVenueSchema.parse(rawInput);
  const baseSlug = slugify(parsed.name);
  const existing = await prisma.venue.findUnique({ where: { slug: baseSlug } });
  const slug = existing
    ? `${baseSlug}-${Date.now().toString(36).slice(-4)}`
    : baseSlug;

  return prisma.venue.create({
    data: {
      name: parsed.name,
      slug,
      address: parsed.address,
      city: parsed.city,
      capacity: parsed.capacity,
      roomCount: parsed.roomCount,
      hasAvSuite: parsed.hasAvSuite,
      hourlyRateCents: parsed.hourlyRateCents,
    },
  });
}

export async function checkVenueAvailabilityAndFit(
  venueId: string,
  startsAt: Date,
  endsAt: Date,
  excludeEventId?: string
): Promise<{
  available: boolean;
  venueCapacity: number;
  roomCount: number;
  conflictEventIds: string[];
  conflictSummary?: string;
  projectedRoomLoad: number;
}> {
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    include: {
      events: {
        where: {
          status: { not: EventStatus.CANCELLED },
          ...(excludeEventId ? { id: { not: excludeEventId } } : {}),
        },
      },
    },
  });

  if (!venue) {
    throw new Error("Selected venue does not exist.");
  }

  const conflictingEvents = venue.events.filter((evt) =>
    rangesOverlap(startsAt, endsAt, evt.startsAt, evt.endsAt)
  );

  let conflictSummary: string | undefined;
  if (conflictingEvents.length > 0) {
    const first = await getEventQuickSummary(conflictingEvents[0].id);
    conflictSummary = first
      ? `Overlaps with "${first.title}" (${first.startsAt.toISOString().slice(0, 10)})`
      : "Overlaps with another active event.";
  }

  let projectedRoomLoad = 0;
  if (excludeEventId) {
    const demand = await estimateSessionRoomDemand(
      excludeEventId,
      "Main Stage",
      Math.floor(venue.capacity * 0.6)
    );
    projectedRoomLoad = demand.projectedAttendees;
  }

  return {
    available: conflictingEvents.length === 0,
    venueCapacity: venue.capacity,
    roomCount: venue.roomCount,
    conflictEventIds: conflictingEvents.map((e) => e.id),
    conflictSummary,
    projectedRoomLoad,
  };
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
    // Sponsors with booths absorb up to 35% of venue rental overhead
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

export async function auditVenueCapacityAgainstTiers(eventId: string): Promise<{
  venueId: string;
  venueName: string;
  venueCapacity: number;
  totalTierQuota: number;
  sponsorVipPassPool: number;
  effectiveCommittedSeats: number;
  remainingVenueHeadroom: number;
  overCapacity: boolean;
}> {
  const summary = await getEventQuickSummary(eventId);
  if (!summary) {
    return {
      venueId: "",
      venueName: "Unknown Venue",
      venueCapacity: 0,
      totalTierQuota: 0,
      sponsorVipPassPool: 0,
      effectiveCommittedSeats: 0,
      remainingVenueHeadroom: 0,
      overCapacity: false,
    };
  }

  const [inventory, sponsorPerks] = await Promise.all([
    recalculateEventInventoryState(eventId),
    getEventSponsorPerksSummary(eventId),
  ]);

  const effectiveCommittedSeats =
    inventory.totalQuota + sponsorPerks.totalVipPasses;
  const remainingVenueHeadroom =
    summary.venueCapacity - effectiveCommittedSeats;

  return {
    venueId: summary.venueId,
    venueName: summary.venueName,
    venueCapacity: summary.venueCapacity,
    totalTierQuota: inventory.totalQuota,
    sponsorVipPassPool: sponsorPerks.totalVipPasses,
    effectiveCommittedSeats,
    remainingVenueHeadroom,
    overCapacity: remainingVenueHeadroom < 0,
  };
}

export async function rebalanceVenueRoomAllocation(
  venueId: string,
  eventId: string
): Promise<{
  venueRoomCount: number;
  distinctRoomsUsed: number;
  overRoomLimit: boolean;
  collisionCount: number;
}> {
  const [venue, sessions, collisions] = await Promise.all([
    prisma.venue.findUnique({ where: { id: venueId } }),
    prisma.sessionSlot.findMany({ where: { eventId } }),
    detectRoomAndSpeakerCollisions(eventId),
  ]);

  const venueRoomCount = venue?.roomCount ?? 1;
  const distinctRooms = new Set(sessions.map((s) => s.roomLabel.trim().toLowerCase()));

  return {
    venueRoomCount,
    distinctRoomsUsed: distinctRooms.size,
    overRoomLimit: distinctRooms.size > venueRoomCount,
    collisionCount: collisions.length,
  };
}
