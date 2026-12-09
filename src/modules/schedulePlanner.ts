import { prisma } from "@/lib/prisma";
import { createSessionSchema, rangesOverlap } from "@/lib/sharedHelpers";
import { evaluateAndUpgradeBadgeAccess } from "@/modules/attendeeRegistry";
import { computeDemandSurgeFactor } from "@/modules/eventAnalytics";
import { getEventQuickSummary } from "@/modules/eventHub";
import { getEventSponsorPerksSummary } from "@/modules/sponsorRelations";
import { rebalanceVenueRoomAllocation } from "@/modules/venueCoordinator";

export interface SessionCollision {
  sessionAId: string;
  sessionATitle: string;
  sessionBId: string;
  sessionBTitle: string;
  reason: "ROOM_OVERLAP" | "SPEAKER_OVERLAP";
  detail: string;
}

export async function detectRoomAndSpeakerCollisions(
  eventId: string
): Promise<SessionCollision[]> {
  const sessions = await prisma.sessionSlot.findMany({
    where: { eventId },
    orderBy: { startsAt: "asc" },
  });

  const collisions: SessionCollision[] = [];

  for (let i = 0; i < sessions.length; i += 1) {
    for (let j = i + 1; j < sessions.length; j += 1) {
      const a = sessions[i];
      const b = sessions[j];
      if (!rangesOverlap(a.startsAt, a.endsAt, b.startsAt, b.endsAt)) {
        continue;
      }

      if (a.roomLabel.trim().toLowerCase() === b.roomLabel.trim().toLowerCase()) {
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
        a.speakerName.trim().toLowerCase() === b.speakerName.trim().toLowerCase()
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

export async function attachSponsorKeynoteLabel(
  eventId: string,
  speakerName: string,
  track: string
): Promise<string | null> {
  const perks = await getEventSponsorPerksSummary(eventId);
  if (!perks.keynoteSponsorName) return null;

  if (
    track.toLowerCase().includes("keynote") ||
    speakerName.toLowerCase().includes(perks.keynoteSponsorName.split(" ")[0].toLowerCase())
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
  const summary = await getEventQuickSummary(eventId);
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

  const enriched = await Promise.all(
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

  return enriched;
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

  // If the speaker is also a registered attendee, upgrade their badge to SPEAKER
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

  const [collisions, demand, sponsorKeynoteLabel] = await Promise.all([
    detectRoomAndSpeakerCollisions(parsed.eventId),
    estimateSessionRoomDemand(parsed.eventId, parsed.track, parsed.capacityHint),
    attachSponsorKeynoteLabel(parsed.eventId, parsed.speakerName, parsed.track),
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
  };
}
