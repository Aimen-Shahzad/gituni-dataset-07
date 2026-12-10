import { NextRequest } from "next/server";
import {
  handleCreateOrAttachSponsor,
  handleListSponsors,
} from "@/controllers/partnersAndVenuesController";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleListSponsors();
}

export async function POST(request: NextRequest) {
  return handleCreateOrAttachSponsor(request);
}
