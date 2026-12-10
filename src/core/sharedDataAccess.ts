import { EventStatus, RegistrationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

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

/**
 * Shared high-fan-in persistence hub used across controllers, services, and pages.
 * Centralizes cross-entity Prisma reads and common mutations while services also
 * execute specialized queries directly against Prisma.
 */
export async function fetchEventQuickSummary(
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

export async function fetchEventsWithRelations() {
  return prisma.event.findMany({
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
}

export async function fetchEventDetailRecord(eventId: string) {
  return prisma.event.findUnique({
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
}

export async function fetchOrganizersOrdered() {
  return prisma.organizer.findMany({ orderBy: { name: "asc" } });
}

export async function fetchEventTicketTiers(eventId: string) {
  return prisma.ticketTier.findMany({
    where: { eventId },
    orderBy: { priceCents: "desc" },
  });
}

export async function fetchActiveEventRegistrations(eventId: string) {
  return prisma.registration.findMany({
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
    select: { id: true, paidCents: true, attendeeId: true, status: true },
  });
}

export async function fetchEventSponsorDeals(eventId?: string) {
  return prisma.eventSponsor.findMany({
    where: eventId ? { eventId } : undefined,
    include: { sponsor: true },
    orderBy: { contributionCents: "desc" },
  });
}

export async function fetchEventSessionsOrdered(eventId: string) {
  return prisma.sessionSlot.findMany({
    where: { eventId },
    orderBy: { startsAt: "asc" },
  });
}

export async function fetchVenueWithEvents(
  venueId: string,
  excludeEventId?: string
) {
  return prisma.venue.findUnique({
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
}

export async function adjustTierSoldCount(
  ticketTierId: string,
  delta: 1 | -1
) {
  return prisma.ticketTier.update({
    where: { id: ticketTierId },
    data: {
      soldCount: delta > 0 ? { increment: 1 } : { decrement: 1 },
    },
  });
}

export async function confirmRegistrationRecord(registrationId: string) {
  return prisma.registration.update({
    where: { id: registrationId },
    data: { status: RegistrationStatus.CONFIRMED },
    include: {
      attendee: { include: { badge: true } },
      ticketTier: true,
      event: true,
    },
  });
}

export async function deleteEventRecord(eventId: string) {
  const existing = await prisma.event.findUnique({ where: { id: eventId } });
  if (!existing) return false;
  await prisma.event.delete({ where: { id: eventId } });
  return true;
}
