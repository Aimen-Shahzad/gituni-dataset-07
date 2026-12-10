import { NextRequest } from "next/server";
import {
  handleCreateEvent,
  handleListEvents,
} from "@/controllers/eventOperationsController";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleListEvents();
}

export async function POST(request: NextRequest) {
  return handleCreateEvent(request);
}
