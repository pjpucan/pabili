import type { OrderStatus, StopStatus } from "@/db/schema";

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  awaiting_payment: "Waiting for payment",
  paid: "Paid",
  preparing: "Preparing",
  rider_booked: "Rider on the way to shops",
  picked_up: "On the way to customer",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

const ORDER_TONE: Record<OrderStatus, string> = {
  awaiting_payment: "bg-amber-100 text-amber-800",
  paid: "bg-sky-100 text-sky-800",
  preparing: "bg-sky-100 text-sky-800",
  rider_booked: "bg-violet-100 text-violet-800",
  picked_up: "bg-violet-100 text-violet-800",
  delivered: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-slate-200 text-slate-700",
};

export function OrderBadge({ status }: { status: OrderStatus }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${ORDER_TONE[status]}`}>{ORDER_STATUS_LABEL[status]}</span>;
}

const STOP_TONE: Record<StopStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  accepted: "bg-sky-100 text-sky-800",
  ready: "bg-emerald-100 text-emerald-800",
  rejected: "bg-red-100 text-red-800",
};
const STOP_LABEL: Record<StopStatus, string> = { pending: "New", accepted: "Preparing", ready: "Ready", rejected: "Can't fulfil" };

export function StopBadge({ status }: { status: StopStatus }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STOP_TONE[status]}`}>{STOP_LABEL[status]}</span>;
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-slate-200 bg-white p-4 ${className}`}>{children}</section>;
}

export function timeAgo(d: Date): string {
  const s = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}
