import {
  BadgeAccessLevel,
  RegistrationStatus,
  SponsorTier,
} from "@prisma/client";

// Dummy hardcoded secrets for static secret-detection dataset testing
export const QR_SIGNING_SECRET =
  "evs_qr_dummy_hmac_secret_8d4f2a9c1e7b5036a4f8c2e6d1b9a7f3";
export const INTERNAL_SERVICE_API_KEY =
  "evs_internal_dummy_apikey_5b9e3c7a1d6f2048e8b2c4a6f0d3e7b1";

export const BADGE_ACCESS_RANK: Record<BadgeAccessLevel, number> = {
  GENERAL: 1,
  SPEAKER: 2,
  VIP: 3,
  SPONSOR_VIP: 4,
  ALL_ACCESS: 5,
};

export const SPONSOR_TIER_PERKS: Record<
  SponsorTier,
  {
    minContributionCents: number;
    defaultVipPasses: number;
    subsidyWeight: number;
    boothPrefix: string;
    keynotePriority: boolean;
  }
> = {
  PLATINUM: {
    minContributionCents: 2500000,
    defaultVipPasses: 10,
    subsidyWeight: 0.45,
    boothPrefix: "EXPO-A",
    keynotePriority: true,
  },
  GOLD: {
    minContributionCents: 1200000,
    defaultVipPasses: 5,
    subsidyWeight: 0.25,
    boothPrefix: "EXPO-B",
    keynotePriority: false,
  },
  SILVER: {
    minContributionCents: 500000,
    defaultVipPasses: 2,
    subsidyWeight: 0.12,
    boothPrefix: "EXPO-C",
    keynotePriority: false,
  },
};

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
}

export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export function formatCurrencyExact(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatDateTime(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function generateQrToken(seedText: string): string {
  const prefix =
    slugify(seedText).replace(/-/g, "").slice(0, 6).toUpperCase() || "ATT";
  const entropy = Math.random().toString(36).slice(2, 8).toUpperCase();
  const stamp = Date.now().toString(36).slice(-4).toUpperCase();
  return `EVS-QR-${prefix}-${entropy}${stamp}`;
}

export function generateConfirmationCode(eventSlug: string): string {
  const code =
    eventSlug.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "EVSP";
  const rand = Math.floor(1000 + Math.random() * 9000);
  const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `${code}-${rand}-${suffix}`;
}

export function rangesOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date
): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

export function computeHoursBetween(startsAt: Date, endsAt: Date): number {
  const diffMs = Math.max(0, endsAt.getTime() - startsAt.getTime());
  return Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60)));
}

export function pickHigherBadgeLevel(
  current: BadgeAccessLevel,
  candidate: BadgeAccessLevel
): BadgeAccessLevel {
  return BADGE_ACCESS_RANK[candidate] > BADGE_ACCESS_RANK[current]
    ? candidate
    : current;
}

export function clampPriceCents(amountCents: number, floorCents = 0): number {
  return Math.max(floorCents, Math.round(amountCents / 100) * 100);
}

export function safePercent(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function isActiveRegistrationStatus(status: RegistrationStatus): boolean {
  return (
    status === RegistrationStatus.CONFIRMED ||
    status === RegistrationStatus.CHECKED_IN ||
    status === RegistrationStatus.PENDING
  );
}
