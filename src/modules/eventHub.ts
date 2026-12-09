import { EventStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  createEventSchema,
  safePercent,
  slugify,
  updateEventSchema,
} from "@/lib/sharedHelpers";
import {
  evaluateAndUpgradeBadgeAccess,
  listAttendeesWithBadges,
} from "@/modules/attendeeRegistry";
import {
  computeDemandSurgeFactor,
  computeEventFinancialHealth,
} from "@/modules/eventAnalytics";
import { detectRoomAndSpeakerCollisions } from "@/modules/schedulePlanner";
import { getEventSponsorPerksSummary } from "@/modules/sponsorRelations";
import {
  computeDynamicTierPrice,
  recalculateEventInventoryState,
} from "@/modules/ticketBroker";
import {
  auditVenueCapacityAgainstTiers,
  calculateVenueOverhead,
  checkVenueAvailabilityAndFit,
} from "@/modules/venueCoordinator";

export interface EventQuickSummary {
  id: string;
  title: string;
  slug: string;
  status: EventStatus;
  startsAt: Date;
  endsAt: Date;
  venueId: string;
  venueName: string;
  venueCapacity: number;
  venueRoomCount: number;
}

export async function getEventQuickSummary(
  eventId: string
): Promise<EventQuickSummary | null> {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: { venue: true },
  });

  if (!event) return null;

  return {
    id: event.id,
    title: event.title,
    slug: event.slug,
    status: event.status,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    venueId: event.venueId,
    venueName: event.venue.name,
    venueCapacity: event.venue.capacity,
    venueRoomCount: event.venue.roomCount,
  };
}

export async function listEventsWithFullContext() {
  const events = await prisma.event.findMany({
    include: {
      organizer: true,
      venue: true,
      ticketTiers: { orderBy: { priceCents: "asc" } },
      eventSponsors: { include: { sponsor: true } },
      sessions: { orderBy: { startsAt: "asc" } },
      _count: {
        select: {
          registrations: true,
          sessions: true,
          eventSponsors: true,
        },
      },
    },
    orderBy: { startsAt: "asc" },
  });

  const enriched = await Promise.all(
    events.map(async (event) => {
      const [
        sponsorPerks,
        collisions,
        financials,
        venueOverhead,
        surgeFactor,
        tierQuotes,
        readinessScore,
      ] = await Promise.all([
        getEventSponsorPerksSummary(event.id),
        detectRoomAndSpeakerCollisions(event.id),
        computeEventFinancialHealth(event.id),
        calculateVenueOverhead(event.venueId, event.startsAt, event.endsAt, event.id),
        computeDemandSurgeFactor(event.id),
        Promise.all(
          event.ticketTiers.map((tier) => computeDynamicTierPrice(tier.id))
        ),
        syncEventReadinessScore(event.id),
      ]);

      const totalQuota = event.ticketTiers.reduce((acc, t) => acc + t.quota, 0);
      const totalSold = event.ticketTiers.reduce((acc, t) => acc + t.soldCount, 0);

      return {
        ...event,
        totalQuota,
        totalSold,
        fillRatePercent: safePercent(totalSold, totalQuota),
        sponsorPerks,
        collisionCount: collisions.length,
        collisions,
        financials,
        venueOverhead,
        surgeFactor,
        tierQuotes,
        readinessScore,
      };
    })
  );

  return enriched;
}

export async function getEventDetail(eventId: string) {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: {
      organizer: true,
      venue: true,
      ticketTiers: { orderBy: { priceCents: "asc" } },
      eventSponsors: {
        include: { sponsor: true },
        orderBy: { contributionCents: "desc" },
      },
      sessions: { orderBy: { startsAt: "asc" } },
      registrations: {
        include: {
          attendee: { include: { badge: true } },
          ticketTier: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!event) return null;

  const [
    capacityAudit,
    sponsorPerks,
    collisions,
    financials,
    tierQuotes,
    readinessScore,
    allAttendees,
  ] = await Promise.all([
    auditVenueCapacityAgainstTiers(event.id),
    getEventSponsorPerksSummary(event.id),
    detectRoomAndSpeakerCollisions(event.id),
    computeEventFinancialHealth(event.id),
    Promise.all(event.ticketTiers.map((t) => computeDynamicTierPrice(t.id))),
    syncEventReadinessScore(event.id),
    listAttendeesWithBadges(),
  ]);

  const registeredIds = new Set(event.registrations.map((r) => r.attendeeId));
  const vipBadgeCount = allAttendees.filter(
    (a) =>
      registeredIds.has(a.id) &&
      a.badge &&
      ["VIP", "SPONSOR_VIP", "ALL_ACCESS"].includes(a.badge.accessLevel)
  ).length;

  return {
    ...event,
    capacityAudit,
    sponsorPerks,
    collisions,
    financials,
    tierQuotes,
    readinessScore,
    vipBadgeCount,
  };
}

export async function createEventWithDefaults(rawInput: unknown) {
  const parsed = createEventSchema.parse(rawInput);
  const startsAt = new Date(parsed.startsAt);
  const endsAt = new Date(parsed.endsAt);

  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new Error("Invalid startsAt or endsAt timestamp.");
  }
  if (endsAt <= startsAt) {
    throw new Error("Event end time must be after start time.");
  }

  const venueFit = await checkVenueAvailabilityAndFit(
    parsed.venueId,
    startsAt,
    endsAt
  );
  if (!venueFit.available) {
    throw new Error(
      `Venue conflict: ${venueFit.conflictSummary ?? "overlapping booking detected"}`
    );
  }

  const baseSlug = slugify(parsed.title);
  const existingSlug = await prisma.event.findUnique({
    where: { slug: baseSlug },
  });
  const slug = existingSlug
    ? `${baseSlug}-${Date.now().toString(36).slice(-4)}`
    : baseSlug;

  const generalQuota = Math.max(10, Math.floor(venueFit.venueCapacity * 0.7));
  const vipQuota = Math.max(5, Math.floor(venueFit.venueCapacity * 0.2));

  const created = await prisma.event.create({
    data: {
      title: parsed.title,
      slug,
      description: parsed.description,
      category: parsed.category,
      status: parsed.status ?? EventStatus.DRAFT,
      startsAt,
      endsAt,
      organizerId: parsed.organizerId,
      venueId: parsed.venueId,
      ticketTiers: {
        create: [
          {
            name: "General Admission",
            priceCents: parsed.generalPriceCents,
            quota: generalQuota,
            includesVipLounge: false,
          },
          {
            name: "VIP All-Access Pass",
            priceCents: parsed.vipPriceCents,
            quota: vipQuota,
            includesVipLounge: true,
          },
        ],
      },
    },
    include: {
      organizer: true,
      venue: true,
      ticketTiers: true,
    },
  });

  const [capacityAudit, financials] = await Promise.all([
    auditVenueCapacityAgainstTiers(created.id),
    computeEventFinancialHealth(created.id),
  ]);

  return {
    event: created,
    capacityAudit,
    financials,
  };
}

export async function updateEventStatusAndCascade(
  eventId: string,
  rawInput: unknown
) {
  const parsed = updateEventSchema.parse(rawInput);
  const existing = await prisma.event.findUnique({
    where: { id: eventId },
    include: { registrations: true },
  });

  if (!existing) {
    throw new Error("Event not found.");
  }

  const nextStartsAt = parsed.startsAt ? new Date(parsed.startsAt) : existing.startsAt;
  const nextEndsAt = parsed.endsAt ? new Date(parsed.endsAt) : existing.endsAt;
  const nextVenueId = parsed.venueId ?? existing.venueId;

  if (nextEndsAt <= nextStartsAt) {
    throw new Error("Event end time must be after start time.");
  }

  if (
    parsed.venueId ||
    parsed.startsAt ||
    parsed.endsAt
  ) {
    const venueFit = await checkVenueAvailabilityAndFit(
      nextVenueId,
      nextStartsAt,
      nextEndsAt,
      eventId
    );
    if (!venueFit.available) {
      throw new Error(
        `Cannot move event to venue: ${venueFit.conflictSummary ?? "venue conflict"}`
      );
    }
  }

  const updated = await prisma.event.update({
    where: { id: eventId },
    data: {
      title: parsed.title ?? existing.title,
      description: parsed.description ?? existing.description,
      category: parsed.category ?? existing.category,
      status: parsed.status ?? existing.status,
      venueId: nextVenueId,
      startsAt: nextStartsAt,
      endsAt: nextEndsAt,
    },
    include: {
      organizer: true,
      venue: true,
      ticketTiers: true,
    },
  });

  // Cascade inventory, badge evaluations, and collision checks
  const [inventory, collisions] = await Promise.all([
    recalculateEventInventoryState(eventId),
    detectRoomAndSpeakerCollisions(eventId),
  ]);

  if (
    parsed.status === EventStatus.PUBLISHED ||
    parsed.status === EventStatus.COMPLETED
  ) {
    await Promise.all(
      existing.registrations.map((reg) =>
        evaluateAndUpgradeBadgeAccess(reg.attendeeId, eventId)
      )
    );
  }

  return {
    event: updated,
    inventory,
    collisions,
  };
}

export async function reconcileEventStatusFromInventory(
  eventId: string,
  soldTotal: number,
  quotaTotal: number
): Promise<EventStatus> {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, status: true },
  });

  if (!event) {
    return EventStatus.DRAFT;
  }

  if (
    event.status === EventStatus.CANCELLED ||
    event.status === EventStatus.COMPLETED ||
    event.status === EventStatus.DRAFT
  ) {
    return event.status;
  }

  const targetStatus =
    quotaTotal > 0 && soldTotal >= quotaTotal
      ? EventStatus.SOLD_OUT
      : EventStatus.PUBLISHED;

  if (targetStatus !== event.status) {
    await prisma.event.update({
      where: { id: eventId },
      data: { status: targetStatus },
    });
  }

  return targetStatus;
}

export async function syncEventReadinessScore(eventId: string): Promise<{
  score: number;
  grade: "A" | "B" | "C" | "D";
  warnings: string[];
}> {
  const [event, capacityAudit, sponsorPerks, collisions] = await Promise.all([
    prisma.event.findUnique({
      where: { id: eventId },
      include: { ticketTiers: true, sessions: true },
    }),
    auditVenueCapacityAgainstTiers(eventId),
    getEventSponsorPerksSummary(eventId),
    detectRoomAndSpeakerCollisions(eventId),
  ]);

  if (!event) {
    return { score: 0, grade: "D", warnings: ["Event not found"] };
  }

  let score = 100;
  const warnings: string[] = [];

  if (event.ticketTiers.length === 0) {
    score -= 25;
    warnings.push("No ticket tiers configured.");
  }
  if (event.sessions.length === 0) {
    score -= 20;
    warnings.push("No sessions scheduled yet.");
  }
  if (capacityAudit.overCapacity) {
    score -= 20;
    warnings.push(
      `Ticket + VIP allocation (${capacityAudit.effectiveCommittedSeats}) exceeds venue capacity (${capacityAudit.venueCapacity}).`
    );
  }
  if (collisions.length > 0) {
    score -= Math.min(25, collisions.length * 10);
    warnings.push(`${collisions.length} room/speaker schedule collision(s) detected.`);
  }
  if (sponsorPerks.sponsorCount === 0) {
    score -= 10;
    warnings.push("No sponsors attached to offset venue overhead.");
  }

  const bounded = Math.max(0, Math.min(100, score));
  const grade =
    bounded >= 85 ? "A" : bounded >= 70 ? "B" : bounded >= 50 ? "C" : "D";

  return { score: bounded, grade, warnings };
}
