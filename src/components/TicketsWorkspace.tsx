"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrencyExact, formatDateTime } from "@/lib/sharedHelpers";

export interface SerializedTierOption {
  ticketTierId: string;
  eventId: string;
  eventTitle: string;
  tierName: string;
  basePriceCents: number;
  effectivePriceCents: number;
  sponsorSubsidyCents: number;
  surgeMultiplier: number;
  remainingSeats: number;
  includesVipLounge: boolean;
}

export interface SerializedRegistrationItem {
  id: string;
  confirmationCode: string;
  status: string;
  paidCents: number;
  currentDynamicPriceCents: number;
  checkedInAt: string | null;
  eventTitle: string;
  tierName: string;
  attendeeName: string;
  attendeeEmail: string;
  attendeeCompany: string | null;
  badgeQrToken: string | null;
  badgeAccessLevel: string | null;
}

export interface SerializedAttendeeBadgeItem {
  id: string;
  fullName: string;
  email: string;
  company: string | null;
  jobTitle: string | null;
  qrToken: string | null;
  accessLevel: string | null;
  sponsorAffiliationTier: string | null;
  activeRegistrationCount: number;
  scheduledSessionCount: number;
}

interface TicketsWorkspaceProps {
  tierOptions: SerializedTierOption[];
  registrations: SerializedRegistrationItem[];
  attendees: SerializedAttendeeBadgeItem[];
}

export function TicketsWorkspace({
  tierOptions,
  registrations,
  attendees,
}: TicketsWorkspaceProps) {
  const router = useRouter();
  const [selectedTierKey, setSelectedTierKey] = useState(
    tierOptions[0]
      ? `${tierOptions[0].eventId}::${tierOptions[0].ticketTierId}`
      : ""
  );
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [dietaryNotes, setDietaryNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    const [eventId, ticketTierId] = selectedTierKey.split("::");
    if (!eventId || !ticketTierId) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/registrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          ticketTierId,
          fullName,
          email,
          company: company || undefined,
          jobTitle: jobTitle || undefined,
          dietaryNotes: dietaryNotes || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Registration failed.");
      }

      const perkText = data.sponsorDiscountApplied
        ? " Sponsor partner 50% discount & SPONSOR_VIP badge applied."
        : "";
      setFeedback({
        type: "success",
        text: `Registered ${data.registration.attendee.fullName} (${data.registration.status}, code ${data.registration.confirmationCode}).${perkText}`,
      });
      setFullName("");
      setEmail("");
      setCompany("");
      setJobTitle("");
      setDietaryNotes("");
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Registration failed.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegistrationAction(
    registrationId: string,
    action: "CHECK_IN" | "CANCEL" | "CONFIRM"
  ) {
    setFeedback(null);
    try {
      const res = await fetch("/api/registrations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationId, action }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Action failed.");
      }
      setFeedback({
        type: "success",
        text: `Registration ${action.replace("_", " ").toLowerCase()} succeeded.`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Action failed.",
      });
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

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Register Attendee & Issue QR Badge</h2>
              <p className="card-desc">
                Applies dynamic pricing (demand surge + sponsor subsidy),
                provisions 1:1 QR badge, and evaluates VIP/Sponsor perks.
              </p>
            </div>
          </div>
          <form onSubmit={handleRegister} className="form-grid">
            <div className="field full">
              <label htmlFor="reg-tier">Event & Ticket Tier</label>
              <select
                id="reg-tier"
                value={selectedTierKey}
                onChange={(e) => setSelectedTierKey(e.target.value)}
              >
                {tierOptions.map((t) => (
                  <option
                    key={t.ticketTierId}
                    value={`${t.eventId}::${t.ticketTierId}`}
                  >
                    {t.eventTitle} — {t.tierName} (
                    {formatCurrencyExact(t.effectivePriceCents)} ·{" "}
                    {t.remainingSeats} left)
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="reg-name">Full Name</label>
              <input
                id="reg-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Jordan Kim"
              />
            </div>
            <div className="field">
              <label htmlFor="reg-email">Email</label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jordan@stratos-cloud.example"
              />
            </div>
            <div className="field">
              <label htmlFor="reg-company">Company (sponsor auto-match)</label>
              <input
                id="reg-company"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="e.g. Stratos Cloud Systems"
              />
            </div>
            <div className="field">
              <label htmlFor="reg-title">Job Title</label>
              <input
                id="reg-title"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="e.g. Principal Engineer"
              />
            </div>
            <div className="field full">
              <label htmlFor="reg-diet">Dietary / Accessibility Notes</label>
              <input
                id="reg-diet"
                value={dietaryNotes}
                onChange={(e) => setDietaryNotes(e.target.value)}
                placeholder="Optional notes"
              />
            </div>
            <div className="field full">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting
                  ? "Processing Registration..."
                  : "Confirm Registration & Issue Badge"}
              </button>
            </div>
          </form>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Live Dynamic Ticket Pricing</h2>
              <p className="card-desc">
                Effective tier quotes combining base price, demand surge, and
                per-ticket sponsor subsidy.
              </p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Event & Tier</th>
                  <th>Base</th>
                  <th>Subsidy / Surge</th>
                  <th>Dynamic Quote</th>
                </tr>
              </thead>
              <tbody>
                {tierOptions.map((t) => (
                  <tr key={t.ticketTierId}>
                    <td>
                      <strong>{t.tierName}</strong>
                      <div className="muted">
                        {t.eventTitle} · {t.remainingSeats} left
                      </div>
                    </td>
                    <td>{formatCurrencyExact(t.basePriceCents)}</td>
                    <td>
                      <div className="muted">
                        -{formatCurrencyExact(t.sponsorSubsidyCents)} ·{" "}
                        {t.surgeMultiplier}x
                      </div>
                    </td>
                    <td>
                      <strong>
                        {formatCurrencyExact(t.effectivePriceCents)}
                      </strong>
                      {t.includesVipLounge && (
                        <div style={{ marginTop: 4 }}>
                          <span className="badge badge-primary">VIP Lounge</span>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Registrations & Gate Check-In</h2>
            <p className="card-desc">
              Scan attendee QR tokens, track check-in timestamps, or cancel to
              rebalance tier inventory.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Attendee</th>
                <th>Event & Tier</th>
                <th>Code & Paid</th>
                <th>Badge Access</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {registrations.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.attendeeName}</strong>
                    <div className="muted">
                      {r.attendeeEmail}
                      {r.attendeeCompany ? ` · ${r.attendeeCompany}` : ""}
                    </div>
                  </td>
                  <td>
                    <div>{r.eventTitle}</div>
                    <div className="muted">{r.tierName}</div>
                  </td>
                  <td>
                    <code>{r.confirmationCode}</code>
                    <div className="muted">
                      Paid {formatCurrencyExact(r.paidCents)}
                    </div>
                  </td>
                  <td>
                    <span className="badge badge-primary">
                      {r.badgeAccessLevel ?? "GENERAL"}
                    </span>
                    {r.badgeQrToken && (
                      <div className="muted" style={{ marginTop: 4 }}>
                        <code>{r.badgeQrToken}</code>
                      </div>
                    )}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        r.status === "CHECKED_IN"
                          ? "badge-success"
                          : r.status === "CANCELLED"
                            ? "badge-danger"
                            : r.status === "WAITLISTED"
                              ? "badge-warning"
                              : "badge-neutral"
                      }`}
                    >
                      {r.status}
                    </span>
                    {r.checkedInAt && (
                      <div className="muted" style={{ marginTop: 4 }}>
                        {formatDateTime(r.checkedInAt)}
                      </div>
                    )}
                  </td>
                  <td>
                    <div className="actions-row">
                      {r.status !== "CHECKED_IN" && r.status !== "CANCELLED" && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() =>
                            handleRegistrationAction(r.id, "CHECK_IN")
                          }
                        >
                          Check In
                        </button>
                      )}
                      {r.status !== "CANCELLED" && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() =>
                            handleRegistrationAction(r.id, "CANCEL")
                          }
                        >
                          Cancel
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

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Attendee 1:1 Badge Registry</h2>
            <p className="card-desc">
              Every attendee holds a unique 1:1 QR badge automatically upgraded
              for VIP tiers, speaker roles, and sponsor partnerships.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Attendee</th>
                <th>Organization</th>
                <th>1:1 QR Token</th>
                <th>Access Level</th>
                <th>Activity</th>
              </tr>
            </thead>
            <tbody>
              {attendees.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.fullName}</strong>
                    <div className="muted">{a.email}</div>
                  </td>
                  <td>
                    <div>{a.company ?? "Independent"}</div>
                    <div className="muted">{a.jobTitle ?? "Attendee"}</div>
                  </td>
                  <td>
                    <code>{a.qrToken ?? "Pending"}</code>
                  </td>
                  <td>
                    <span className="badge badge-primary">
                      {a.accessLevel ?? "GENERAL"}
                    </span>
                    {a.sponsorAffiliationTier && (
                      <span
                        className="badge badge-warning"
                        style={{ marginLeft: 6 }}
                      >
                        {a.sponsorAffiliationTier} Partner
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="muted">
                      {a.activeRegistrationCount} event(s) ·{" "}
                      {a.scheduledSessionCount} agenda sessions
                    </div>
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
