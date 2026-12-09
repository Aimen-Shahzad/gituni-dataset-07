"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrency } from "@/lib/sharedHelpers";

export interface SerializedSponsorDeal {
  id: string;
  eventId: string;
  eventTitle: string;
  venueCity: string;
  tier: string;
  contributionCents: number;
  vipPassAllocation: number;
  boothCode: string | null;
  eventRevenueSharePercent: number;
}

export interface SerializedSponsorItem {
  id: string;
  name: string;
  slug: string;
  industry: string;
  websiteUrl: string | null;
  contactEmail: string;
  totalContributedCents: number;
  totalVipPasses: number;
  dealCount: number;
  deals: SerializedSponsorDeal[];
}

export interface SerializedVenueItem {
  id: string;
  name: string;
  slug: string;
  address: string;
  city: string;
  capacity: number;
  roomCount: number;
  hasAvSuite: boolean;
  hourlyRateCents: number;
  activeEventCount: number;
  avgFillRatePercent: number;
  totalEstimatedOverheadCents: number;
  totalSponsorshipBackedCents: number;
}

interface EventOption {
  id: string;
  title: string;
}

interface SponsorsWorkspaceProps {
  sponsors: SerializedSponsorItem[];
  venues: SerializedVenueItem[];
  events: EventOption[];
}

export function SponsorsWorkspace({
  sponsors,
  venues,
  events,
}: SponsorsWorkspaceProps) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Attach sponsor deal form
  const [dealEventId, setDealEventId] = useState(events[0]?.id ?? "");
  const [dealSponsorId, setDealSponsorId] = useState(sponsors[0]?.id ?? "");
  const [dealTier, setDealTier] = useState<"PLATINUM" | "GOLD" | "SILVER">(
    "GOLD"
  );
  const [contributionDollars, setContributionDollars] = useState("15000");
  const [vipPassAllocation, setVipPassAllocation] = useState("6");
  const [boothCode, setBoothCode] = useState("");

  // Create sponsor form
  const [sponsorName, setSponsorName] = useState("");
  const [industry, setIndustry] = useState("Cloud Infrastructure");
  const [contactEmail, setContactEmail] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");

  // Create venue form
  const [venueName, setVenueName] = useState("");
  const [venueAddress, setVenueAddress] = useState("");
  const [venueCity, setVenueCity] = useState("");
  const [venueCapacity, setVenueCapacity] = useState("300");
  const [venueRooms, setVenueRooms] = useState("4");
  const [venueRateDollars, setVenueRateDollars] = useState("650");
  const [venueHasAv, setVenueHasAv] = useState(true);

  async function handleAttachSponsor(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/sponsors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "ATTACH_EVENT",
          eventId: dealEventId,
          sponsorId: dealSponsorId,
          tier: dealTier,
          contributionCents: Math.round(Number(contributionDollars || 0) * 100),
          vipPassAllocation: Number(vipPassAllocation || 2),
          boothCode: boothCode || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to attach sponsor.");

      setFeedback({
        type: "success",
        text: `Attached ${data.deal.sponsor.name} (${data.deal.tier}, booth ${data.deal.boothCode}) to ${data.deal.event.title}. Updated ticket subsidies & ${data.upgradedBadgeCount} sponsor badge(s).`,
      });
      setBoothCode("");
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to attach sponsor.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateSponsor(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/sponsors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: sponsorName,
          industry,
          contactEmail,
          websiteUrl: websiteUrl || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create sponsor.");
      setFeedback({
        type: "success",
        text: `Registered sponsor "${data.sponsor.name}".`,
      });
      setSponsorName("");
      setContactEmail("");
      setWebsiteUrl("");
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to create sponsor.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateVenue(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/venues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: venueName,
          address: venueAddress,
          city: venueCity,
          capacity: Number(venueCapacity || 200),
          roomCount: Number(venueRooms || 4),
          hasAvSuite: venueHasAv,
          hourlyRateCents: Math.round(Number(venueRateDollars || 450) * 100),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add venue.");
      setFeedback({
        type: "success",
        text: `Added venue "${data.venue.name}" (${data.venue.city}).`,
      });
      setVenueName("");
      setVenueAddress("");
      setVenueCity("");
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to add venue.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      {feedback && (
        <div
          className={`alert ${
            feedback.type === "success" ? "alert-success" : "alert-error"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Sponsor Portfolio & M:N Event Deals</h2>
            <p className="card-desc">
              Sponsorship deals subsidize ticket prices, offset venue overhead,
              assign expo booths, and unlock SPONSOR_VIP badges.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Sponsor</th>
                <th>Total Backing</th>
                <th>VIP Pass Pool</th>
                <th>Event Sponsorship Deals</th>
              </tr>
            </thead>
            <tbody>
              {sponsors.map((sp) => (
                <tr key={sp.id}>
                  <td>
                    <strong>{sp.name}</strong>
                    <div className="muted">
                      {sp.industry} · {sp.contactEmail}
                    </div>
                  </td>
                  <td>
                    <strong>{formatCurrency(sp.totalContributedCents)}</strong>
                    <div className="muted">{sp.dealCount} event(s)</div>
                  </td>
                  <td>{sp.totalVipPasses} VIP passes</td>
                  <td>
                    {sp.deals.length === 0 ? (
                      <span className="muted">No active event deals</span>
                    ) : (
                      <div className="pill-list">
                        {sp.deals.map((d) => (
                          <span
                            key={d.id}
                            className={`badge ${
                              d.tier === "PLATINUM"
                                ? "badge-primary"
                                : d.tier === "GOLD"
                                  ? "badge-warning"
                                  : "badge-neutral"
                            }`}
                          >
                            {d.tier} · {d.eventTitle} (
                            {formatCurrency(d.contributionCents)} ·{" "}
                            {d.boothCode ?? "TBD"})
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Attach Sponsor to Event</h2>
              <p className="card-desc">
                Creates/updates M:N <code>EventSponsor</code> record and
                cascades booth, VIP quota, badge, and subsidy changes.
              </p>
            </div>
          </div>
          <form onSubmit={handleAttachSponsor} className="form-grid">
            <div className="field full">
              <label htmlFor="sp-event">Event</label>
              <select
                id="sp-event"
                value={dealEventId}
                onChange={(e) => setDealEventId(e.target.value)}
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sp-sponsor">Sponsor</label>
              <select
                id="sp-sponsor"
                value={dealSponsorId}
                onChange={(e) => setDealSponsorId(e.target.value)}
              >
                {sponsors.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sp-tier">Tier</label>
              <select
                id="sp-tier"
                value={dealTier}
                onChange={(e) =>
                  setDealTier(
                    e.target.value as "PLATINUM" | "GOLD" | "SILVER"
                  )
                }
              >
                <option value="PLATINUM">PLATINUM</option>
                <option value="GOLD">GOLD</option>
                <option value="SILVER">SILVER</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="sp-contrib">Contribution ($)</label>
              <input
                id="sp-contrib"
                type="number"
                min={500}
                required
                value={contributionDollars}
                onChange={(e) => setContributionDollars(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="sp-vip">VIP Pass Allocation</label>
              <input
                id="sp-vip"
                type="number"
                min={0}
                value={vipPassAllocation}
                onChange={(e) => setVipPassAllocation(e.target.value)}
              />
            </div>
            <div className="field full">
              <label htmlFor="sp-booth">Booth Code (optional auto-assign)</label>
              <input
                id="sp-booth"
                value={boothCode}
                onChange={(e) => setBoothCode(e.target.value)}
                placeholder="Leave blank to auto-assign by tier & venue"
              />
            </div>
            <div className="field full">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? "Saving Deal..." : "Attach Sponsor Deal"}
              </button>
            </div>
          </form>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Register New Sponsor</h2>
              <p className="card-desc">
                Add a corporate partner to the EventSphere sponsor directory.
              </p>
            </div>
          </div>
          <form onSubmit={handleCreateSponsor} className="form-grid">
            <div className="field full">
              <label htmlFor="new-sp-name">Sponsor Name</label>
              <input
                id="new-sp-name"
                required
                value={sponsorName}
                onChange={(e) => setSponsorName(e.target.value)}
                placeholder="e.g. HyperGrid Compute"
              />
            </div>
            <div className="field">
              <label htmlFor="new-sp-ind">Industry</label>
              <input
                id="new-sp-ind"
                required
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="new-sp-email">Contact Email</label>
              <input
                id="new-sp-email"
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="partners@hypergrid.example"
              />
            </div>
            <div className="field full">
              <label htmlFor="new-sp-web">Website URL (optional)</label>
              <input
                id="new-sp-web"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://hypergrid.example"
              />
            </div>
            <div className="field full">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? "Registering..." : "Create Sponsor Profile"}
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Venue Inventory & Utilization</h2>
            <p className="card-desc">
              Track physical capacity, room limits, AV suites, and net overhead
              after sponsor booth offsets.
            </p>
          </div>
        </div>
        <div className="table-wrap" style={{ marginBottom: "1.25rem" }}>
          <table>
            <thead>
              <tr>
                <th>Venue</th>
                <th>Capacity & Rooms</th>
                <th>Hourly Rate</th>
                <th>Active Events</th>
                <th>Net Overhead / Sponsor Backing</th>
              </tr>
            </thead>
            <tbody>
              {venues.map((v) => (
                <tr key={v.id}>
                  <td>
                    <strong>{v.name}</strong>
                    <div className="muted">
                      {v.address}, {v.city}
                    </div>
                  </td>
                  <td>
                    {v.capacity.toLocaleString()} seats · {v.roomCount} rooms
                    <div className="muted">
                      {v.hasAvSuite ? "Full AV Suite" : "Standard AV"} · Avg
                      fill {v.avgFillRatePercent}%
                    </div>
                  </td>
                  <td>{formatCurrency(v.hourlyRateCents)}/hr</td>
                  <td>{v.activeEventCount}</td>
                  <td>
                    <div>{formatCurrency(v.totalEstimatedOverheadCents)}</div>
                    <div className="muted">
                      Sponsored {formatCurrency(v.totalSponsorshipBackedCents)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className="card-title" style={{ marginBottom: "0.75rem" }}>
          Add New Venue
        </h3>
        <form onSubmit={handleCreateVenue} className="form-grid">
          <div className="field">
            <label htmlFor="v-name">Venue Name</label>
            <input
              id="v-name"
              required
              value={venueName}
              onChange={(e) => setVenueName(e.target.value)}
              placeholder="e.g. Pier 27 Waterfront Pavilion"
            />
          </div>
          <div className="field">
            <label htmlFor="v-addr">Address</label>
            <input
              id="v-addr"
              required
              value={venueAddress}
              onChange={(e) => setVenueAddress(e.target.value)}
              placeholder="27 Embarcadero"
            />
          </div>
          <div className="field">
            <label htmlFor="v-city">City</label>
            <input
              id="v-city"
              required
              value={venueCity}
              onChange={(e) => setVenueCity(e.target.value)}
              placeholder="San Francisco"
            />
          </div>
          <div className="field">
            <label htmlFor="v-cap">Capacity</label>
            <input
              id="v-cap"
              type="number"
              min={20}
              value={venueCapacity}
              onChange={(e) => setVenueCapacity(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="v-rooms">Room Count</label>
            <input
              id="v-rooms"
              type="number"
              min={1}
              value={venueRooms}
              onChange={(e) => setVenueRooms(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="v-rate">Hourly Rate ($)</label>
            <input
              id="v-rate"
              type="number"
              min={50}
              value={venueRateDollars}
              onChange={(e) => setVenueRateDollars(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="v-av">AV Production Suite</label>
            <select
              id="v-av"
              value={venueHasAv ? "yes" : "no"}
              onChange={(e) => setVenueHasAv(e.target.value === "yes")}
            >
              <option value="yes">Included</option>
              <option value="no">Basic Audio Only</option>
            </select>
          </div>
          <div className="field full">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? "Saving Venue..." : "Add Venue"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
