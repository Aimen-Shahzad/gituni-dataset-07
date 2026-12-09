import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  evaluateAndUpgradeBadgeAccess,
  getAttendeePersonalAgenda,
  listAttendeesWithBadges,
  upsertAttendeeAndBadge,
} from "@/modules/attendeeRegistry";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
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

export async function POST(request: NextRequest) {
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
