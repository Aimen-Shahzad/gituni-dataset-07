import { NextRequest } from "next/server";
import {
  handleCreateSession,
  handleListSessions,
} from "@/controllers/eventOperationsController";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handleListSessions(request);
}

export async function POST(request: NextRequest) {
  return handleCreateSession(request);
}
