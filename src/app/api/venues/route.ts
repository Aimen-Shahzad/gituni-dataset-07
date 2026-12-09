import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  createVenue,
  listVenuesWithUtilization,
} from "@/modules/venueCoordinator";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const venues = await listVenuesWithUtilization();
    return NextResponse.json({ venues });
  } catch (error) {
    console.error("GET /api/venues error:", error);
    return NextResponse.json(
      { error: "Failed to load venues." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const venue = await createVenue(body);
    return NextResponse.json({ venue }, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid venue payload.", details: error.flatten() },
        { status: 400 }
      );
    }
    const message =
      error instanceof Error ? error.message : "Failed to create venue.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
