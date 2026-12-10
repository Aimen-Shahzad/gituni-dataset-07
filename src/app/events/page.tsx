import { prisma } from "@/lib/prisma";
import {
  EventsWorkspace,
  type SerializedEventItem,
  type SerializedSessionItem,
} from "@/components/EventsWorkspace";
import { listEventsWithFullContext } from "@/services/eventCoreService";
import { listSessionsWithConflicts } from "@/services/venueAndScheduleService";

export const dynamic = "force-dynamic";

export default async function EventsPage() {
  let events: SerializedEventItem[] = [];
  let sessions: SerializedSessionItem[] = [];
  let venues: { id: string; label: string }[] = [];
  let organizers: { id: string; label: string }[] = [];
  let dbError: string | null = null;

  try {
    const [rawEvents, rawSessions, rawVenues, rawOrganizers] =
      await Promise.all([
        listEventsWithFullContext(),
        listSessionsWithConflicts(),
        prisma.venue.findMany({ orderBy: { name: "asc" } }),
        prisma.organizer.findMany({ orderBy: { name: "asc" } }),
      ]);

    events = rawEvents.map((e) => ({
      id: e.id,
      title: e.title,
      slug: e.slug,
      description: e.description,
      category: e.category,
      status: e.status,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt.toISOString(),
      organizerName: e.organizer.name,
      venueName: e.venue.name,
      venueCity: e.venue.city,
      totalQuota: e.totalQuota,
      totalSold: e.totalSold,
      fillRatePercent: e.fillRatePercent,
      collisionCount: e.collisionCount,
      readinessScore: e.readinessScore.score,
      readinessGrade: e.readinessScore.grade,
      readinessWarnings: e.readinessScore.warnings,
      grossRevenueCents: e.financials.totalGrossRevenueCents,
      netMarginCents: e.financials.netMarginCents,
      sponsorCount: e.sponsorPerks.sponsorCount,
      surgeFactor: e.surgeFactor,
    }));

    sessions = rawSessions.map((s) => ({
      id: s.id,
      eventId: s.eventId,
      eventTitle: s.event.title,
      title: s.title,
      speakerName: s.speakerName,
      track: s.track,
      roomLabel: s.roomLabel,
      capacityHint: s.capacityHint,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      hasCollision: s.hasCollision,
      collisionDetails: s.collisions.map((c) => c.detail),
      projectedAttendees: s.demand.projectedAttendees,
      overflowRisk: s.demand.overflowRisk,
      sponsorKeynoteLabel: s.sponsorKeynoteLabel,
    }));

    venues = rawVenues.map((v) => ({
      id: v.id,
      label: `${v.name} (${v.city} · ${v.capacity} cap)`,
    }));

    organizers = rawOrganizers.map((o) => ({
      id: o.id,
      label: `${o.name} — ${o.organization}`,
    }));
  } catch (error) {
    dbError =
      error instanceof Error
        ? error.message
        : "Unable to query PostgreSQL database.";
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Events & Schedule Planner</h1>
          <p className="page-subtitle">
            Orchestrate event launches, venue availability checks, and
            collision-free session tracks.
          </p>
        </div>
      </div>

      {dbError ? (
        <div className="card">
          <div className="alert alert-warning">
            <strong>Database offline:</strong> {dbError}
          </div>
        </div>
      ) : (
        <EventsWorkspace
          events={events}
          sessions={sessions}
          venues={venues}
          organizers={organizers}
        />
      )}
    </div>
  );
}
