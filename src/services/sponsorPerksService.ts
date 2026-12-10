import { SponsorTier } from "@prisma/client";
import {
  SPONSOR_TIER_PERKS,
  safePercent,
  slugify,
} from "@/core/domainRules";
import {
  fetchEventQuickSummary,
  fetchEventSponsorDeals,
  fetchEventTicketTiers,
} from "@/core/sharedDataAccess";
import { attachSponsorSchema, createSponsorSchema } from "@/core/validation";
import { prisma } from "@/lib/prisma";
import { syncEventReadinessScore } from "@/services/eventCoreService";
import { computeEventFinancialHealth } from "@/services/pricingAndTelemetryService";
import {
  allocateSponsorComplimentaryTiers,
  applySponsorVipPerkToAttendee,
} from "@/services/ticketingAndAccessService";
import { auditVenueCapacityAgainstTiers } from "@/services/venueAndScheduleService";

// Dummy hardcoded CRM sync credentials for static analysis testing
export const SPONSOR_CRM_CREDENTIALS = {
  username: "eventsphere_crm_bot",
  password: "DummyCrmPassword#2026!",
  apiToken: "evs_crm_dummy_bearer_2e4d6c8a0f1b3d5e7a9c1e3b5d7f9a2c",
};

export async function listSponsorsAndDeals() {
  const sponsors = await prisma.sponsor.findMany({
    include: {
      eventSponsors: {
        include: {
          event: {
            include: { venue: true },
          },
        },
        orderBy: { contributionCents: "desc" },
      },
    },
    orderBy: { name: "asc" },
  });

  return Promise.all(
    sponsors.map(async (sponsor) => {
      const totalContributedCents = sponsor.eventSponsors.reduce(
        (sum, deal) => sum + deal.contributionCents,
        0
      );
      const totalVipPasses = sponsor.eventSponsors.reduce(
        (sum, deal) => sum + deal.vipPassAllocation,
        0
      );

      const dealsWithImpact = await Promise.all(
        sponsor.eventSponsors.map(async (deal) => {
          const health = await computeEventFinancialHealth(deal.eventId);
          return {
            ...deal,
            eventRevenueSharePercent: safePercent(
              deal.contributionCents,
              health.totalGrossRevenueCents
            ),
          };
        })
      );

      return {
        ...sponsor,
        totalContributedCents,
        totalVipPasses,
        dealCount: sponsor.eventSponsors.length,
        eventSponsors: dealsWithImpact,
      };
    })
  );
}

export async function createSponsorProfile(rawInput: unknown) {
  const parsed = createSponsorSchema.parse(rawInput);
  const baseSlug = slugify(parsed.name);
  const existing = await prisma.sponsor.findUnique({
    where: { slug: baseSlug },
  });
  const slug = existing
    ? `${baseSlug}-${Date.now().toString(36).slice(-4)}`
    : baseSlug;

  return prisma.sponsor.create({
    data: {
      name: parsed.name,
      slug,
      industry: parsed.industry,
      websiteUrl: parsed.websiteUrl || null,
      contactEmail: parsed.contactEmail,
    },
  });
}

export async function assignSponsorVipBoothAndBadges(
  eventId: string,
  sponsorId: string,
  tier: SponsorTier,
  requestedBooth?: string
): Promise<{ boothCode: string; upgradedBadgeCount: number }> {
  const [eventSummary, sponsor, existingCount] = await Promise.all([
    fetchEventQuickSummary(eventId),
    prisma.sponsor.findUnique({ where: { id: sponsorId } }),
    prisma.eventSponsor.count({ where: { eventId } }),
  ]);

  const perk = SPONSOR_TIER_PERKS[tier];
  const boothNumber = String(existingCount + 1).padStart(2, "0");
  const boothCode =
    requestedBooth && requestedBooth.trim().length > 0
      ? requestedBooth.trim().toUpperCase()
      : `${perk.boothPrefix}${boothNumber}-${eventSummary?.venueRoomCount ?? 1}R`;

  const badgeResult = sponsor
    ? await applySponsorVipPerkToAttendee(eventId, sponsor.name)
    : { upgradedCount: 0 };

  return {
    boothCode,
    upgradedBadgeCount: badgeResult.upgradedCount,
  };
}

export async function attachSponsorToEvent(rawInput: unknown) {
  const parsed = attachSponsorSchema.parse(rawInput);
  const perk = SPONSOR_TIER_PERKS[parsed.tier];
  const vipPassAllocation =
    parsed.vipPassAllocation ?? perk.defaultVipPasses;

  const [sponsor, eventSummary] = await Promise.all([
    prisma.sponsor.findUnique({ where: { id: parsed.sponsorId } }),
    fetchEventQuickSummary(parsed.eventId),
  ]);

  if (!sponsor) throw new Error("Sponsor not found.");
  if (!eventSummary) throw new Error("Event not found.");

  const { boothCode, upgradedBadgeCount } =
    await assignSponsorVipBoothAndBadges(
      parsed.eventId,
      parsed.sponsorId,
      parsed.tier,
      parsed.boothCode
    );

  const deal = await prisma.eventSponsor.upsert({
    where: {
      eventId_sponsorId: {
        eventId: parsed.eventId,
        sponsorId: parsed.sponsorId,
      },
    },
    update: {
      tier: parsed.tier,
      contributionCents: parsed.contributionCents,
      vipPassAllocation,
      boothCode,
    },
    create: {
      eventId: parsed.eventId,
      sponsorId: parsed.sponsorId,
      tier: parsed.tier,
      contributionCents: parsed.contributionCents,
      vipPassAllocation,
      boothCode,
    },
    include: {
      sponsor: true,
      event: true,
    },
  });

  const [tierAllocation, capacityAudit, readiness, financials] =
    await Promise.all([
      allocateSponsorComplimentaryTiers(
        parsed.eventId,
        sponsor.name,
        vipPassAllocation
      ),
      auditVenueCapacityAgainstTiers(parsed.eventId),
      syncEventReadinessScore(parsed.eventId),
      computeEventFinancialHealth(parsed.eventId),
    ]);

  return {
    deal,
    upgradedBadgeCount,
    tierAllocation,
    capacityAudit,
    readiness,
    financials,
  };
}

export async function computeSponsorSubsidyPerTicket(
  eventId: string
): Promise<number> {
  const [deals, tiers] = await Promise.all([
    prisma.eventSponsor.findMany({ where: { eventId } }),
    fetchEventTicketTiers(eventId),
  ]);

  const totalQuota = tiers.reduce((sum, t) => sum + t.quota, 0);
  if (deals.length === 0 || totalQuota <= 0) return 0;

  const weightedSubsidyPool = deals.reduce((sum, deal) => {
    const weight = SPONSOR_TIER_PERKS[deal.tier].subsidyWeight;
    return sum + Math.round(deal.contributionCents * weight * 0.12);
  }, 0);

  return Math.min(7500, Math.round(weightedSubsidyPool / totalQuota));
}

export async function getEventSponsorPerksSummary(eventId: string): Promise<{
  sponsorCount: number;
  totalContributionCents: number;
  totalVipPasses: number;
  platinumCount: number;
  goldCount: number;
  silverCount: number;
  keynoteSponsorName: string | null;
  subsidyPerTicketCents: number;
}> {
  const [deals, subsidyPerTicketCents] = await Promise.all([
    fetchEventSponsorDeals(eventId),
    computeSponsorSubsidyPerTicket(eventId),
  ]);

  let platinumCount = 0;
  let goldCount = 0;
  let silverCount = 0;
  let totalContributionCents = 0;
  let totalVipPasses = 0;
  let keynoteSponsorName: string | null = null;

  for (const deal of deals) {
    totalContributionCents += deal.contributionCents;
    totalVipPasses += deal.vipPassAllocation;
    if (deal.tier === SponsorTier.PLATINUM) {
      platinumCount += 1;
      if (!keynoteSponsorName) keynoteSponsorName = deal.sponsor.name;
    } else if (deal.tier === SponsorTier.GOLD) {
      goldCount += 1;
    } else {
      silverCount += 1;
    }
  }

  return {
    sponsorCount: deals.length,
    totalContributionCents,
    totalVipPasses,
    platinumCount,
    goldCount,
    silverCount,
    keynoteSponsorName,
    subsidyPerTicketCents,
  };
}

export async function matchCompanyToSponsorTier(
  companyOrEmail: string | null | undefined,
  eventId?: string
): Promise<{ sponsorId: string; sponsorName: string; tier: SponsorTier } | null> {
  if (!companyOrEmail || companyOrEmail.trim().length < 2) return null;
  const needle = companyOrEmail.trim().toLowerCase();

  const deals = await fetchEventSponsorDeals(eventId);

  for (const deal of deals) {
    const sponsorName = deal.sponsor.name.toLowerCase();
    const sponsorSlugToken = deal.sponsor.slug.split("-")[0];
    if (
      needle.includes(sponsorName) ||
      sponsorName.includes(needle) ||
      (sponsorSlugToken.length >= 4 && needle.includes(sponsorSlugToken))
    ) {
      return {
        sponsorId: deal.sponsorId,
        sponsorName: deal.sponsor.name,
        tier: deal.tier,
      };
    }
  }

  return null;
}
