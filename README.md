# Pabili: text to order

Customers text one Messenger page (or use the web chat) to order from nearby
restaurants, grocery stores and shops in one message. AI reads the order,
the app prices it, sends a payment link, splits it across the shops, and
books one rider for all the pickups.

> Prototype for a Taguig pilot. Shop names, places and prices in the demo data are made up.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 34 tests: parser, matching, pricing, webhooks, full order flow
```

No setup needed for a demo. Open:

- `/chat`: the customer chat (works like Messenger)
- `/admin?key=demo-admin`: orders, delivery buttons, and links to each shop's dashboard
- `/shop/<slug>?key=...`: a shop's dashboard (accept, ready, can't fulfil, stock, open/closed)
- `/track/<code>`: order tracking for the customer

Try: `hi! pabili po 2 adobo, isang kilo bigas at dozen eggs` → `checkout` →
`Blk 5 Lot 2, Ususan` → `oo` → pay on the demo page → accept and mark ready
in both shop dashboards → mark picked up and delivered in admin. Every
update appears in the chat.

## How it works

```
 Messenger / web chat
        │  text
        ▼
 conversation.ts ── one message at a time per customer
        │
        ▼
 agent/agent.ts  (pure logic, no DB)
   1. parser reads the message → intent
        Claude (tool call)  ─fallback→  rules parser (Taglish patterns)
   2. match.ts maps words to catalog items (aliases, typos, "which one?")
   3. pricing.ts computes totals from the catalog, never from the AI
   4. returns replies + actions (save address, place order, status, cancel)
        │
        ▼
 orders.ts
   place order → PayMongo checkout link (or demo page)
   paid (webhook) → each shop sees its part on its dashboard
   all shops ready → Lalamove booking with every shop as a pickup (or simulated)
   courier webhook → picked up / delivered
   every step → message back to the customer (notify.ts)
```

Order states: `awaiting_payment → paid → preparing → rider_booked → picked_up → delivered` (or `cancelled`).
Each shop's part is a stop: `pending → accepted → ready` (or `rejected`, which records a refund).

### Design choices

- **The AI only reads.** Claude turns the message into a structured intent.
  Item ids it returns are checked against the catalog and the customer's
  words; prices, fees and totals always come from code. If the AI call fails
  or times out, the rules parser takes over.
- **Pay before the shops cook.** Shops only see an order once it's paid.
  Unpaid orders are cancelled after 30 minutes.
- **One rider, many shops.** Delivery fee = ₱49 for the first 3 km of the
  route + ₱8/km after + ₱25 per extra shop. Service fee = 5% (₱15 to ₱60).
  Minimum order ₱100. All in `src/agent/pricing.ts`.
- **Channels are thin.** The agent doesn't know about Messenger. Adding
  Viber or WhatsApp means a webhook route that calls `processInbound()`, and
  a send function in `notify.ts`.

## Going live

| Piece | What to set up |
|---|---|
| Database | Supabase Postgres → `DATABASE_URL` (migrations run on start) |
| AI | `ANTHROPIC_API_KEY`. Default model `claude-haiku-5-5` (fast and cheap); the catalog prompt is cached |
| Payments | PayMongo account → `PAYMONGO_SECRET_KEY`; webhook `<APP_URL>/api/webhooks/paymongo` for `checkout_session.payment.paid` → `PAYMONGO_WEBHOOK_SECRET` |
| Riders | Lalamove partner account → `LALAMOVE_API_KEY/SECRET`; webhook `<APP_URL>/api/webhooks/lalamove?token=<LALAMOVE_WEBHOOK_TOKEN>` |
| Messenger | Meta app + Facebook Page → `MESSENGER_PAGE_TOKEN`, `MESSENGER_APP_SECRET`, `MESSENGER_VERIFY_TOKEN`; webhook `<APP_URL>/api/messenger/webhook`, subscribe to `messages`, `messaging_postbacks`. Needs Meta app review for `pages_messaging` before the public can use it |

Deploy on Vercel with Supabase. PGlite (the default database) is for local
use only.

## Known limits of this prototype

- **Addresses:** matched to a list of Taguig barangays with approximate
  coordinates (`src/agent/areas.ts`). Use a geocoding API for real addresses
  and pin drops.
- **Messenger 24-hour rule:** updates are only sent within 24 hours of the
  customer's last message. Deliveries normally fit, but check Meta's current
  rules on message tags before relying on later updates.
- **Refunds** are recorded, not sent. Wire PayMongo's refund API or refund by hand.
- **Shop logins** are secret links. Add real accounts, and SMS or Messenger
  alerts to shops for new orders.
- **Lalamove:** multi-stop bookings and the webhook format are written from
  the v3 docs but not tested against the sandbox yet. Test them there first.
- **Claude parser:** written and unit-tested at the boundary (bad output is
  dropped), but not yet run against the live API. Add a key and try the
  examples in `tests/agent.test.ts`.
- **Scale:** one message at a time per customer is enforced in memory. With
  several server instances, lock the customer row instead. The whole catalog
  goes in each AI prompt; past a few hundred items, search first and send
  only the candidates.
