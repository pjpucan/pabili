import "server-only";
import { asc } from "drizzle-orm";
import type { Catalog } from "@/agent/types";
import { getDb, schema } from "@/db";

const split = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** The full catalog for the agent. Small enough to load per message for a pilot area. */
export async function loadCatalog(): Promise<Catalog> {
  const db = await getDb();
  const [ms, is] = await Promise.all([
    db.select().from(schema.merchants).orderBy(asc(schema.merchants.id)),
    db.select().from(schema.items).orderBy(asc(schema.items.id)),
  ]);
  return {
    merchants: ms.map((m) => ({
      id: m.id,
      slug: m.slug,
      name: m.name,
      kind: m.kind,
      aliases: split(m.aliases),
      address: m.address,
      lat: m.lat,
      lng: m.lng,
      isOpen: m.isOpen,
    })),
    items: is.map((i) => ({
      id: i.id,
      merchantId: i.merchantId,
      name: i.name,
      aliases: split(i.aliases),
      unit: i.unit,
      priceCentavos: i.priceCentavos,
      inStock: i.inStock,
    })),
  };
}
