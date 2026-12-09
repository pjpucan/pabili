import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { payMock } from "@/app/actions";
import { Card } from "@/components/ui";
import { formatPeso } from "@/lib/money";
import { getOrderByCode, orderLines } from "@/lib/orders";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pay for your order · Pabili" };

// Demo stand-in for the PayMongo checkout page.
export default async function PayPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ ref?: string }> }) {
  const { code } = await params;
  const { ref } = await searchParams;
  const order = await getOrderByCode(code);
  if (!order) notFound();
  if (order.paymentProvider !== "mock" && order.paymentUrl) redirect(order.paymentUrl);
  if (order.status !== "awaiting_payment" || !ref || ref !== order.paymentRef) redirect(`/track/${order.code}`);
  const lines = await orderLines(order.id);

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <p className="mb-2 text-sm font-medium text-amber-700">Demo payment, no money moves</p>
      <h1 className="text-2xl font-bold">Pay {formatPeso(order.totalCentavos)}</h1>
      <p className="text-slate-600">Order {order.code}</p>
      <Card className="mt-5">
        <ul className="space-y-1 text-sm">
          {lines.map((l) => (
            <li key={l.id} className="flex justify-between gap-3">
              <span>{l.qty} × {l.name}</span>
              <span>{formatPeso(l.lineTotalCentavos)}</span>
            </li>
          ))}
          <li className="flex justify-between border-t border-slate-100 pt-2 text-slate-600"><span>Delivery</span><span>{formatPeso(order.deliveryFeeCentavos)}</span></li>
          <li className="flex justify-between text-slate-600"><span>Service fee</span><span>{formatPeso(order.serviceFeeCentavos)}</span></li>
          <li className="flex justify-between font-semibold"><span>Total</span><span>{formatPeso(order.totalCentavos)}</span></li>
        </ul>
      </Card>
      <form action={payMock} className="mt-5 grid gap-2">
        <input type="hidden" name="code" value={order.code} />
        <input type="hidden" name="ref" value={ref} />
        <button className="rounded-lg bg-[#007dfe] px-4 py-3 font-semibold text-white hover:opacity-90">Pay with GCash (demo)</button>
        <button className="rounded-lg bg-emerald-600 px-4 py-3 font-semibold text-white hover:opacity-90">Pay with Maya (demo)</button>
      </form>
      <p className="mt-4 text-center text-sm"><Link href="/chat" className="text-brand hover:underline">Back to chat</Link></p>
    </main>
  );
}
