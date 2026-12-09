"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrency, formatDateTime } from "@/lib/sharedHelpers";

export interface SerializedEventItem {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: string;
  status: string;
  startsAt: string;
  endsAt: string;
  organizerName: string;
  venueName: string;
  venueCity: string;
  totalQuota: number;
  totalSold: number;
  fillRatePercent: number;
  collisionCount: number;
  readinessScore: number;
  readinessGrade: string;
  readinessWarnings: string[];
  grossRevenueCents: number;
  netMarginCents: number;
  sponsorCount: number;
  surgeFactor: number;
}

export interface SerializedSessionItem {
  id: string;
  eventId: string;
  eventTitle: string;
  title: string;
  speakerName: string;
  track: string;
  roomLabel: string;
  capacityHint: number;
  startsAt: string;
  endsAt: string;
  hasCollision: boolean;
  collisionDetails: string[];
  projectedAttendees: number;
  overflowRisk: boolean;
  sponsorKeynoteLabel: string | null;
}

interface OptionItem {
  id: string;
  label: string;
}

interface EventsWorkspaceProps {
  events: SerializedEventItem[];
  sessions: SerializedSessionItem[];
  venues: OptionItem[];
  organizers: OptionItem[];
}

export function EventsWorkspace({
  events,
  sessions,
  venues,
  organizers,
}: EventsWorkspaceProps) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create event form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Conference");
  const [organizerId, setOrganizerId] = useState(organizers[0]?.id ?? "");
  const [venueId, setVenueId] = useState(venues[0]?.id ?? "");
  const [startsAt, setStartsAt] = useState("2026-11-18T09:00");
  const [endsAt, setEndsAt] = useState("2026-11-19T17:30");
  const [generalPriceDollars, setGeneralPriceDollars] = useState("249");
  const [vipPriceDollars, setVipPriceDollars] = useState("599");

  // Create session form state
  const [sessionEventId, setSessionEventId] = useState(events[0]?.id ?? "");
  const [sessionTitle, setSessionTitle] = useState("");
  const [speakerName, setSpeakerName] = useState("");
  const [track, setTrack] = useState("Architecture");
  const [roomLabel, setRoomLabel] = useState("Room B - Pacific");
  const [capacityHint, setCapacityHint] = useState("150");
  const [sessionStartsAt, setSessionStartsAt] = useState("2026-09-14T15:00");
  const [sessionEndsAt, setSessionEndsAt] = useState("2026-09-14T16:00");

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          category,
          organizerId,
          venueId,
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(endsAt).toISOString(),
          status: "PUBLISHED",
          generalPriceCents: Math.round(Number(generalPriceDollars || 0) * 100),
          vipPriceCents: Math.round(Number(vipPriceDollars || 0) * 100),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create event.");
      }
      setFeedback({
        type: "success",
        text: `Created "${data.event.title}" with default General & VIP ticket tiers.`,
      });
      setTitle("");
      setDescription("");
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to create event.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusTransition(eventId: string, nextStatus: string) {
    setFeedback(null);
    try {
      const res = await fetch(`/api/events/${eventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update status.");
      }
      setFeedback({
        type: "success",
        text: `Event status updated to ${nextStatus} and cascaded across inventory & badges.`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Update failed.",
      });
    }
  }

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: sessionEventId,
          title: sessionTitle,
          speakerName,
          track,
          roomLabel,
          capacityHint: Number(capacityHint || 120),
          startsAt: new Date(sessionStartsAt).toISOString(),
          endsAt: new Date(sessionEndsAt).toISOString(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to schedule session.");
      }
      const collisionNote =
        data.collisions?.length > 0
          ? ` Warning: ${data.collisions.length} room/speaker collision(s) flagged.`
          : "";
      setFeedback({
        type: "success",
        text: `Scheduled "${data.session.title}".${collisionNote}`,
      });
      setSessionTitle("");
      setSpeakerName("");
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to create session.",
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
            <h2 className="card-title">Active Event Directory</h2>
            <p className="card-desc">
              Manage lifecycle status transitions, monitor venue overhead, and
              review readiness warnings.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Venue & Schedule</th>
                <th>Capacity & Surge</th>
                <th>Financials</th>
                <th>Readiness</th>
                <th>Status Action</th>
              </tr>
            </thead>
            <tbody>
              {events.map((evt) => (
                <tr key={evt.id}>
                  <td>
                    <strong>{evt.title}</strong>
                    <div className="muted">
                      {evt.category} · {evt.organizerName}
                    </div>
                  </td>
                  <td>
                    <div>
                      {evt.venueName} ({evt.venueCity})
                    </div>
                    <div className="muted">
                      {formatDateTime(evt.startsAt)} —{" "}
                      {formatDateTime(evt.endsAt)}
                    </div>
                  </td>
                  <td>
                    <div>
                      {evt.totalSold} / {evt.totalQuota} sold (
                      {evt.fillRatePercent}%)
                    </div>
                    <div className="muted">
                      Surge {evt.surgeFactor}x · {evt.sponsorCount} sponsors
                    </div>
                  </td>
                  <td>
                    <div>Gross {formatCurrency(evt.grossRevenueCents)}</div>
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
                    {evt.readinessWarnings.length > 0 && (
                      <div className="muted" style={{ marginTop: 4 }}>
                        {evt.readinessWarnings[0]}
                      </div>
                    )}
                  </td>
                  <td>
                    <div className="actions-row">
                      <span className="badge badge-neutral">{evt.status}</span>
                      {evt.status !== "PUBLISHED" && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            handleStatusTransition(evt.id, "PUBLISHED")
                          }
                        >
                          Publish
                        </button>
                      )}
                      {evt.status !== "COMPLETED" && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            handleStatusTransition(evt.id, "COMPLETED")
                          }
                        >
                          Complete
                        </button>
                      )}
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
              <h2 className="card-title">Create New Event</h2>
              <p className="card-desc">
                Validates venue calendar availability and auto-creates General
                and VIP ticket tiers sized to venue capacity.
              </p>
            </div>
          </div>
          <form onSubmit={handleCreateEvent} className="form-grid">
            <div className="field full">
              <label htmlFor="evt-title">Event Title</label>
              <input
                id="evt-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Distributed Data Summit 2026"
              />
            </div>
            <div className="field full">
              <label htmlFor="evt-desc">Description</label>
              <textarea
                id="evt-desc"
                required
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe tracks, target audience, and keynotes..."
              />
            </div>
            <div className="field">
              <label htmlFor="evt-org">Organizer</label>
              <select
                id="evt-org"
                value={organizerId}
                onChange={(e) => setOrganizerId(e.target.value)}
              >
                {organizers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="evt-venue">Venue</label>
              <select
                id="evt-venue"
                value={venueId}
                onChange={(e) => setVenueId(e.target.value)}
              >
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="evt-cat">Category</label>
              <input
                id="evt-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="evt-gen">General Tier ($)</label>
              <input
                id="evt-gen"
                type="number"
                min={0}
                value={generalPriceDollars}
                onChange={(e) => setGeneralPriceDollars(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="evt-vip">VIP Tier ($)</label>
              <input
                id="evt-vip"
                type="number"
                min={0}
                value={vipPriceDollars}
                onChange={(e) => setVipPriceDollars(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="evt-start">Starts At</label>
              <input
                id="evt-start"
                type="datetime-local"
                required
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="evt-end">Ends At</label>
              <input
                id="evt-end"
                type="datetime-local"
                required
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </div>
            <div className="field full">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? "Creating Event..." : "Create & Publish Event"}
              </button>
            </div>
          </form>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Schedule Session Slot</h2>
              <p className="card-desc">
                Cross-checks room & speaker collisions, venue room count,
                sponsor keynote branding, and speaker badge upgrades.
              </p>
            </div>
          </div>
          <form onSubmit={handleCreateSession} className="form-grid">
            <div className="field full">
              <label htmlFor="ses-event">Event</label>
              <select
                id="ses-event"
                value={sessionEventId}
                onChange={(e) => setSessionEventId(e.target.value)}
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="field full">
              <label htmlFor="ses-title">Session Title</label>
              <input
                id="ses-title"
                required
                value={sessionTitle}
                onChange={(e) => setSessionTitle(e.target.value)}
                placeholder="e.g. Multi-Region Consensus in Practice"
              />
            </div>
            <div className="field">
              <label htmlFor="ses-speaker">Speaker Name</label>
              <input
                id="ses-speaker"
                required
                value={speakerName}
                onChange={(e) => setSpeakerName(e.target.value)}
                placeholder="e.g. Priya Nair"
              />
            </div>
            <div className="field">
              <label htmlFor="ses-track">Track</label>
              <input
                id="ses-track"
                value={track}
                onChange={(e) => setTrack(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ses-room">Room Label</label>
              <input
                id="ses-room"
                required
                value={roomLabel}
                onChange={(e) => setRoomLabel(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ses-cap">Room Capacity Hint</label>
              <input
                id="ses-cap"
                type="number"
                min={10}
                value={capacityHint}
                onChange={(e) => setCapacityHint(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ses-start">Starts At</label>
              <input
                id="ses-start"
                type="datetime-local"
                required
                value={sessionStartsAt}
                onChange={(e) => setSessionStartsAt(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ses-end">Ends At</label>
              <input
                id="ses-end"
                type="datetime-local"
                required
                value={sessionEndsAt}
                onChange={(e) => setSessionEndsAt(e.target.value)}
              />
            </div>
            <div className="field full">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? "Scheduling..." : "Add Session Slot"}
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Session Schedule & Collision Monitor</h2>
            <p className="card-desc">
              Real-time overlap detection across rooms and speakers with
              projected room attendance demand.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Session & Event</th>
                <th>Speaker & Track</th>
                <th>Room & Window</th>
                <th>Demand Fit</th>
                <th>Collision Check</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td>
                    <strong>{s.title}</strong>
                    <div className="muted">{s.eventTitle}</div>
                    {s.sponsorKeynoteLabel && (
                      <div style={{ marginTop: 4 }}>
                        <span className="badge badge-primary">
                          {s.sponsorKeynoteLabel}
                        </span>
                      </div>
                    )}
                  </td>
                  <td>
                    <div>{s.speakerName}</div>
                    <div className="muted">{s.track}</div>
                  </td>
                  <td>
                    <div>{s.roomLabel}</div>
                    <div className="muted">
                      {formatDateTime(s.startsAt)} — {formatDateTime(s.endsAt)}
                    </div>
                  </td>
                  <td>
                    <div>
                      Est. {s.projectedAttendees} / {s.capacityHint} seats
                    </div>
                    {s.overflowRisk ? (
                      <span className="badge badge-warning">Overflow Risk</span>
                    ) : (
                      <span className="badge badge-success">Room Fits</span>
                    )}
                  </td>
                  <td>
                    {s.hasCollision ? (
                      <div>
                        <span className="badge badge-danger">Conflict</span>
                        <div className="muted" style={{ marginTop: 4 }}>
                          {s.collisionDetails.join("; ")}
                        </div>
                      </div>
                    ) : (
                      <span className="badge badge-success">Clear</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
