import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { listEventsWithFullContext } from "@/services/eventCoreService";
import {
  attachSponsorToEvent,
  createSponsorProfile,
  listSponsorsAndDeals,
} from "@/services/sponsorPerksService";
import {
  createVenue,
  listVenuesWithUtilization,
} from "@/services/venueAndScheduleService";

export async function handleListVenues() {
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

export async function handleCreateVenue(request: NextRequest) {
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

export async function handleListSponsors() {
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

export async function handleCreateOrAttachSponsor(request: NextRequest) {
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

export async function getPartnersDashboardBootstrap() {
  const [sponsors, venues, events] = await Promise.all([
    listSponsorsAndDeals(),
    listVenuesWithUtilization(),
    listEventsWithFullContext(),
  ]);
  return { sponsors, venues, events };
}
