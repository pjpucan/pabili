import { and, desc, eq, gt, inArray, ne } from "drizzle-orm";
import { shopStopAction, shopToggleItem, shopToggleOpen } from "@/app/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { Card, OrderBadge, StopBadge, timeAgo } from "@/components/ui";
import { getDb, schema } from "@/db";
import { merchantFor } from "@/lib/auth";
import { formatPeso } from "@/lib/money";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shop dashboard · Pabili" };

export default async function ShopPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ key?: string }> }) {
  const { slug } = await params;
  const { key } = await searchParams;
  const merchant = await merchantFor(slug, key);
  if (!merchant) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">This dashboard link isn&apos;t valid.</h1>
        <p className="mt-2 text-slate-600">Ask the Pabili team for your shop&apos;s link.</p>
      </main>
    );
  }

  const db = await getDb();
  const since = new Date(Date.now() - 2 * 24 * 3600 * 1000);
  const rows = await db
    .select({ stop: schema.orderStops, order: schema.orders })
    .from(schema.orderStops)
    .innerJoin(schema.orders, eq(schema.orderStops.orderId, schema.orders.id))
    .where(and(eq(schema.orderStops.merchantId, merchant.id), ne(schema.orders.status, "awaiting_payment"), gt(schema.orders.createdAt, since)))
    .orderBy(desc(schema.orders.id));
  const stopIds = rows.map((r) => r.stop.id);
  const lines = stopIds.length ? await db.select().from(schema.orderLines).where(inArray(schema.orderLines.stopId, stopIds)) : [];
  const items = await db.select().from(schema.items).where(eq(schema.items.merchantId, merchant.id)).orderBy(schema.items.id);

  const active = (r: (typeof rows)[number]) => r.order.status === "paid" || r.order.status === "preparing";
  const groups = [
    { title: "New orders", rows: rows.filter((r) => active(r) && r.stop.status === "pending") },
    { title: "Preparing", rows: rows.filter((r) => active(r) && r.stop.status === "accepted") },
    { title: "Done", rows: rows.filter((r) => !(active(r) && (r.stop.status === "pending" || r.stop.status === "accepted"))) },
  ];
  const hidden = (name: string, value: string | number) => <input type="hidden" name={name} value={value} />;

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <AutoRefresh seconds={8} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{merchant.name}</h1>
          <p className="text-sm text-slate-600">{merchant.address}</p>
        </div>
        <form action={shopToggleOpen}>
          {hidden("slug", slug)}
          {hidden("key", key!)}
          <button
            className={`rounded-full px-4 py-2 text-sm font-semibold ${merchant.isOpen ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200" : "bg-slate-200 text-slate-700 hover:bg-slate-300"}`}
          >
            {merchant.isOpen ? "Open · tap to close" : "Closed · tap to open"}
          </button>
        </form>
      </div>

      {groups.map((g) => (
        <section key={g.title} className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">
            {g.title} <span className="text-slate-400">({g.rows.length})</span>
          </h2>
          {g.rows.length === 0 && <p className="text-sm text-slate-500">Nothing here.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {g.rows.map(({ stop, order }) => (
              <Card key={stop.id}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold">{order.code}</span>
                  {g.title === "Done" ? <OrderBadge status={order.status} /> : <StopBadge status={stop.status} />}
                </div>
                <p className="mb-2 text-xs text-slate-500">Paid {order.paidAt ? timeAgo(order.paidAt) : ""} · deliver to {order.area}</p>
                <ul className="space-y-1 text-sm">
                  {lines.filter((l) => l.stopId === stop.id).map((l) => (
                    <li key={l.id} className="flex justify-between gap-2">
                      <span><strong>{l.qty} ×</strong> {l.name}</span>
                      <span className="text-slate-600">{formatPeso(l.lineTotalCentavos)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 border-t border-slate-100 pt-2 text-sm font-semibold">You get {formatPeso(stop.subtotalCentavos)}</p>
                {active({ stop, order }) && (stop.status === "pending" || stop.status === "accepted") && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {stop.status === "pending" && (
                      <form action={shopStopAction}>
                        {hidden("slug", slug)} {hidden("key", key!)} {hidden("stopId", stop.id)} {hidden("action", "accept")}
                        <button className="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-dark">Accept</button>
                      </form>
                    )}
                    <form action={shopStopAction}>
                      {hidden("slug", slug)} {hidden("key", key!)} {hidden("stopId", stop.id)} {hidden("action", "ready")}
                      <button className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700">Ready for pickup</button>
                    </form>
                    <form action={shopStopAction}>
                      {hidden("slug", slug)} {hidden("key", key!)} {hidden("stopId", stop.id)} {hidden("action", "reject")}
                      <button className="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50">Can&apos;t fulfil</button>
                    </form>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </section>
      ))}

      <section className="mt-10">
        <h2 className="mb-3 text-lg font-semibold">Menu and stock</h2>
        <Card className="divide-y divide-slate-100 p-0">
          {items.map((i) => (
            <form key={i.id} action={shopToggleItem} className="flex items-center justify-between gap-3 px-4 py-2.5">
              {hidden("slug", slug)} {hidden("key", key!)} {hidden("itemId", i.id)}
              <span className={i.inStock ? "" : "text-slate-400"}>
                {i.name} <span className="text-slate-500">· {formatPeso(i.priceCentavos)}</span>
              </span>
              <button
                className={`rounded-full px-3 py-1 text-xs font-semibold ${i.inStock ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200" : "bg-slate-200 text-slate-600 hover:bg-slate-300"}`}
              >
                {i.inStock ? "In stock" : "Sold out"}
              </button>
            </form>
          ))}
        </Card>
      </section>
    </main>
  );
}
