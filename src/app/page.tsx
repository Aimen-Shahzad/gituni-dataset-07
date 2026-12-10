import Link from "next/link";
import { formatCurrency, formatDateTime } from "@/core/domainRules";
import { getDashboardTelemetry } from "@/services/pricingAndTelemetryService";

export const dynamic = "force-dynamic";

function statusBadgeClass(status: string): string {
  switch (status) {
    case "PUBLISHED":
      return "badge badge-success";
    case "SOLD_OUT":
      return "badge badge-primary";
    case "DRAFT":
      return "badge badge-warning";
    case "CANCELLED":
      return "badge badge-danger";
    default:
      return "badge badge-neutral";
  }
}

export default async function DashboardPage() {
  let telemetry: Awaited<ReturnType<typeof getDashboardTelemetry>> | null = null;
  let dbError: string | null = null;

  try {
    telemetry = await getDashboardTelemetry();
  } catch (error) {
    dbError =
      error instanceof Error
        ? error.message
        : "PostgreSQL database is unreachable.";
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">EventSphere Operations Console</h1>
          <p className="page-subtitle">
            Live portfolio metrics across events, venues, dynamic ticket pricing,
            attendee badges, sponsors, and schedules.
          </p>
        </div>
        <div className="actions-row">
          <Link href="/events" className="btn btn-primary">
            Manage Events
          </Link>
          <Link href="/tickets" className="btn btn-secondary">
            Register Attendee
          </Link>
          <Link href="/sponsors" className="btn btn-secondary">
            Sponsors & Venues
          </Link>
        </div>
      </div>

      {dbError || !telemetry ? (
        <div className="card">
          <div className="alert alert-warning">
            <strong>Database connection unavailable:</strong> {dbError}
          </div>
          <p className="muted">
            Start PostgreSQL via <code>docker compose up -d</code>, copy{" "}
            <code>.env.example</code> to <code>.env</code>, then run{" "}
            <code>npm run db:migrate</code> and <code>npm run db:seed</code>.
          </p>
        </div>
      ) : (
        <>
          <section className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">Active Events</div>
              <div className="kpi-value">{telemetry.kpis.totalEvents}</div>
              <div className="kpi-sub">
                {telemetry.kpis.publishedCount} live / sold-out ·{" "}
                {telemetry.kpis.totalVenues} venues
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Registrations & Badges</div>
              <div className="kpi-value">
                {telemetry.kpis.totalRegistrations}
              </div>
              <div className="kpi-sub">
                {telemetry.kpis.totalAttendees} attendees ·{" "}
                {telemetry.kpis.vipBadgeHolders} VIP/Sponsor badges
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Gross Portfolio Revenue</div>
              <div className="kpi-value">
                {formatCurrency(telemetry.kpis.totalGrossRevenueCents)}
              </div>
              <div className="kpi-sub">
                Tickets {formatCurrency(telemetry.kpis.totalTicketRevenueCents)}{" "}
                + Sponsors{" "}
                {formatCurrency(telemetry.kpis.totalSponsorRevenueCents)}
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Net Portfolio Margin</div>
              <div className="kpi-value">
                {formatCurrency(telemetry.kpis.netPortfolioMarginCents)}
              </div>
              <div className="kpi-sub">
                Overhead{" "}
                {formatCurrency(telemetry.kpis.totalVenueOverheadCents)} ·{" "}
                {telemetry.kpis.totalSessions} sessions (
                {telemetry.kpis.totalCollisions} conflicts)
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Event Portfolio Readiness</h2>
                <p className="card-desc">
                  Cross-checked across venue capacity, ticket quotas, sponsor
                  subsidies, and room collision detection.
                </p>
              </div>
              <Link href="/events" className="btn btn-secondary btn-sm">
                Open Events Workspace
              </Link>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Venue & Dates</th>
                    <th>Status</th>
                    <th>Tickets</th>
                    <th>Gross / Net</th>
                    <th>Readiness</th>
                  </tr>
                </thead>
                <tbody>
                  {telemetry.eventHighlights.map((evt) => (
                    <tr key={evt.id}>
                      <td>
                        <strong>{evt.title}</strong>
                        <div className="muted">
                          {evt.category} · Organizer: {evt.organizerName}
                        </div>
                      </td>
                      <td>
                        <div>
                          {evt.venueName} ({evt.venueCity})
                        </div>
                        <div className="muted">
                          {formatDateTime(evt.startsAt)}
                        </div>
                      </td>
                      <td>
                        <span className={statusBadgeClass(evt.status)}>
                          {evt.status}
                        </span>
                      </td>
                      <td>
                        <div>
                          {evt.soldTickets} / {evt.totalQuota} (
                          {evt.fillRatePercent}%)
                        </div>
                        <div className="progress-track" style={{ marginTop: 6 }}>
                          <div
                            className="progress-fill"
                            style={{
                              width: `${Math.min(100, evt.fillRatePercent)}%`,
                            }}
                          />
                        </div>
                      </td>
                      <td>
                        <div>{formatCurrency(evt.grossRevenueCents)}</div>
                        <div className="muted">
                          Net {formatCurrency(evt.netMarginCents)}
                        </div>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            evt.readinessGrade === "A"
                              ? "badge-success"
                              : evt.readinessGrade === "B"
                                ? "badge-primary"
                                : "badge-warning"
                          }`}
                        >
                          {evt.readinessScore}/100 ({evt.readinessGrade})
                        </span>
                        <div className="muted" style={{ marginTop: 4 }}>
                          {evt.sponsorCount} sponsors · {evt.sessionCount}{" "}
                          sessions
                        </div>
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
                  <h2 className="card-title">Venue Utilization</h2>
                  <p className="card-desc">
                    Capacity load, room allocation, and sponsor-offset rental
                    overhead.
                  </p>
                </div>
                <Link href="/sponsors" className="btn btn-secondary btn-sm">
                  View Venues
                </Link>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Venue</th>
                      <th>Capacity</th>
                      <th>Active Events</th>
                      <th>Est. Overhead</th>
                    </tr>
                  </thead>
                  <tbody>
                    {telemetry.venues.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <strong>{v.name}</strong>
                          <div className="muted">
                            {v.city} · {v.roomCount} rooms
                          </div>
                        </td>
                        <td>
                          {v.capacity.toLocaleString()} seats
                          <div className="muted">
                            Avg fill: {v.avgFillRatePercent}%
                          </div>
                        </td>
                        <td>{v.activeEventCount}</td>
                        <td>
                          {formatCurrency(v.totalEstimatedOverheadCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Module Coupling Topology</h2>
                  <p className="card-desc">
                    Inter-module fan-out across EventSphere&apos;s tightly
                    interdependent domain modules.
                  </p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Module</th>
                      <th>Fan-Out</th>
                      <th>Direct Imports</th>
                    </tr>
                  </thead>
                  <tbody>
                    {telemetry.couplingSnapshot.map((mod) => (
                      <tr key={mod.module}>
                        <td>
                          <code>{mod.module}</code>
                        </td>
                        <td>
                          <span className="badge badge-warning">
                            {mod.fanOut} deps
                          </span>
                        </td>
                        <td>
                          <div className="pill-list">
                            {mod.imports.map((imp) => (
                              <span key={imp} className="badge badge-neutral">
                                {imp}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
