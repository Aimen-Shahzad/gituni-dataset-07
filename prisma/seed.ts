import {
  BadgeAccessLevel,
  EventStatus,
  PrismaClient,
  RegistrationStatus,
  SponsorTier,
} from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding EventSphere database...");

  // Clear existing data in dependency-safe order
  await prisma.registration.deleteMany();
  await prisma.attendeeBadge.deleteMany();
  await prisma.attendee.deleteMany();
  await prisma.sessionSlot.deleteMany();
  await prisma.eventSponsor.deleteMany();
  await prisma.sponsor.deleteMany();
  await prisma.ticketTier.deleteMany();
  await prisma.event.deleteMany();
  await prisma.venue.deleteMany();
  await prisma.organizer.deleteMany();

  // 1. Organizers
  const orgSummit = await prisma.organizer.create({
    data: {
      name: "Elena Rostova",
      email: "elena@northstar-events.example",
      organization: "NorthStar Live Events",
      phone: "+1-415-555-0192",
    },
  });

  const orgTech = await prisma.organizer.create({
    data: {
      name: "Marcus Vance",
      email: "marcus@catalyst-forums.example",
      organization: "Catalyst Tech Forums",
      phone: "+1-206-555-0148",
    },
  });

  // 2. Venues
  const grandHall = await prisma.venue.create({
    data: {
      name: "Pacific Grand Convention Center",
      slug: "pacific-grand-convention-center",
      address: "850 Harbor Blvd",
      city: "San Francisco",
      capacity: 600,
      roomCount: 6,
      hasAvSuite: true,
      hourlyRateCents: 120000,
    },
  });

  const skylineAtrium = await prisma.venue.create({
    data: {
      name: "Skyline Glass Atrium",
      slug: "skyline-glass-atrium",
      address: "420 Pine Tower Plaza",
      city: "Seattle",
      capacity: 280,
      roomCount: 4,
      hasAvSuite: true,
      hourlyRateCents: 78000,
    },
  });

  const foundryLoft = await prisma.venue.create({
    data: {
      name: "The Foundry Innovation Loft",
      slug: "foundry-innovation-loft",
      address: "112 Industrial Way",
      city: "Austin",
      capacity: 150,
      roomCount: 3,
      hasAvSuite: false,
      hourlyRateCents: 42000,
    },
  });

  // 3. Events
  const cloudSummit = await prisma.event.create({
    data: {
      title: "CloudScale Global Summit 2026",
      slug: "cloudscale-global-summit-2026",
      description:
        "Three-day distributed systems, platform engineering, and infrastructure architecture conference featuring keynotes, hands-on labs, and sponsor expo halls.",
      category: "Technology",
      status: EventStatus.PUBLISHED,
      startsAt: new Date("2026-09-14T09:00:00Z"),
      endsAt: new Date("2026-09-16T18:00:00Z"),
      organizerId: orgSummit.id,
      venueId: grandHall.id,
    },
  });

  const aiForum = await prisma.event.create({
    data: {
      title: "Applied AI Engineering Forum",
      slug: "applied-ai-engineering-forum",
      description:
        "Deep-dive engineering symposium covering production inference pipelines, evaluation harnesses, and enterprise governance.",
      category: "AI & Data",
      status: EventStatus.PUBLISHED,
      startsAt: new Date("2026-10-08T08:30:00Z"),
      endsAt: new Date("2026-10-09T17:30:00Z"),
      organizerId: orgTech.id,
      venueId: skylineAtrium.id,
    },
  });

  const designWorkshop = await prisma.event.create({
    data: {
      title: "Systems Design & Craft Studio",
      slug: "systems-design-craft-studio",
      description:
        "Intimate workshop for principal engineers and design technologists exploring resilient interaction architectures.",
      category: "Workshop",
      status: EventStatus.SOLD_OUT,
      startsAt: new Date("2026-11-03T10:00:00Z"),
      endsAt: new Date("2026-11-03T18:00:00Z"),
      organizerId: orgTech.id,
      venueId: foundryLoft.id,
    },
  });

  const winterGala = await prisma.event.create({
    data: {
      title: "Founders & Partners Winter Showcase",
      slug: "founders-partners-winter-showcase",
      description:
        "Curated partner showcase and executive evening connecting emerging founders with enterprise sponsors.",
      category: "Executive",
      status: EventStatus.DRAFT,
      startsAt: new Date("2026-12-04T16:00:00Z"),
      endsAt: new Date("2026-12-04T22:00:00Z"),
      organizerId: orgSummit.id,
      venueId: skylineAtrium.id,
    },
  });

  // 4. Ticket Tiers
  const csGeneral = await prisma.ticketTier.create({
    data: {
      eventId: cloudSummit.id,
      name: "General Admission",
      priceCents: 29900,
      quota: 350,
      soldCount: 2,
      includesVipLounge: false,
      earlyBirdUntil: new Date("2026-08-01T23:59:59Z"),
    },
  });

  const csVip = await prisma.ticketTier.create({
    data: {
      eventId: cloudSummit.id,
      name: "Executive VIP Pass",
      priceCents: 69900,
      quota: 100,
      soldCount: 2,
      includesVipLounge: true,
    },
  });

  const aiStandard = await prisma.ticketTier.create({
    data: {
      eventId: aiForum.id,
      name: "Engineer Pass",
      priceCents: 24900,
      quota: 180,
      soldCount: 2,
      includesVipLounge: false,
    },
  });

  const aiVip = await prisma.ticketTier.create({
    data: {
      eventId: aiForum.id,
      name: "Research & VIP Pass",
      priceCents: 54900,
      quota: 50,
      soldCount: 1,
      includesVipLounge: true,
    },
  });

  const dwSeat = await prisma.ticketTier.create({
    data: {
      eventId: designWorkshop.id,
      name: "Workshop Bench Seat",
      priceCents: 18900,
      quota: 2,
      soldCount: 2,
      includesVipLounge: false,
    },
  });

  await prisma.ticketTier.create({
    data: {
      eventId: winterGala.id,
      name: "Executive Invitation",
      priceCents: 45000,
      quota: 120,
      soldCount: 0,
      includesVipLounge: true,
    },
  });

  // 5. Sponsors & EventSponsor (M:N)
  const stratosCloud = await prisma.sponsor.create({
    data: {
      name: "Stratos Cloud Systems",
      slug: "stratos-cloud-systems",
      industry: "Cloud Infrastructure",
      websiteUrl: "https://stratos-cloud.example",
      contactEmail: "partnerships@stratos-cloud.example",
    },
  });

  const vectorDb = await prisma.sponsor.create({
    data: {
      name: "VectorForge Labs",
      slug: "vectorforge-labs",
      industry: "AI & Databases",
      websiteUrl: "https://vectorforge.example",
      contactEmail: "events@vectorforge.example",
    },
  });

  const prismSec = await prisma.sponsor.create({
    data: {
      name: "PrismShield Security",
      slug: "prismshield-security",
      industry: "Cybersecurity",
      websiteUrl: "https://prismshield.example",
      contactEmail: "sponsor@prismshield.example",
    },
  });

  const edgeMesh = await prisma.sponsor.create({
    data: {
      name: "EdgeMesh Telemetry",
      slug: "edgemesh-telemetry",
      industry: "Observability",
      websiteUrl: "https://edgemesh.example",
      contactEmail: "marketing@edgemesh.example",
    },
  });

  await prisma.eventSponsor.createMany({
    data: [
      {
        eventId: cloudSummit.id,
        sponsorId: stratosCloud.id,
        tier: SponsorTier.PLATINUM,
        contributionCents: 3500000,
        vipPassAllocation: 12,
        boothCode: "EXPO-A01",
      },
      {
        eventId: cloudSummit.id,
        sponsorId: prismSec.id,
        tier: SponsorTier.GOLD,
        contributionCents: 1800000,
        vipPassAllocation: 6,
        boothCode: "EXPO-B04",
      },
      {
        eventId: cloudSummit.id,
        sponsorId: edgeMesh.id,
        tier: SponsorTier.SILVER,
        contributionCents: 850000,
        vipPassAllocation: 3,
        boothCode: "EXPO-C10",
      },
      {
        eventId: aiForum.id,
        sponsorId: vectorDb.id,
        tier: SponsorTier.PLATINUM,
        contributionCents: 2800000,
        vipPassAllocation: 10,
        boothCode: "ATRIUM-01",
      },
      {
        eventId: aiForum.id,
        sponsorId: stratosCloud.id,
        tier: SponsorTier.GOLD,
        contributionCents: 1500000,
        vipPassAllocation: 5,
        boothCode: "ATRIUM-03",
      },
      {
        eventId: winterGala.id,
        sponsorId: prismSec.id,
        tier: SponsorTier.GOLD,
        contributionCents: 1200000,
        vipPassAllocation: 4,
        boothCode: "LOUNGE-02",
      },
    ],
  });

  // 6. Attendees & 1:1 AttendeeBadges
  const attendeeRecords = await Promise.all([
    prisma.attendee.create({
      data: {
        fullName: "Priya Nair",
        email: "priya.nair@acme-infra.example",
        company: "Acme Infrastructure",
        jobTitle: "Staff Platform Engineer",
        dietaryNotes: "Vegetarian",
        badge: {
          create: {
            qrToken: "EVS-QR-PRIYA-9012",
            accessLevel: BadgeAccessLevel.VIP,
            isActive: true,
          },
        },
      },
    }),
    prisma.attendee.create({
      data: {
        fullName: "Daniel Cho",
        email: "daniel.cho@stratos-cloud.example",
        company: "Stratos Cloud Systems",
        jobTitle: "VP of Solutions Architecture",
        badge: {
          create: {
            qrToken: "EVS-QR-DANIEL-4418",
            accessLevel: BadgeAccessLevel.SPONSOR_VIP,
            isActive: true,
          },
        },
      },
    }),
    prisma.attendee.create({
      data: {
        fullName: "Hannah Lindqvist",
        email: "hannah@nordic-ml.example",
        company: "Nordic ML",
        jobTitle: "Principal AI Architect",
        dietaryNotes: "Gluten-free",
        badge: {
          create: {
            qrToken: "EVS-QR-HANNAH-7721",
            accessLevel: BadgeAccessLevel.SPEAKER,
            isActive: true,
          },
        },
      },
    }),
    prisma.attendee.create({
      data: {
        fullName: "Mateo Alvarez",
        email: "mateo@finscale.example",
        company: "FinScale Labs",
        jobTitle: "Senior Backend Engineer",
        badge: {
          create: {
            qrToken: "EVS-QR-MATEO-3305",
            accessLevel: BadgeAccessLevel.GENERAL,
            isActive: true,
          },
        },
      },
    }),
    prisma.attendee.create({
      data: {
        fullName: "Chloe Beaumont",
        email: "chloe@designgrid.example",
        company: "DesignGrid Studio",
        jobTitle: "Design Systems Lead",
        badge: {
          create: {
            qrToken: "EVS-QR-CHLOE-6180",
            accessLevel: BadgeAccessLevel.ALL_ACCESS,
            isActive: true,
          },
        },
      },
    }),
    prisma.attendee.create({
      data: {
        fullName: "Kieran O'Malley",
        email: "kieran@vectorforge.example",
        company: "VectorForge Labs",
        jobTitle: "Developer Advocate",
        badge: {
          create: {
            qrToken: "EVS-QR-KIERAN-5591",
            accessLevel: BadgeAccessLevel.SPONSOR_VIP,
            isActive: true,
          },
        },
      },
    }),
  ]);

  const [priya, daniel, hannah, mateo, chloe, kieran] = attendeeRecords;

  // 7. Registrations
  await prisma.registration.createMany({
    data: [
      {
        eventId: cloudSummit.id,
        ticketTierId: csVip.id,
        attendeeId: priya.id,
        status: RegistrationStatus.CHECKED_IN,
        paidCents: 64900,
        confirmationCode: "CS26-VIP-001",
        checkedInAt: new Date("2026-09-14T08:40:00Z"),
      },
      {
        eventId: cloudSummit.id,
        ticketTierId: csVip.id,
        attendeeId: daniel.id,
        status: RegistrationStatus.CONFIRMED,
        paidCents: 59900,
        confirmationCode: "CS26-SPV-002",
      },
      {
        eventId: cloudSummit.id,
        ticketTierId: csGeneral.id,
        attendeeId: mateo.id,
        status: RegistrationStatus.CONFIRMED,
        paidCents: 27400,
        confirmationCode: "CS26-GEN-003",
      },
      {
        eventId: cloudSummit.id,
        ticketTierId: csGeneral.id,
        attendeeId: chloe.id,
        status: RegistrationStatus.CONFIRMED,
        paidCents: 27400,
        confirmationCode: "CS26-GEN-004",
      },
      {
        eventId: aiForum.id,
        ticketTierId: aiVip.id,
        attendeeId: hannah.id,
        status: RegistrationStatus.CONFIRMED,
        paidCents: 49900,
        confirmationCode: "AI26-VIP-101",
      },
      {
        eventId: aiForum.id,
        ticketTierId: aiStandard.id,
        attendeeId: kieran.id,
        status: RegistrationStatus.CONFIRMED,
        paidCents: 21900,
        confirmationCode: "AI26-ENG-102",
      },
      {
        eventId: aiForum.id,
        ticketTierId: aiStandard.id,
        attendeeId: priya.id,
        status: RegistrationStatus.PENDING,
        paidCents: 21900,
        confirmationCode: "AI26-ENG-103",
      },
      {
        eventId: designWorkshop.id,
        ticketTierId: dwSeat.id,
        attendeeId: chloe.id,
        status: RegistrationStatus.CHECKED_IN,
        paidCents: 18900,
        confirmationCode: "DW26-STD-201",
        checkedInAt: new Date("2026-11-03T09:45:00Z"),
      },
      {
        eventId: designWorkshop.id,
        ticketTierId: dwSeat.id,
        attendeeId: mateo.id,
        status: RegistrationStatus.CONFIRMED,
        paidCents: 18900,
        confirmationCode: "DW26-STD-202",
      },
    ],
  });

  // 8. Session Slots
  await prisma.sessionSlot.createMany({
    data: [
      {
        eventId: cloudSummit.id,
        title: "Opening Keynote: Multi-Region Resilience at Planetary Scale",
        speakerName: "Daniel Cho",
        speakerBio: "VP of Solutions Architecture at Stratos Cloud Systems.",
        track: "Keynote",
        roomLabel: "Hall A - Main Stage",
        capacityHint: 500,
        startsAt: new Date("2026-09-14T09:30:00Z"),
        endsAt: new Date("2026-09-14T10:30:00Z"),
      },
      {
        eventId: cloudSummit.id,
        title: "Zero-Downtime Database Migrations for High-Throughput Systems",
        speakerName: "Priya Nair",
        speakerBio: "Staff Platform Engineer at Acme Infrastructure.",
        track: "Architecture",
        roomLabel: "Room B - Pacific",
        capacityHint: 180,
        startsAt: new Date("2026-09-14T11:00:00Z"),
        endsAt: new Date("2026-09-14T12:00:00Z"),
      },
      {
        eventId: cloudSummit.id,
        title: "Securing Service Meshes with Short-Lived Identity Tokens",
        speakerName: "Dr. Samir Patel",
        speakerBio: "Chief Security Researcher at PrismShield Security.",
        track: "Security",
        roomLabel: "Room C - Harbor",
        capacityHint: 140,
        startsAt: new Date("2026-09-14T11:00:00Z"),
        endsAt: new Date("2026-09-14T12:00:00Z"),
      },
      {
        eventId: cloudSummit.id,
        title: "Observability Cost Control Without Losing Tail-Latency Signals",
        speakerName: "Nora Takahashi",
        speakerBio: "Principal Telemetry Engineer at EdgeMesh.",
        track: "Observability",
        roomLabel: "Room B - Pacific",
        capacityHint: 160,
        startsAt: new Date("2026-09-14T13:30:00Z"),
        endsAt: new Date("2026-09-14T14:30:00Z"),
      },
      {
        eventId: aiForum.id,
        title: "Production Retrieval Systems Beyond Naive Chunking",
        speakerName: "Hannah Lindqvist",
        speakerBio: "Principal AI Architect at Nordic ML.",
        track: "ML Systems",
        roomLabel: "Atrium Stage 1",
        capacityHint: 220,
        startsAt: new Date("2026-10-08T09:00:00Z"),
        endsAt: new Date("2026-10-08T10:15:00Z"),
      },
      {
        eventId: aiForum.id,
        title: "Vector Indexing Trade-Offs at 100M Embeddings",
        speakerName: "Kieran O'Malley",
        speakerBio: "Developer Advocate at VectorForge Labs.",
        track: "Storage",
        roomLabel: "Glass Studio 2",
        capacityHint: 100,
        startsAt: new Date("2026-10-08T10:45:00Z"),
        endsAt: new Date("2026-10-08T11:45:00Z"),
      },
      {
        eventId: designWorkshop.id,
        title: "Hands-On Lab: Composable Interface Architecture",
        speakerName: "Chloe Beaumont",
        speakerBio: "Design Systems Lead at DesignGrid Studio.",
        track: "Studio Lab",
        roomLabel: "Foundry Floor 1",
        capacityHint: 80,
        startsAt: new Date("2026-11-03T10:30:00Z"),
        endsAt: new Date("2026-11-03T12:30:00Z"),
      },
      {
        eventId: designWorkshop.id,
        title: "Live Critique: Scaling Component Tokens Across Teams",
        speakerName: "Chloe Beaumont",
        speakerBio: "Design Systems Lead at DesignGrid Studio.",
        track: "Studio Lab",
        roomLabel: "Foundry Floor 1",
        capacityHint: 80,
        startsAt: new Date("2026-11-03T14:00:00Z"),
        endsAt: new Date("2026-11-03T16:00:00Z"),
      },
    ],
  });

  console.log("EventSphere seed complete!");
}

main()
  .catch((error) => {
    console.error("Failed to seed EventSphere:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
