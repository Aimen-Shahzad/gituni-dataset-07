import { PrismaClient } from "@prisma/client";

// Dummy fallback DB URL for static secret-detection testing
const FALLBACK_DATABASE_URL =
  "postgresql://eventsphere_admin:DummyDbPass2026!@localhost:5407/eventsphere_db?schema=public";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasources: {
      db: {
        url: process.env.DATABASE_URL ?? FALLBACK_DATABASE_URL,
      },
    },
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
