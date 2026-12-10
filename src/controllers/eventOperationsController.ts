import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  deleteEventRecord,
  fetchOrganizersOrdered,
} from "@/core/sharedDataAccess";
import {
  createEventWithDefaults,
  getEventDetail,
  listEventsWithFullContext,
  updateEventStatusAndCascade,
} from "@/services/eventCoreService";
import { computeOrganizerScorecard } from "@/services/pricingAndTelemetryService";
import {
  createSessionWithCrossChecks,
  listSessionsWithConflicts,
  listVenuesWithUtilization,
} from "@/services/venueAndScheduleService";

export async function handleListEvents() {
  try {
    const [events, venues, organizers] = await Promise.all([
      listEventsWithFullContext(),
      listVenuesWithUtilization(),
      fetchOrganizersOrdered(),
    ]);

    return NextResponse.json({
      events,
      venues,
      organizers,
    });
  } catch (error) {
    console.error("GET /api/events error:", error);
    return NextResponse.json(
      { error: "Failed to load events." },
      { status: 500 }
    );
  }
}

export async function handleCreateEvent(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await createEventWithDefaults(body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid event payload.", details: error.flatten() },
        { status: 400 }
      );
    }
    const message =
      error instanceof Error ? error.message : "Failed to create event.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function handleGetEventDetail(id: string) {
  try {
    const detail = await getEventDetail(id);
    if (!detail) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }
    const organizerScorecard = await computeOrganizerScorecard(
      detail.organizerId
    );
    return NextResponse.json({ ...detail, organizerScorecard });
  } catch (error) {
    console.error("GET /api/events/[id] error:", error);
    return NextResponse.json(
      { error: "Failed to fetch event detail." },
      { status: 500 }
    );
  }
}

export async function handleUpdateEvent(id: string, request: NextRequest) {
  try {
    const body = await request.json();
    const result = await updateEventStatusAndCascade(id, body);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid event update payload.", details: error.flatten() },
        { status: 400 }
      );
    }
    const message =
      error instanceof Error ? error.message : "Failed to update event.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function handleDeleteEvent(id: string) {
  try {
    const deleted = await deleteEventRecord(id);
    if (!deleted) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error("DELETE /api/events/[id] error:", error);
    return NextResponse.json(
      { error: "Failed to delete event." },
      { status: 500 }
    );
  }
}

export async function handleListSessions(request: NextRequest) {
  try {
    const eventId = request.nextUrl.searchParams.get("eventId") ?? undefined;
    const sessions = await listSessionsWithConflicts(eventId);
    return NextResponse.json({ sessions });
  } catch (error) {
    console.error("GET /api/sessions error:", error);
    return NextResponse.json(
      { error: "Failed to load sessions." },
      { status: 500 }
    );
  }
}

export async function handleCreateSession(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await createSessionWithCrossChecks(body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid session payload.", details: error.flatten() },
        { status: 400 }
      );
    }
    const message =
      error instanceof Error ? error.message : "Failed to create session.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
