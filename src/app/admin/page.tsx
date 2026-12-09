import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { adminDelivery } from "@/app/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { Card, OrderBadge, StopBadge, timeAgo } from "@/components/ui";
import { getDb, schema } from "@/db";
import { isAdmin } from "@/lib/auth";
import { config } from "@/lib/config";
import { formatPeso } from "@/lib/money";
import { expireUnpaidOrders } from "@/lib/orders";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Pabili" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const { key } = await searchParams;
  if (!isAdmin(key)) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">Admin key needed</h1>
        <p className="mt-2 text-slate-600">Open this page as /admin?key=&lt;ADMIN_KEY&gt;.</p>
      </main>
    );
  }
  await expireUnpaidOrders();
  const db = await getDb();
  const [merchants, orders] = await Promise.all([
    db.select().from(schema.merchants).orderBy(schema.merchants.id),
    db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(50),
  ]);
  const ids = orders.map((o) => o.id);
  const stops = ids.length ? await db.select().from(schema.orderStops).where(inArray(schema.orderStops.orderId, ids)) : [];
  const customers = ids.length
    ? await db.select().from(schema.customers).where(inArray(schema.customers.id, [...new Set(orders.map((o) => o.customerId))]))
    : [];
  const mName = (id: number) => merchants.find((m) => m.id === id)?.name ?? "?";
  const delivered = orders.filter((o) => o.status === "delivered");
  const gmv = delivered.reduce((s, o) => s + o.subtotalCentavos - o.refundCentavos, 0);
  const fees = delivered.reduce((s, o) => s + o.serviceFeeCentavos + o.deliveryFeeCentavos, 0);
  const hidden = (name: string, value: string | number) => <input type="hidden" name={name} value={value} />;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AutoRefresh seconds={8} />
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl font-bold">Pabili admin</h1>
        <p className="text-sm text-slate-600">
          Payments: <strong>{config.paymentProvider}</strong> · Riders: <strong>{config.deliveryProvider}</strong> · AI:{" "}
          <strong>{process.env.ANTHROPIC_API_KEY ? "Claude" : "rules (offline)"}</strong>
        </p>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Card><div className="text-sm text-slate-500">Orders (last 50)</div><div className="text-2xl font-bold">{orders.length}</div></Card>
        <Card><div className="text-sm text-slate-500">Delivered, shop sales</div><div className="text-2xl font-bold">{formatPeso(gmv)}</div></Card>
        <Card><div className="text-sm text-slate-500">Delivered, fees collected</div><div className="text-2xl font-bold">{formatPeso(fees)}</div></Card>
      </div>

      <h2 className="mt-8 mb-3 text-lg font-semibold">Shop dashboards</h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {merchants.map((m) => (
          <Link key={m.id} href={`/shop/${m.slug}?key=${m.dashboardKey}`} className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-2.5 hover:border-brand">
            <span>{m.name}</span>
            <span className={`text-xs ${m.isOpen ? "text-emerald-700" : "text-slate-400"}`}>{m.isOpen ? "Open" : "Closed"}</span>
          </Link>
        ))}
      </div>

      <h2 className="mt-8 mb-3 text-lg font-semibold">Orders</h2>
      {orders.length === 0 && <p className="text-sm text-slate-500">No orders yet. Place one from <Link href="/chat" className="text-brand underline">the chat</Link>.</p>}
      <div className="space-y-3">
        {orders.map((o) => {
          const c = customers.find((x) => x.id === o.customerId);
          return (
            <Card key={o.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <Link href={`/track/${o.code}`} className="font-mono font-semibold hover:text-brand">{o.code}</Link>
                  <OrderBadge status={o.status} />
                </div>
                <div className="text-sm text-slate-600">{timeAgo(o.createdAt)} · {formatPeso(o.totalCentavos)}</div>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                {c?.channel === "messenger" ? "Messenger" : "Web chat"}{c?.name ? ` · ${c.name}` : ""} · {o.address}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {stops.filter((s) => s.orderId === o.id).map((s) => (
                  <span key={s.id} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1 text-sm">
                    {mName(s.merchantId)} <StopBadge status={s.status} />
                  </span>
                ))}
              </div>
              {o.refundCentavos > 0 && <p className="mt-2 text-sm text-red-700">Refund due: {formatPeso(o.refundCentavos)}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {(o.status === "paid" || o.status === "preparing") && (
                  <form action={adminDelivery}>
                    {hidden("key", key!)} {hidden("orderId", o.id)} {hidden("action", "book")}
                    <button className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:border-brand">Retry rider booking</button>
                  </form>
                )}
                {o.status === "rider_booked" && (
                  <form action={adminDelivery}>
                    {hidden("key", key!)} {hidden("orderId", o.id)} {hidden("action", "picked_up")}
                    <button className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-violet-700">Rider picked up</button>
                  </form>
                )}
                {(o.status === "rider_booked" || o.status === "picked_up") && (
                  <form action={adminDelivery}>
                    {hidden("key", key!)} {hidden("orderId", o.id)} {hidden("action", "delivered")}
                    <button className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700">Delivered</button>
                  </form>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </main>
  );
}
