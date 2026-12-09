import { RegistrationStatus } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import { updateRegistrationSchema } from "@/lib/sharedHelpers";
import {
  checkInAttendeeRegistration,
  evaluateAndUpgradeBadgeAccess,
} from "@/modules/attendeeRegistry";
import {
  cancelRegistrationAndRebalance,
  listRegistrationsEnriched,
  recalculateEventInventoryState,
  registerAttendeeForTier,
} from "@/modules/ticketBroker";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const eventId = request.nextUrl.searchParams.get("eventId") ?? undefined;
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

export async function POST(request: NextRequest) {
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

export async function PATCH(request: NextRequest) {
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

    // CONFIRM action
    const updated = await prisma.registration.update({
      where: { id: parsed.registrationId },
      data: { status: RegistrationStatus.CONFIRMED },
      include: {
        attendee: { include: { badge: true } },
        ticketTier: true,
        event: true,
      },
    });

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
