import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import {
  createEventWithDefaults,
  listEventsWithFullContext,
} from "@/modules/eventHub";
import { listVenuesWithUtilization } from "@/modules/venueCoordinator";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [events, venues, organizers] = await Promise.all([
      listEventsWithFullContext(),
      listVenuesWithUtilization(),
      prisma.organizer.findMany({ orderBy: { name: "asc" } }),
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

export async function POST(request: NextRequest) {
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
