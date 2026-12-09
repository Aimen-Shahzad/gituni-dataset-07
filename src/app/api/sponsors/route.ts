import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  attachSponsorToEvent,
  createSponsorProfile,
  listSponsorsAndDeals,
} from "@/modules/sponsorRelations";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const sponsors = await listSponsorsAndDeals();
    return NextResponse.json({ sponsors });
  } catch (error) {
    console.error("GET /api/sponsors error:", error);
    return NextResponse.json(
      { error: "Failed to load sponsors." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Record<string, unknown>;

    if (body.mode === "ATTACH_EVENT" || (body.eventId && body.sponsorId)) {
      const result = await attachSponsorToEvent(body);
      return NextResponse.json(result, { status: 201 });
    }

    const sponsor = await createSponsorProfile(body);
    return NextResponse.json({ sponsor }, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid sponsor payload.", details: error.flatten() },
        { status: 400 }
      );
    }
    const message =
      error instanceof Error ? error.message : "Sponsor operation failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
