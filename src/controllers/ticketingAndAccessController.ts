import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { confirmRegistrationRecord } from "@/core/sharedDataAccess";
import { updateRegistrationSchema } from "@/core/validation";
import { computeDynamicTierPrice } from "@/services/pricingAndTelemetryService";
import {
  cancelRegistrationAndRebalance,
  checkInAttendeeRegistration,
  evaluateAndUpgradeBadgeAccess,
  getAttendeePersonalAgenda,
  listAttendeesWithBadges,
  listRegistrationsEnriched,
  recalculateEventInventoryState,
  registerAttendeeForTier,
  upsertAttendeeAndBadge,
} from "@/services/ticketingAndAccessService";

export async function handleListRegistrations(request: NextRequest) {
  try {
    const eventId = request.nextUrl.searchParams.get("eventId") ?? undefined;
    const tierId = request.nextUrl.searchParams.get("quoteTierId");
    if (tierId) {
      const quote = await computeDynamicTierPrice(tierId);
      return NextResponse.json({ quote });
    }
    const registrations = await listRegistrationsEnriched(eventId);
    return NextResponse.json({ registrations });
  } catch (error) {
    console.error("GET /api/registrations error:", error);
    return NextResponse.json(
      { error: "Failed to load registrations." },
      { status: 500 }
    );
  }
}

export async function handleCreateRegistration(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await registerAttendeeForTier(body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid registration payload.", details: error.flatten() },
        { status: 400 }
      );
    }
    const message =
      error instanceof Error ? error.message : "Registration failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function handleUpdateRegistration(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = updateRegistrationSchema.parse(body);

    if (parsed.action === "CHECK_IN") {
      const result = await checkInAttendeeRegistration(parsed.registrationId);
      return NextResponse.json(result);
    }

    if (parsed.action === "CANCEL") {
      const result = await cancelRegistrationAndRebalance(
        parsed.registrationId
      );
      return NextResponse.json(result);
    }

    const updated = await confirmRegistrationRecord(parsed.registrationId);
    const [inventory, badge] = await Promise.all([
      recalculateEventInventoryState(updated.eventId),
      evaluateAndUpgradeBadgeAccess(updated.attendeeId, updated.eventId),
    ]);

    return NextResponse.json({
      registration: updated,
      inventory,
      badge,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid registration action.", details: error.flatten() },
        { status: 400 }
      );
    }
    const message =
      error instanceof Error ? error.message : "Failed to update registration.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function handleListAttendees(request: NextRequest) {
  try {
    const attendeeId = request.nextUrl.searchParams.get("attendeeId");
    if (attendeeId) {
      const agenda = await getAttendeePersonalAgenda(attendeeId);
      return NextResponse.json({ attendeeId, agenda });
    }

    const attendees = await listAttendeesWithBadges();
    return NextResponse.json({ attendees });
  } catch (error) {
    console.error("GET /api/attendees error:", error);
    return NextResponse.json(
      { error: "Failed to load attendees." },
      { status: 500 }
    );
  }
}

export async function handleCreateAttendee(request: NextRequest) {
  try {
    const body = await request.json();
    const attendee = await upsertAttendeeAndBadge(body);
    const badge = await evaluateAndUpgradeBadgeAccess(attendee.id);
    return NextResponse.json({ attendee, badge }, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid attendee payload.", details: error.flatten() },
        { status: 400 }
      );
    }
    const message =
      error instanceof Error ? error.message : "Failed to save attendee.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
