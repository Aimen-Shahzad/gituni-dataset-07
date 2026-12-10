import { BadgeAccessLevel, EventStatus, SponsorTier } from "@prisma/client";
import { z } from "zod";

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
