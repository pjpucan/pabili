import Link from "next/link";
import { config } from "@/lib/config";

export default function Home() {
  const demoAdmin = process.env.NODE_ENV !== "production" && config.adminKey === "demo-admin";
  return (
    <main className="mx-auto max-w-2xl px-5 py-12">
      <div className="mb-3 inline-block rounded-full bg-brand-soft px-3 py-1 text-sm font-medium text-brand-dark">Prototype · Taguig pilot</div>
      <h1 className="text-4xl font-bold tracking-tight">Text to order. From any shop nearby.</h1>
      <p className="mt-4 text-lg text-slate-600">
        Message one number with what you need, in English or Taglish. Food from the carinderia, rice and eggs from the grocery, a bulb from
        the hardware: one order, one payment, one rider.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/chat" className="rounded-full bg-brand px-5 py-2.5 font-medium text-white hover:bg-brand-dark">
          Try the chat
        </Link>
        <Link
          href={demoAdmin ? "/admin?key=demo-admin" : "/admin"}
          className="rounded-full border border-slate-300 px-5 py-2.5 font-medium hover:border-brand hover:text-brand"
        >
          Admin and shop dashboards
        </Link>
      </div>

      <h2 className="mt-12 mb-3 text-lg font-semibold">How an order flows</h2>
      <ol className="list-decimal space-y-2 pl-5 text-slate-700">
        <li>Customer texts: &ldquo;2 adobo, isang kilo bigas at dozen eggs&rdquo;. The AI reads it and matches each item to a shop&apos;s menu.</li>
        <li>They reply <em>checkout</em>, send an address with the barangay, and see the total: items, delivery by distance, service fee.</li>
        <li>They reply <em>OO</em> and get a GCash/Maya/card payment link.</li>
        <li>Each shop sees its part on its dashboard, accepts it and marks it ready.</li>
        <li>When every shop is ready a rider is booked, and the customer gets updates in the same chat.</li>
      </ol>
      <p className="mt-8 text-sm text-slate-500">
        Shops, prices and places in this demo are made up. Payments and riders are simulated unless PayMongo and Lalamove keys are set.
      </p>
    </main>
  );
}
