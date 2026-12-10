import { prisma } from "@/lib/prisma";
import {
  SponsorsWorkspace,
  type SerializedSponsorItem,
  type SerializedVenueItem,
} from "@/components/SponsorsWorkspace";
import { listSponsorsAndDeals } from "@/services/sponsorPerksService";
import { listVenuesWithUtilization } from "@/services/venueAndScheduleService";

export const dynamic = "force-dynamic";

export default async function SponsorsPage() {
  let sponsors: SerializedSponsorItem[] = [];
  let venues: SerializedVenueItem[] = [];
  let events: { id: string; title: string }[] = [];
  let dbError: string | null = null;

  try {
    const [rawSponsors, rawVenues, rawEvents] = await Promise.all([
      listSponsorsAndDeals(),
      listVenuesWithUtilization(),
      prisma.event.findMany({
        select: { id: true, title: true },
        orderBy: { startsAt: "asc" },
      }),
    ]);

    sponsors = rawSponsors.map((sp) => ({
      id: sp.id,
      name: sp.name,
      slug: sp.slug,
      industry: sp.industry,
      websiteUrl: sp.websiteUrl,
      contactEmail: sp.contactEmail,
      totalContributedCents: sp.totalContributedCents,
      totalVipPasses: sp.totalVipPasses,
      dealCount: sp.dealCount,
      deals: sp.eventSponsors.map((d) => ({
        id: d.id,
        eventId: d.eventId,
        eventTitle: d.event.title,
        venueCity: d.event.venue.city,
        tier: d.tier,
        contributionCents: d.contributionCents,
        vipPassAllocation: d.vipPassAllocation,
        boothCode: d.boothCode,
        eventRevenueSharePercent: d.eventRevenueSharePercent,
      })),
    }));

    venues = rawVenues.map((v) => ({
      id: v.id,
      name: v.name,
      slug: v.slug,
      address: v.address,
      city: v.city,
      capacity: v.capacity,
      roomCount: v.roomCount,
      hasAvSuite: v.hasAvSuite,
      hourlyRateCents: v.hourlyRateCents,
      activeEventCount: v.activeEventCount,
      avgFillRatePercent: v.avgFillRatePercent,
      totalEstimatedOverheadCents: v.totalEstimatedOverheadCents,
      totalSponsorshipBackedCents: v.totalSponsorshipBackedCents,
    }));

    events = rawEvents;
  } catch (error) {
    dbError =
      error instanceof Error
        ? error.message
        : "Unable to query PostgreSQL database.";
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Sponsors & Venues Operations</h1>
          <p className="page-subtitle">
            Manage PLATINUM/GOLD/SILVER event sponsorship deals, booth
            allocations, and physical venue capacity.
          </p>
        </div>
      </div>

      {dbError ? (
        <div className="card">
          <div className="alert alert-warning">
            <strong>Database offline:</strong> {dbError}
          </div>
        </div>
      ) : (
        <SponsorsWorkspace
          sponsors={sponsors}
          venues={venues}
          events={events}
        />
      )}
    </div>
  );
}
