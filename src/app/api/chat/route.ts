import { randomBytes } from "node:crypto";
import { and, asc, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { getOrCreateCustomer, processInbound } from "@/lib/conversation";

// Web chat channel: works like a Messenger conversation in the browser, for
// demos and for customers who don't use Messenger.

const COOKIE = "pabili_cid";

async function customerId(create: boolean): Promise<string | null> {
  const jar = await cookies();
  let id = jar.get(COOKIE)?.value ?? null;
  if (!id && create) {
    id = randomBytes(16).toString("base64url");
    jar.set(COOKIE, id, { httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365, path: "/" });
  }
  return id;
}

const Body = z.object({ text: z.string().trim().min(1).max(2000), name: z.string().trim().max(60).optional() });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Message is empty or too long." }, { status: 400 });
  const id = (await customerId(true))!;
  await processInbound({ channel: "web", externalId: id, text: parsed.data.text, name: parsed.data.name });
  return NextResponse.json({ ok: true });
}

export async function GET(req: Request) {
  const id = await customerId(false);
  if (!id) return NextResponse.json({ messages: [] });
  const after = Number(new URL(req.url).searchParams.get("after") ?? 0) || 0;
  const customer = await getOrCreateCustomer("web", id);
  const db = await getDb();
  const rows = await db
    .select({ id: schema.messages.id, direction: schema.messages.direction, text: schema.messages.text, createdAt: schema.messages.createdAt })
    .from(schema.messages)
    .where(and(eq(schema.messages.customerId, customer.id), gt(schema.messages.id, after)))
    .orderBy(asc(schema.messages.id))
    .limit(200);
  return NextResponse.json({ messages: rows, name: customer.name });
}
