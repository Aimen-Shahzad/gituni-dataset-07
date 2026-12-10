import { NextRequest } from "next/server";
import {
  handleCreateAttendee,
  handleListAttendees,
} from "@/controllers/ticketingAndAccessController";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handleListAttendees(request);
}

export async function POST(request: NextRequest) {
  return handleCreateAttendee(request);
}
