import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import type { AnyDb } from "./index";
import * as schema from "./schema";
import { SEED_MERCHANTS } from "./seed-data";

/** Adds the demo shops when the database has none. Safe to call on every start. */
export async function seedIfEmpty(db: AnyDb): Promise<boolean> {
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(schema.merchants);
  if (count > 0) return false;
  for (const m of SEED_MERCHANTS) {
    const [row] = await db
      .insert(schema.merchants)
      .values({
        slug: m.slug,
        name: m.name,
        kind: m.kind,
        aliases: m.aliases.join(", "),
        address: m.address,
        lat: m.lat,
        lng: m.lng,
        phone: m.phone,
        dashboardKey: randomBytes(12).toString("base64url"),
      })
      .returning({ id: schema.merchants.id });
    await db.insert(schema.items).values(
      m.items.map((it) => ({
        merchantId: row.id,
        name: it.name,
        aliases: it.aliases.join(", "),
        unit: it.unit,
        priceCentavos: Math.round(it.price * 100),
      })),
    );
  }
  return true;
}
