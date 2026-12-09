import { BadgeAccessLevel, RegistrationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  createAttendeeSchema,
  generateQrToken,
  isActiveRegistrationStatus,
  pickHigherBadgeLevel,
} from "@/lib/sharedHelpers";
import { computeDemandSurgeFactor } from "@/modules/eventAnalytics";
import { getEventQuickSummary } from "@/modules/eventHub";
import { listSessionsWithConflicts } from "@/modules/schedulePlanner";
import { matchCompanyToSponsorTier } from "@/modules/sponsorRelations";
import { recalculateEventInventoryState } from "@/modules/ticketBroker";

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

  const enriched = await Promise.all(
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

  return enriched;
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

  // Check if attendee is a speaker in any session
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
    getEventQuickSummary(reg.eventId),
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

export async function applySponsorVipPerkToAttendee(
  eventId: string,
  sponsorName: string
): Promise<{ upgradedCount: number }> {
  const matchingAttendees = await prisma.attendee.findMany({
    where: {
      OR: [
        { company: { contains: sponsorName.split(" ")[0], mode: "insensitive" } },
        { email: { contains: sponsorName.split(" ")[0].toLowerCase(), mode: "insensitive" } },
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
    if (updatedBadge && updatedBadge.accessLevel === BadgeAccessLevel.SPONSOR_VIP) {
      upgradedCount += 1;
    }
  }

  await recalculateEventInventoryState(eventId);
  return { upgradedCount };
}
