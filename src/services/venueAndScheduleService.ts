import { EventStatus } from "@prisma/client";
import { rangesOverlap, safePercent, slugify } from "@/core/domainRules";
import {
  fetchEventQuickSummary,
  fetchEventSessionsOrdered,
  fetchVenueWithEvents,
} from "@/core/sharedDataAccess";
import { createSessionSchema, createVenueSchema } from "@/core/validation";
import { prisma } from "@/lib/prisma";
import { syncEventReadinessScore } from "@/services/eventCoreService";
import {
  calculateVenueOverhead,
  computeDemandSurgeFactor,
  computeEventFinancialHealth,
} from "@/services/pricingAndTelemetryService";
import { getEventSponsorPerksSummary } from "@/services/sponsorPerksService";
import {
  evaluateAndUpgradeBadgeAccess,
  recalculateEventInventoryState,
} from "@/services/ticketingAndAccessService";

export interface SessionCollision {
  sessionAId: string;
  sessionATitle: string;
  sessionBId: string;
  sessionBTitle: string;
  reason: "ROOM_OVERLAP" | "SPEAKER_OVERLAP";
  detail: string;
}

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

  return Promise.all(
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

export async function detectRoomAndSpeakerCollisions(
  eventId: string
): Promise<SessionCollision[]> {
  const sessions = await fetchEventSessionsOrdered(eventId);
  const collisions: SessionCollision[] = [];

  for (let i = 0; i < sessions.length; i += 1) {
    for (let j = i + 1; j < sessions.length; j += 1) {
      const a = sessions[i];
      const b = sessions[j];
      if (!rangesOverlap(a.startsAt, a.endsAt, b.startsAt, b.endsAt)) {
        continue;
      }

      if (
        a.roomLabel.trim().toLowerCase() === b.roomLabel.trim().toLowerCase()
      ) {
        collisions.push({
          sessionAId: a.id,
          sessionATitle: a.title,
          sessionBId: b.id,
          sessionBTitle: b.title,
          reason: "ROOM_OVERLAP",
          detail: `Room "${a.roomLabel}" double-booked`,
        });
      }

      if (
        a.speakerName.trim().toLowerCase() ===
        b.speakerName.trim().toLowerCase()
      ) {
        collisions.push({
          sessionAId: a.id,
          sessionATitle: a.title,
          sessionBId: b.id,
          sessionBTitle: b.title,
          reason: "SPEAKER_OVERLAP",
          detail: `Speaker "${a.speakerName}" scheduled in two sessions simultaneously`,
        });
      }
    }
  }

  return collisions;
}

export async function estimateSessionRoomDemand(
  eventId: string,
  track: string,
  capacityHint: number
): Promise<{
  projectedAttendees: number;
  overflowRisk: boolean;
  demandSurge: number;
}> {
  const [registrationCount, demandSurge] = await Promise.all([
    prisma.registration.count({
      where: {
        eventId,
        status: { in: ["CONFIRMED", "CHECKED_IN", "PENDING"] },
      },
    }),
    computeDemandSurgeFactor(eventId),
  ]);

  const trackWeight = track.toLowerCase().includes("keynote") ? 0.92 : 0.48;
  const projectedAttendees = Math.max(
    12,
    Math.round(Math.max(registrationCount, 25) * trackWeight * demandSurge)
  );

  return {
    projectedAttendees,
    overflowRisk: projectedAttendees > capacityHint,
    demandSurge,
  };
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
  const venue = await fetchVenueWithEvents(venueId, excludeEventId);

  if (!venue) {
    throw new Error("Selected venue does not exist.");
  }

  const conflictingEvents = venue.events.filter((evt) =>
    rangesOverlap(startsAt, endsAt, evt.startsAt, evt.endsAt)
  );

  let conflictSummary: string | undefined;
  if (conflictingEvents.length > 0) {
    const first = await fetchEventQuickSummary(conflictingEvents[0].id);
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
  const summary = await fetchEventQuickSummary(eventId);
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
    fetchEventSessionsOrdered(eventId),
    detectRoomAndSpeakerCollisions(eventId),
  ]);

  const venueRoomCount = venue?.roomCount ?? 1;
  const distinctRooms = new Set(
    sessions.map((s) => s.roomLabel.trim().toLowerCase())
  );

  return {
    venueRoomCount,
    distinctRoomsUsed: distinctRooms.size,
    overRoomLimit: distinctRooms.size > venueRoomCount,
    collisionCount: collisions.length,
  };
}

export async function attachSponsorKeynoteLabel(
  eventId: string,
  speakerName: string,
  track: string
): Promise<string | null> {
  const perks = await getEventSponsorPerksSummary(eventId);
  if (!perks.keynoteSponsorName) return null;

  if (
    track.toLowerCase().includes("keynote") ||
    speakerName
      .toLowerCase()
      .includes(perks.keynoteSponsorName.split(" ")[0].toLowerCase())
  ) {
    return `Presented by ${perks.keynoteSponsorName} (Platinum)`;
  }

  return null;
}

export async function validateSessionWithinEventAndVenue(
  eventId: string,
  startsAt: Date,
  endsAt: Date,
  roomLabel: string,
  capacityHint: number
) {
  const summary = await fetchEventQuickSummary(eventId);
  if (!summary) {
    throw new Error("Event not found.");
  }

  const warnings: string[] = [];

  if (startsAt < summary.startsAt || endsAt > summary.endsAt) {
    warnings.push(
      `Session extends outside event window (${summary.startsAt.toISOString().slice(0, 10)} to ${summary.endsAt.toISOString().slice(0, 10)}).`
    );
  }

  if (capacityHint > summary.venueCapacity) {
    warnings.push(
      `Session room capacity hint (${capacityHint}) exceeds venue capacity (${summary.venueCapacity}).`
    );
  }

  const roomAllocation = await rebalanceVenueRoomAllocation(
    summary.venueId,
    eventId
  );

  if (roomAllocation.overRoomLimit) {
    warnings.push(
      `Distinct rooms used (${roomAllocation.distinctRoomsUsed}) exceeds venue room count (${roomAllocation.venueRoomCount}) when adding "${roomLabel}".`
    );
  }

  return {
    summary,
    roomAllocation,
    warnings,
  };
}

export async function listSessionsWithConflicts(eventId?: string) {
  const sessions = await prisma.sessionSlot.findMany({
    where: eventId ? { eventId } : undefined,
    include: {
      event: {
        include: { venue: true },
      },
    },
    orderBy: { startsAt: "asc" },
  });

  const eventIds = Array.from(new Set(sessions.map((s) => s.eventId)));
  const collisionMap = new Map<string, SessionCollision[]>();

  await Promise.all(
    eventIds.map(async (eId) => {
      collisionMap.set(eId, await detectRoomAndSpeakerCollisions(eId));
    })
  );

  return Promise.all(
    sessions.map(async (session) => {
      const eventCollisions = collisionMap.get(session.eventId) ?? [];
      const relatedCollisions = eventCollisions.filter(
        (c) => c.sessionAId === session.id || c.sessionBId === session.id
      );

      const [demand, sponsorKeynoteLabel] = await Promise.all([
        estimateSessionRoomDemand(
          session.eventId,
          session.track,
          session.capacityHint
        ),
        attachSponsorKeynoteLabel(
          session.eventId,
          session.speakerName,
          session.track
        ),
      ]);

      return {
        ...session,
        hasCollision: relatedCollisions.length > 0,
        collisions: relatedCollisions,
        demand,
        sponsorKeynoteLabel,
      };
    })
  );
}

export async function createSessionWithCrossChecks(rawInput: unknown) {
  const parsed = createSessionSchema.parse(rawInput);
  const startsAt = new Date(parsed.startsAt);
  const endsAt = new Date(parsed.endsAt);

  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new Error("Invalid session timestamps.");
  }
  if (endsAt <= startsAt) {
    throw new Error("Session end time must be after start time.");
  }

  const validation = await validateSessionWithinEventAndVenue(
    parsed.eventId,
    startsAt,
    endsAt,
    parsed.roomLabel,
    parsed.capacityHint
  );

  const created = await prisma.sessionSlot.create({
    data: {
      eventId: parsed.eventId,
      title: parsed.title,
      speakerName: parsed.speakerName,
      speakerBio: parsed.speakerBio,
      track: parsed.track,
      roomLabel: parsed.roomLabel,
      capacityHint: parsed.capacityHint,
      startsAt,
      endsAt,
    },
    include: {
      event: { include: { venue: true } },
    },
  });

  const speakerAttendee = await prisma.attendee.findFirst({
    where: {
      fullName: {
        equals: parsed.speakerName,
        mode: "insensitive",
      },
    },
  });

  if (speakerAttendee) {
    await evaluateAndUpgradeBadgeAccess(speakerAttendee.id, parsed.eventId);
  }

  const [collisions, demand, sponsorKeynoteLabel, readiness] = await Promise.all([
    detectRoomAndSpeakerCollisions(parsed.eventId),
    estimateSessionRoomDemand(parsed.eventId, parsed.track, parsed.capacityHint),
    attachSponsorKeynoteLabel(parsed.eventId, parsed.speakerName, parsed.track),
    syncEventReadinessScore(parsed.eventId),
  ]);

  const sessionCollisions = collisions.filter(
    (c) => c.sessionAId === created.id || c.sessionBId === created.id
  );

  return {
    session: created,
    warnings: validation.warnings,
    collisions: sessionCollisions,
    demand,
    sponsorKeynoteLabel,
    readiness,
  };
}
