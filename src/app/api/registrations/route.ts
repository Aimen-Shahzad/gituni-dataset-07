import { NextRequest } from "next/server";
import {
  handleCreateRegistration,
  handleListRegistrations,
  handleUpdateRegistration,
} from "@/controllers/ticketingAndAccessController";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handleListRegistrations(request);
}

export async function POST(request: NextRequest) {
  return handleCreateRegistration(request);
}

export async function PATCH(request: NextRequest) {
  return handleUpdateRegistration(request);
}
