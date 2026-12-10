import { NextRequest } from "next/server";
import {
  handleCreateVenue,
  handleListVenues,
} from "@/controllers/partnersAndVenuesController";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleListVenues();
}

export async function POST(request: NextRequest) {
  return handleCreateVenue(request);
}
