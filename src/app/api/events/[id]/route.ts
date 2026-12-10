import { NextRequest } from "next/server";
import {
  handleDeleteEvent,
  handleGetEventDetail,
  handleUpdateEvent,
} from "@/controllers/eventOperationsController";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleGetEventDetail(id);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleUpdateEvent(id, request);
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleDeleteEvent(id);
}
