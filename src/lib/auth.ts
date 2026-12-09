import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { config } from "@/lib/config";
import { safeEqual } from "@/lib/payments";

// Prototype access control: each shop gets a secret dashboard link, and the
// admin page needs ADMIN_KEY. Replace with real logins before launch.

export async function merchantFor(slug: string, key: string | undefined | null) {
  if (!key) return null;
  const db = await getDb();
  const [m] = await db.select().from(schema.merchants).where(eq(schema.merchants.slug, slug));
  return m && safeEqual(key, m.dashboardKey) ? m : null;
}

export function isAdmin(key: string | undefined | null): boolean {
  const expected = config.adminKey;
  return !!key && !!expected && safeEqual(key, expected);
}
