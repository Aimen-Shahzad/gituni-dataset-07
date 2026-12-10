# EventSphere — Event Management Platform

**EventSphere** is a full-stack Next.js (App Router), React, TypeScript, PostgreSQL, and Prisma ORM application for managing conferences, venues, dynamic ticket tiers, attendee QR badges, corporate sponsorships, and session schedules.

> **Dataset Architecture Classification:** **High-Coupling Architecture** *(Candidate Weak Architecture)*

---

## Domain Overview

EventSphere supports end-to-end event operations:
- **Organizers & Venues**: Manage event organizers, physical venues (capacity, room count, AV suites, hourly rates), and calendar overlap checks.
- **Events & Dynamic Ticketing**: Launch events with tiered ticket quotas, real-time demand surge pricing, early-bird discounts, and sponsor-subsidized ticket pricing.
- **Attendees & 1:1 QR Badges**: Register attendees with automatic 1:1 QR badge provisioning (`AttendeeBadge`) and monotonic access-level upgrades (`GENERAL` -> `SPEAKER` -> `VIP` -> `SPONSOR_VIP` -> `ALL_ACCESS`), plus gate check-in and cancellation inventory rebalancing.
- **Sponsors (M:N)**: Attach corporate sponsors (`PLATINUM`, `GOLD`, `SILVER`) to events via `EventSponsor`, auto-assigning booth codes, VIP pass pools, ticket price subsidies, and partner badge upgrades.
- **Session Schedule Planner**: Schedule sessions with room and speaker collision detection, venue room limit auditing, projected room demand, and Platinum keynote branding.

---

## Architecture Style & Known Structural Traits

EventSphere intentionally implements a **High-Coupling Architecture** structured as a tightly coupled controller-service-core hybrid mesh:
- **Redistributed Service Mesh (`src/services/`)**: Five cross-coupled services exhibit **high efferent and afferent coupling** (fan-out of 7–8 per service), directly importing sibling services alongside `prisma` and `src/core/*`:
  - `src/services/eventCoreService.ts` (event lifecycle, cascades, readiness scoring)
  - `src/services/pricingAndTelemetryService.ts` (dynamic tier pricing, demand surge, venue overhead, financial health, scorecards, dashboard telemetry)
  - `src/services/ticketingAndAccessService.ts` (registrations, cancellations, inventory state, attendee/badge provisioning, check-in, personal agendas)
  - `src/services/venueAndScheduleService.ts` (venue utilization, availability fit, capacity audits, room allocation, session collision detection & creation)
  - `src/services/sponsorPerksService.ts` (sponsor directory, M:N event deals, booth/badge perks, per-ticket subsidies, company matching)
- **Tightly Coupled Controllers (`src/controllers/`)**: Three orchestration controllers (`eventOperationsController.ts`, `ticketingAndAccessController.ts`, `partnersAndVenuesController.ts`) bridge Next.js API routes to multiple services and `sharedDataAccess.ts`.
- **Shared Core & Persistence Hub (`src/core/`)**: `validation.ts`, `domainRules.ts`, and `sharedDataAccess.ts` (high-fan-in shared Prisma query gateway used across controllers and services alongside direct `prisma` queries).
- **Mutual/Cyclic Dependencies**: Services directly call sibling functions to cross-check capacity, VIP sponsor perks, dynamic ticket pricing, badge upgrades, and schedule collisions (invoked inside functions rather than top-level constants so compilation and runtime execute reliably).

---

## Folder Structure

```text
gituni-dataset-07/
├── docker-compose.yml              # Standalone PostgreSQL 16 (port 5407, eventsphere_db)
├── .env.example                    # Template DATABASE_URL
├── prisma/
│   ├── schema.prisma               # PostgreSQL schema (10 models, 4 enums)
│   ├── seed.ts                     # Realistic domain seed data
│   └── migrations/
│       └── 0001_init/migration.sql # Initial PostgreSQL DDL migration
└── src/
    ├── lib/
    │   └── prisma.ts               # PrismaClient singleton
    ├── core/
    │   ├── validation.ts           # Zod request validation schemas
    │   ├── domainRules.ts          # Badge ranks, sponsor perk rules, formatting & date math
    │   └── sharedDataAccess.ts     # Shared high-fan-in Prisma query & mutation hub
    ├── services/
    │   ├── eventCoreService.ts
    │   ├── pricingAndTelemetryService.ts
    │   ├── ticketingAndAccessService.ts
    │   ├── venueAndScheduleService.ts
    │   └── sponsorPerksService.ts
    ├── controllers/
    │   ├── eventOperationsController.ts
    │   ├── ticketingAndAccessController.ts
    │   └── partnersAndVenuesController.ts
    ├── components/
    │   ├── NavBar.tsx
    │   ├── EventsWorkspace.tsx
    │   ├── TicketsWorkspace.tsx
    │   └── SponsorsWorkspace.tsx
    └── app/
        ├── layout.tsx
        ├── globals.css
        ├── page.tsx                # Executive Dashboard (/)
        ├── events/page.tsx         # Events & Session Schedule (/events)
        ├── tickets/page.tsx        # Tickets, Registrations & Badges (/tickets)
        ├── sponsors/page.tsx       # Sponsors & Venues (/sponsors)
        └── api/
            ├── events/route.ts
            ├── events/[id]/route.ts
            ├── venues/route.ts
            ├── registrations/route.ts
            ├── sponsors/route.ts
            ├── sessions/route.ts
            └── attendees/route.ts
```

---

## Database Schema (PostgreSQL + Prisma)

| Entity | Key Constraints & Relationships |
| --- | --- |
| `Organizer` | `@unique email`, **1:N** `Event` |
| `Venue` | `@unique slug`, `capacity`, `city`, `roomCount`, **1:N** `Event` |
| `Event` | `@unique slug`, `status` (`EventStatus`), **N:1** `Organizer`, **N:1** `Venue`, **1:N** `TicketTier`, **1:N** `Registration`, **1:N** `SessionSlot`, **M:N** `Sponsor` via `EventSponsor` |
| `TicketTier` | **N:1** `Event`, `@@unique([eventId, name])`, `priceCents`, `quota`, `soldCount`, **1:N** `Registration` |
| `Attendee` | `@unique email`, **1:1** `AttendeeBadge`, **1:N** `Registration` |
| `AttendeeBadge` | **1:1** `Attendee` via `@unique attendeeId`, `@unique qrToken`, `accessLevel` (`BadgeAccessLevel`) |
| `Registration` | **N:1** `Event`, **N:1** `TicketTier`, **N:1** `Attendee`, `@@unique([eventId, attendeeId])`, `@unique confirmationCode`, `status` (`RegistrationStatus`), `checkedInAt` |
| `Sponsor` | `@unique slug`, `industry`, **M:N** `Event` via `EventSponsor` |
| `EventSponsor` | **M:N** join table (`@@unique([eventId, sponsorId])`), `tier` (`PLATINUM` / `GOLD` / `SILVER`), `contributionCents`, `vipPassAllocation`, `boothCode` |
| `SessionSlot` | **N:1** `Event`, `speakerName`, `roomLabel`, `startsAt`, `endsAt` |

---

## Local Setup (Docker + PostgreSQL + Prisma)

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Create `.env` from template:**
   ```bash
   cp .env.example .env
   ```
3. **Start standalone PostgreSQL 16 (port `5407`):**
   ```bash
   docker compose up -d
   ```
4. **Generate Prisma Client, apply migrations, and seed data:**
   ```bash
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```
5. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## API Endpoints

- `GET /api/events`, `POST /api/events` — List events with full cross-module telemetry; create event with venue checks & default tiers.
- `GET /api/events/[id]`, `PATCH /api/events/[id]`, `DELETE /api/events/[id]` — Inspect detail, cascade status/venue updates, or delete event.
- `GET /api/venues`, `POST /api/venues` — List venues with utilization & overhead; add a venue.
- `GET /api/registrations`, `POST /api/registrations`, `PATCH /api/registrations` — List enriched registrations; register attendee with dynamic pricing & badge upgrade; check-in/cancel/confirm registrations.
- `GET /api/sponsors`, `POST /api/sponsors` — List sponsors & event deals; create sponsor profile or attach sponsor to an event (`EventSponsor`).
- `GET /api/sessions`, `POST /api/sessions` — List sessions with room/speaker collision analysis; schedule new session with cross-module checks.
- `GET /api/attendees`, `POST /api/attendees` — List attendees with 1:1 badges (or `?attendeeId=...` for personal agenda); upsert attendee & badge.
