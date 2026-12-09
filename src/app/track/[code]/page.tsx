import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/auto-refresh";
import { Card, OrderBadge, StopBadge } from "@/components/ui";
import type { OrderStatus } from "@/db/schema";
import { formatPeso } from "@/lib/money";
import { getOrderByCode, orderLines, stopsWithMerchants } from "@/lib/orders";

export const dynamic = "force-dynamic";
export const metadata = { title: "Track your order · Pabili" };

const STEPS: { status: OrderStatus; label: string }[] = [
  { status: "paid", label: "Paid" },
  { status: "preparing", label: "Shops preparing" },
  { status: "rider_booked", label: "Rider booked" },
  { status: "picked_up", label: "On the way" },
  { status: "delivered", label: "Delivered" },
];
const ORDER = ["awaiting_payment", "paid", "preparing", "rider_booked", "picked_up", "delivered"];

export default async function TrackPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ paid?: string }> }) {
  const { code } = await params;
  const { paid } = await searchParams;
  const order = await getOrderByCode(code);
  if (!order) notFound();
  const [stops, lines] = await Promise.all([stopsWithMerchants(order.id), orderLines(order.id)]);
  const at = ORDER.indexOf(order.status);

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      {order.status !== "delivered" && order.status !== "cancelled" && <AutoRefresh seconds={10} />}
      {paid && order.status !== "awaiting_payment" && (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Payment received. Salamat! Updates will also come to your chat.</p>
      )}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Order {order.code}</h1>
        <OrderBadge status={order.status} />
      </div>
      <p className="mt-1 text-sm text-slate-600">Deliver to {order.address}</p>

      {order.status !== "cancelled" && (
        <ol className="mt-6 space-y-3">
          {STEPS.map((s) => {
            const done = at >= ORDER.indexOf(s.status);
            return (
              <li key={s.status} className="flex items-center gap-3">
                <span className={`grid size-6 place-items-center rounded-full text-xs font-bold ${done ? "bg-brand text-white" : "bg-slate-200 text-slate-500"}`}>
                  {done ? "✓" : ""}
                </span>
                <span className={done ? "font-medium" : "text-slate-500"}>{s.label}</span>
              </li>
            );
          })}
        </ol>
      )}

      {order.status === "awaiting_payment" && order.paymentUrl && (
        <a href={order.paymentUrl} className="mt-6 block rounded-lg bg-brand px-4 py-3 text-center font-semibold text-white hover:bg-brand-dark">
          Pay {formatPeso(order.totalCentavos)}
        </a>
      )}

      <div className="mt-6 space-y-3">
        {stops.map((s) => (
          <Card key={s.id}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="font-semibold">{s.merchant.name}</h2>
              <StopBadge status={s.status} />
            </div>
            <ul className="space-y-1 text-sm">
              {lines.filter((l) => l.stopId === s.id).map((l) => (
                <li key={l.id} className={`flex justify-between gap-3 ${s.status === "rejected" ? "text-slate-400 line-through" : ""}`}>
                  <span>{l.qty} × {l.name}</span>
                  <span>{formatPeso(l.lineTotalCentavos)}</span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>

      <Card className="mt-3 text-sm">
        <div className="flex justify-between"><span>Items</span><span>{formatPeso(order.subtotalCentavos)}</span></div>
        <div className="flex justify-between"><span>Delivery ({order.distanceKm} km)</span><span>{formatPeso(order.deliveryFeeCentavos)}</span></div>
        <div className="flex justify-between"><span>Service fee</span><span>{formatPeso(order.serviceFeeCentavos)}</span></div>
        <div className="mt-1 flex justify-between font-semibold"><span>Total paid</span><span>{formatPeso(order.totalCentavos)}</span></div>
        {order.refundCentavos > 0 && (
          <div className="mt-1 flex justify-between text-red-700"><span>To be refunded</span><span>{formatPeso(order.refundCentavos)}</span></div>
        )}
      </Card>
      <p className="mt-6 text-center text-sm"><Link href="/chat" className="text-brand hover:underline">Back to chat</Link></p>
    </main>
  );
}
