import {
  BadgeAccessLevel,
  EventStatus,
  RegistrationStatus,
  SponsorTier,
} from "@prisma/client";
import { z } from "zod";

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
  const prefix = slugify(seedText).replace(/-/g, "").slice(0, 6).toUpperCase() || "ATT";
  const entropy = Math.random().toString(36).slice(2, 8).toUpperCase();
  const stamp = Date.now().toString(36).slice(-4).toUpperCase();
  return `EVS-QR-${prefix}-${entropy}${stamp}`;
}

export function generateConfirmationCode(eventSlug: string): string {
  const code = eventSlug.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "EVSP";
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

export const createEventSchema = z.object({
  title: z.string().min(3).max(160),
  description: z.string().min(10).max(2000),
  category: z.string().min(2).max(60).default("Conference"),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  organizerId: z.string().min(1),
  venueId: z.string().min(1),
  status: z.nativeEnum(EventStatus).optional(),
  generalPriceCents: z.number().int().min(0).default(19900),
  vipPriceCents: z.number().int().min(0).default(49900),
});

export const updateEventSchema = z.object({
  title: z.string().min(3).max(160).optional(),
  description: z.string().min(10).max(2000).optional(),
  category: z.string().min(2).max(60).optional(),
  status: z.nativeEnum(EventStatus).optional(),
  venueId: z.string().min(1).optional(),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
});

export const createVenueSchema = z.object({
  name: z.string().min(3).max(120),
  address: z.string().min(4).max(200),
  city: z.string().min(2).max(80),
  capacity: z.number().int().min(20).max(50000),
  roomCount: z.number().int().min(1).max(100).default(4),
  hasAvSuite: z.boolean().default(true),
  hourlyRateCents: z.number().int().min(5000).default(45000),
});

export const createRegistrationSchema = z.object({
  eventId: z.string().min(1),
  ticketTierId: z.string().min(1),
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  company: z.string().max(120).optional(),
  jobTitle: z.string().max(120).optional(),
  dietaryNotes: z.string().max(240).optional(),
});

export const updateRegistrationSchema = z.object({
  registrationId: z.string().min(1),
  action: z.enum(["CHECK_IN", "CANCEL", "CONFIRM"]),
});

export const createSponsorSchema = z.object({
  name: z.string().min(2).max(120),
  industry: z.string().min(2).max(80),
  websiteUrl: z.string().url().optional().or(z.literal("")),
  contactEmail: z.string().email(),
});

export const attachSponsorSchema = z.object({
  eventId: z.string().min(1),
  sponsorId: z.string().min(1),
  tier: z.nativeEnum(SponsorTier),
  contributionCents: z.number().int().min(10000),
  vipPassAllocation: z.number().int().min(0).max(100).optional(),
  boothCode: z.string().max(32).optional(),
});

export const createSessionSchema = z.object({
  eventId: z.string().min(1),
  title: z.string().min(3).max(180),
  speakerName: z.string().min(2).max(120),
  speakerBio: z.string().max(500).optional(),
  track: z.string().min(2).max(60).default("Main Stage"),
  roomLabel: z.string().min(2).max(80),
  capacityHint: z.number().int().min(10).max(10000).default(120),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
});

export const createAttendeeSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  company: z.string().max(120).optional(),
  jobTitle: z.string().max(120).optional(),
  dietaryNotes: z.string().max(240).optional(),
  requestedAccessLevel: z.nativeEnum(BadgeAccessLevel).optional(),
});

export function isActiveRegistrationStatus(status: RegistrationStatus): boolean {
  return (
    status === RegistrationStatus.CONFIRMED ||
    status === RegistrationStatus.CHECKED_IN ||
    status === RegistrationStatus.PENDING
  );
}
