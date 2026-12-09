import {
  TicketsWorkspace,
  type SerializedAttendeeBadgeItem,
  type SerializedRegistrationItem,
  type SerializedTierOption,
} from "@/components/TicketsWorkspace";
import { listAttendeesWithBadges } from "@/modules/attendeeRegistry";
import { listEventsWithFullContext } from "@/modules/eventHub";
import { listRegistrationsEnriched } from "@/modules/ticketBroker";

export const dynamic = "force-dynamic";

export default async function TicketsPage() {
  let tierOptions: SerializedTierOption[] = [];
  let registrations: SerializedRegistrationItem[] = [];
  let attendees: SerializedAttendeeBadgeItem[] = [];
  let dbError: string | null = null;

  try {
    const [events, rawRegs, rawAttendees] = await Promise.all([
      listEventsWithFullContext(),
      listRegistrationsEnriched(),
      listAttendeesWithBadges(),
    ]);

    tierOptions = events.flatMap((evt) =>
      evt.tierQuotes.map((quote) => {
        const tierModel = evt.ticketTiers.find(
          (t) => t.id === quote.ticketTierId
        );
        return {
          ticketTierId: quote.ticketTierId,
          eventId: evt.id,
          eventTitle: evt.title,
          tierName: quote.tierName,
          basePriceCents: quote.basePriceCents,
          effectivePriceCents: quote.effectivePriceCents,
          sponsorSubsidyCents: quote.sponsorSubsidyCents,
          surgeMultiplier: quote.surgeMultiplier,
          remainingSeats: quote.remainingSeats,
          includesVipLounge: tierModel?.includesVipLounge ?? false,
        };
      })
    );

    registrations = rawRegs.map((r) => ({
      id: r.id,
      confirmationCode: r.confirmationCode,
      status: r.status,
      paidCents: r.paidCents,
      currentDynamicPriceCents: r.currentDynamicPriceCents,
      checkedInAt: r.checkedInAt ? r.checkedInAt.toISOString() : null,
      eventTitle: r.event.title,
      tierName: r.ticketTier.name,
      attendeeName: r.attendee.fullName,
      attendeeEmail: r.attendee.email,
      attendeeCompany: r.attendee.company,
      badgeQrToken: r.attendee.badge?.qrToken ?? null,
      badgeAccessLevel: r.attendee.badge?.accessLevel ?? null,
    }));

    attendees = rawAttendees.map((a) => ({
      id: a.id,
      fullName: a.fullName,
      email: a.email,
      company: a.company,
      jobTitle: a.jobTitle,
      qrToken: a.badge?.qrToken ?? null,
      accessLevel: a.badge?.accessLevel ?? null,
      sponsorAffiliationTier: a.sponsorAffiliationTier,
      activeRegistrationCount: a.activeRegistrationCount,
      scheduledSessionCount: a.scheduledSessionCount,
    }));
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
          <h1 className="page-title">Ticketing, Registrations & QR Badges</h1>
          <p className="page-subtitle">
            Dynamic tier quotes, attendee check-in operations, and automatic 1:1
            badge upgrades.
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
        <TicketsWorkspace
          tierOptions={tierOptions}
          registrations={registrations}
          attendees={attendees}
        />
      )}
    </div>
  );
}
