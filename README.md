<div align="center">

# 💊 MedDash

**An online pharmacy you can run on your laptop, with a pharmacist that never closes.**
MedDash opens on the assistant: say how you feel and shop from the chat. Know what you want? Browse the shelves.

React 19 · Vite · TypeScript · Express · zod · Postgres · Drizzle · OpenSearch · Claude

<br/>

<img src="docs/screenshots/assistant-first/after-dark-desktop-pr4-chat-suggestions.png" width="68%" alt="The MedDash assistant on desktop: a short answer with compact product rows, each with an Add button, and a cart bar above the message box">
<img src="docs/screenshots/assistant-first/after-dark-phone-pr4-chat-suggestions.png" width="24%" alt="The same chat on a phone">

</div>

---

<a id="assistant"></a>

## 🧑‍⚕️ Meet the MedDash assistant

> **Package leaflet: information for the user**
> *MedDash assistant, conversation, oral (well, typed)*
> Read all of this leaflet carefully before you start chatting, because it contains important information for you.

### 1. What the MedDash assistant is and what it is used for

The assistant is the front door of MedDash: `/` opens on it. It is a short chat at the counter. You describe how you
feel, in your own words or with a starter (Hay fever, Dry cough, Can't sleep). It asks a question or two, the way a
pharmacist would, and then hands you a shortlist of **real products from the MedDash catalogue**, each with a plain
reason why. You need an account to chat: a signed-out visitor who sends a first message is taken to log in, and
lands back in the chat with that message sent.

It is used for everyday complaints: a sore throat, hay fever, a night without sleep, an upset stomach.
It is **not** used for diagnosing anything.

### 2. What you need to know before you use it

**Do not use the assistant** for chest pain, trouble breathing, or anything that feels like an emergency.
It is built to notice: urgent warning signs are screened **on the server, before any AI sees your message**.
When one matches, the assistant stops suggesting products, says to get help now, and makes no model call at all.

**Take special care:**

- 🧾 **It never invents a product.** The model only sees catalogue rows that its own search returned, and
  recommends by id. The server checks every id, loads the product and drops anything unknown.
- 🔒 **Prescription-only stays prescription-only.** Those products are shown apart, greyed out, never as the
  best fit, and can't go in the cart.
- 🤰 **Who it's for changes the answer.** Tell it the medicine is for a child, someone pregnant or someone over 65,
  and cautions from the product's own warnings appear with the suggestions.
- 🙈 **Your symptoms stay out of the logs.** What you type is health data, so the server never logs message text.
- ⏱️ **It is rate-limited per account** (20 turns per 10 minutes, 200 per day), and you need to be signed in.

### 3. How to use it

| Step                   | What happens                                                                                                                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Say it**          | Open MedDash. A short intro ends in “How are you feeling today?”. Type it, or tap a starter. The intro plays once per browser session; the logo brings it back and starts a new conversation.                      |
| **2. Answer a tap**    | If it needs to know more (“How long has it been going on?”, “Who is it for?”), it asks one question at a time, as buttons under its message.                                                                      |
| **3. Read the advice** | A short answer, a caution line when one applies (when to see a doctor), then compact product rows: the best fit first, alternatives after. Prescription-only products are shown apart and can't be added.         |
| **4. Shop from the chat** | **Add** puts a suggestion in the cart, and a cart bar above the message box shows the total and **Checkout**. **More in Allergy** opens that shelf in the shop, and **Back to your chat** returns to the same conversation. After you place the order, the chat notes it (no model call). **Chat with a pharmacist** is always one tap away. |

The conversation survives moving around the app and a reload in the same tab, and is cleared when you sign out.

| Chat with suggestions                                                                               | Shop from the chat                                                                                      |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| ![Suggestions with Add buttons](docs/screenshots/assistant-first/after-dark-desktop-pr4-chat-suggestions.png) | ![Cart bar and More in an aisle](docs/screenshots/assistant-first/after-dark-desktop-pr4-shop-from-chat.png) |

### 4. Possible side effects

Like all assistants, this one can get things wrong, although not everybody gets them.

- **Common:** suggests something you've already tried. Say so in the chat and it steers away from it.
- **Uncommon:** words its doctor advice so the caution line doesn't pick it up, and it shows as a
  normal paragraph instead.
- **Rare:** declines to answer. It then tells you to ask a pharmacist, which is good advice anyway.
- **Not known:** being right about what you have. It suggests products, it does not diagnose. If symptoms get worse
  or don't settle, see a doctor.

### 5. How it is made

```mermaid
sequenceDiagram
  autonumber
  actor You
  participant Web as 🪟 Web app
  participant API as 🧑‍⚕️ API (Express)
  participant Claude as 🤖 Claude Haiku 5.5
  participant DB as 🗄️ Catalogue (Postgres)

  You->>Web: “Sore throat and fever”
  Web->>API: POST /api/assistant/messages<br/>case file + history + your text
  API->>API: sign-in, rate limit, zod check
  API->>API: red-flag screen
  alt urgent warning sign
    API-->>Web: alert: get help now (no model call)
  else everyday complaint
    API->>Claude: prompt + tools (streamed)
    Claude->>API: search_products("sore throat")
    API->>DB: full-text search
    DB-->>API: matching rows
    Claude->>API: recommend_products([ids, reasons])
    API->>DB: load + check every id
    API->>API: prescription rule, cautions, ranking
    API-->>Web: SSE: thinking · symptoms · text · questions · products
  end
  Web-->>You: reply streams in as it is written
```

- **One seam.** The browser renders a typed list of message parts (`text`, `thinking`, `symptoms`,
  `quickReplies`, `products`, `alert`) and never free-form HTML. Everything model-shaped lives behind it.
- **Stateless server.** Each request carries the case file and a trimmed history, so nothing about your
  conversation is stored on the server.
- **At most 4 tool rounds per turn**, using the plain Anthropic SDK in a small hand-written loop.
- **Measured, not guessed.** `pnpm assistant:eval` replays scripted conversations against the real model and
  checks the answers with code checks plus a tone judge. `--runs 5` repeats each case for a pass rate, and every
  run is saved and compared with the last. It costs real money, so it isn't part of `verify`.
- **Compare is API-only for now.** `POST /api/assistant/compare` still exists, but the redesigned chat doesn't
  use it.

### 6. Contents of the pack and further information

- To run it locally, set `ANTHROPIC_API_KEY` in `apps/server/.env`. Without it, the rest of the shop works and the
  chat says the assistant is not configured. `ASSISTANT_MODEL` picks another model.
- Code: [`apps/web/src/features/assistant`](apps/web/src/features/assistant) (the chat) and
  [`apps/server/src/services/assistant`](apps/server/src/services/assistant) (the counter).
- Plans: [assistant-first redesign](docs/plans/assistant-first-redesign/README.md) ·
  [frontend](docs/plans/symptom-assistant/README.md) · [backend](docs/plans/symptom-assistant-backend/README.md).

<sub>This leaflet was last revised when the assistant became the home page.</sub>

---

## 🏪 The pharmacy in one picture

Think of MedDash as a small pharmacy. Each part of the code has a job in the shop:

| In the shop             | In the code                                  | Where                                   |
| ----------------------- | -------------------------------------------- | --------------------------------------- |
| 🪟 Shop window & aisles | The assistant, the shop, cart and orders     | [`apps/web`](apps/web) · port **5173**  |
| 🧑‍⚕️ The counter          | Express API that answers every question      | [`apps/server`](apps/server) · **3001** |
| 🗄️ The stock room       | Postgres 16 in Docker                        | host port **5433**                      |
| 🔎 The card index       | OpenSearch in Docker (optional, see below)   | host port **9200**                      |
| 🎨 The signage          | Design tokens, themes and base components    | [`packages/design-system`](packages/design-system) |
| 📋 The rulebook         | zod schemas: what a valid request looks like | `apps/server/src/schemas`               |

```mermaid
flowchart LR
  You([🙂 Customer]) --> Web["🪟 Web app<br/>React + Vite :5173"]
  Web -- "/api/*" --> API["🧑‍⚕️ API<br/>Express + zod :3001"]
  API --> DB[("🗄️ Postgres<br/>:5433")]
  API -. "reindex, not queried yet" .-> OS[("🔎 OpenSearch<br/>:9200")]
```

A request walks the same path every time: **route → controller → service → db**. The Vite dev server forwards
anything under `/api` to the API, so the browser only ever talks to one address.

---

## 🔑 Open the shop in 5 steps

You need **Node.js 22+**, **[pnpm](https://pnpm.io)** (version pinned in `package.json`) and **Docker**.

```bash
pnpm install                                   # 1. bring in the supplies
cp apps/server/.env.example apps/server/.env   # 2. cut the keys (set JWT_SECRET, see below)
pnpm db:up                                     # 3. unlock the stock room (Postgres and OpenSearch in Docker)
pnpm db:migrate && pnpm db:seed                # 4. build the shelves and stock them
pnpm dev                                       # 5. open the doors
```

Then walk in at **<http://localhost:5173>** 🎉

<details>
<summary>🔐 What goes in <code>.env</code>?</summary>

| Variable                                  | Needed? | What it is                                                                                |
| ----------------------------------------- | ------- | ----------------------------------------------------------------------------------------- |
| `DATABASE_URL`                            | yes     | Where the stock room is                                                                   |
| `JWT_SECRET`                              | yes     | At least 32 characters. Make one with `openssl rand -hex 32`                              |
| `PORT`                                    | no      | API port, defaults to 3001                                                                |
| `NODE_ENV`                                | no      | `production` turns on `Secure` cookies                                                    |
| `ANTHROPIC_API_KEY`                       | no      | Turns the assistant on. Without it the chat answers 503 and the rest of the shop works    |
| `ASSISTANT_MODEL`                         | no      | The model the assistant uses, defaults to `claude-haiku-5-5`                              |
| `OPENSEARCH_URL`, `_USERNAME`, `_PASSWORD` | no      | The search index. All three or none; the URL must not contain credentials. See `.env.example` |

The server checks these at startup and stops with a readable message if one is wrong.

</details>

<details>
<summary>🗄️ More about the stock room</summary>

- Postgres runs on host port **5433**, so it doesn't fight with a Postgres you may already have on 5432.
- It holds two databases: `meddash` for you, and `meddash_test`, which the server tests and e2e tests reset to the
  seed data themselves. So `pnpm db:catalogue` in your dev database never affects tests.
- e2e starts its own API on port 3001, so stop `pnpm dev` (or the API) before running `pnpm test:e2e`.
- `pnpm db:seed` throws out all products and restocks from the seed catalogue. It refuses to run in production, and
  against a database that isn't local unless you set `ALLOW_REMOTE_SEED=1`.
- `pnpm db:down` closes the stock room but keeps the data.

</details>

<details>
<summary>🔎 More about the card index (OpenSearch)</summary>

- `pnpm db:up` starts OpenSearch next to Postgres, on **<http://localhost:9200>**. It needs about 1 GB of memory
  for Docker. The server tests need it, because one test reindexes into it.
- It is optional for the app. Search still runs on Postgres, so you can leave `OPENSEARCH_URL` unset. For now,
  `pnpm search:reindex` only builds the products index from Postgres; moving search over is the next PRs of
  [the plan](docs/plans/opensearch-search/README.md).
- To have the server talk to it, set the three `OPENSEARCH_*` variables to the local values in
  `docker-compose.yml`.
- An optional UI: `docker compose --profile dashboards up -d`, then <http://localhost:5601>.

</details>

---

## 🛍️ Take the tour

### 1. Find it

The shop (**Medicines** in the menu) lives at `/shop`. Type a name and suggestions appear as you go. Browse by
aisle (pain relief, cold & flu, vitamins, skin care), narrow down by brand and price, and see how prices are
spread before you pick a range. Old catalogue links such as `/?q=…` redirect there.

- Autocomplete waits 250 ms and needs 2 letters. A new keystroke cancels the old request, so an old answer never
  overwrites a newer one.
- Fully keyboard friendly: ↑ ↓ to move, Enter to pick, Esc to close, and screen readers hear the result count.

![Autocomplete](docs/screenshots/search-autocomplete/desktop.png)

The aisles sit in one row of pills above the results, with how many products each holds.

![The shop](docs/screenshots/assistant-first/after-dark-desktop-shop-signed-in.png)

### 2. Read the label

Every product has its own page. A small image sits next to the name and the facts on the pack (manufacturer, dosage
form, pack size, PZN), with the price and **Add to cart** beside them. Warnings come first underneath, then the
active ingredients and how to use it, all open, nothing to unfold. Prescription-only medicines are clearly marked
and can't be bought without a prescription.

![Product detail](docs/screenshots/ui-refresh/desktop-product-detail.png)

### 3. Ask the pharmacist

Not sure what you need? That's what the [MedDash assistant](#assistant) is for: it is the home page, and
**Assistant** in the menu takes you back to it. In the shop, **Ask** on a product starts a question about it.

### 4. Become a regular

Create an account, log in, log out. Your session lives in a secure cookie. Once you're signed in:

- **Cart** (`/cart`): change quantities, remove lines, see the subtotal, and **Place order**. Prices and stock are
  checked on the server when the order is placed, and the price is saved on the order.
- **Orders** (`/orders`, `/orders/:id`): your own orders and what was in them. There is no payment or delivery
  address yet, so a new order waits in `pending_payment`.
- **Theme:** dark by default. The toggle is in the account menu, and the shop remembers your choice in this browser.

![The cart](docs/screenshots/assistant-first/after-dark-desktop-pr5-cart.png)

---

## 🧑‍⚕️ Talk to the counter (API)

Interactive docs live at **<http://localhost:3001/docs>** (raw spec: `/openapi.json`).

| Ask                             | And you get                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /products`                 | Every product in the catalogue                                                                                                                                |
| `GET /products/:id`             | One product with all its details (404 if unknown, 400 for a malformed id)                                                                                     |
| `GET /search`                   | Search with `q`, `category`, `brand`, `minPrice`, `maxPrice`, `sort`, `page`                                                                                  |
| `GET /search/facets`            | Counts per category and brand plus the price spread (each filter ignores its own choice)                                                                      |
| `GET /search/suggest`           | Up to 5 products whose name or brand starts with `q` (names first)                                                                                            |
| `POST /auth/register`           | Create an account (`email`, `password` min 8, `name`) and sign in; 409 if the email is taken                                                                  |
| `POST /auth/login`              | Sign in; a wrong email and a wrong password both get the same 401 `Invalid email or password`                                                                 |
| `POST /auth/logout`             | Clear the session cookie (204)                                                                                                                                |
| `GET /auth/me`                  | Who is signed in; 401 without a valid session                                                                                                                 |
| `GET /cart`                     | The signed-in user's cart: lines with current prices, `itemCount`, `subtotal` (401 when signed out)                                                           |
| `POST /cart/items`              | Add `{ productId, quantity }` to the cart (adds to what is there); 409 for prescription-only, out of stock, or more than the stock or 10                      |
| `PATCH /cart/items/:productId`  | Set a line's `quantity` (1–10, not above stock); 404 if the product is not in the cart                                                                        |
| `DELETE /cart/items/:productId` | Remove a line; succeeds if it was not in the cart                                                                                                             |
| `POST /orders`                  | Place an order from the cart in one transaction, re-checking stock and prices; 409 for an empty cart, prescription-only or short stock (401 when signed out)  |
| `GET /orders`                   | The signed-in user's orders, newest first, as summaries (`id`, `status`, `total`, `itemCount`, `createdAt`)                                                   |
| `GET /orders/:id`               | One of your orders with its lines (name and price as at order time); 404 for an order that isn't yours or doesn't exist                                      |
| `POST /assistant/messages`      | One symptom-assistant turn (`caseFile`, `history`, `userText`) streamed as SSE; signed in, 20 per 10 minutes and 200 per day, 503 without `ANTHROPIC_API_KEY` |
| `POST /assistant/compare`       | A question about 2–4 products (`productIds`, `question`), answered as SSE text plus the table row it is about; same sign-in, limits and 503                   |

Bad input gets a `400` with `{ error: { message, details } }`.

<details>
<summary>🔒 How sign-in works</summary>

- A JWT (HS256, valid 7 days) in an `httpOnly`, `SameSite=Lax` cookie named `session`, marked `Secure` when
  `NODE_ENV=production`.
- Passwords are hashed with Node's built-in scrypt.
- Logging out clears the cookie. The token itself stays valid until it expires.

</details>

---

## 🧰 The toolbox

Run everything from the repo root.

| Command               | What it does                                         |
| --------------------- | ---------------------------------------------------- |
| `pnpm dev`            | Web and API together                                 |
| `pnpm dev:web`        | Web only                                             |
| `pnpm dev:server`     | API only                                             |
| `pnpm db:up`          | Start Postgres + OpenSearch, wait until healthy      |
| `pnpm db:down`        | Stop them (data is kept)                             |
| `pnpm db:migrate`     | Apply migrations from `apps/server/drizzle`          |
| `pnpm db:seed`        | Replace the products with the seed catalogue         |
| `pnpm db:catalogue`   | Load the larger product catalogue into the dev DB    |
| `pnpm catalogue:check-images` | Check that every product image URL still loads |
| `pnpm search:reindex` | Rebuild the OpenSearch products index from Postgres  |
| `pnpm typecheck`      | Type-check every package                             |
| `pnpm test`           | Unit tests in every package                          |
| `pnpm test:e2e`       | Playwright e2e against the real API and Vite server  |
| `pnpm test:e2e:ui`    | The same, in Playwright's UI                         |
| `pnpm build`          | Production build of every package                    |
| `pnpm verify:design-system` | Design-system checks                           |
| `pnpm verify:server`  | Lint, format, types, tests with coverage, build      |
| `pnpm verify:web`     | Lint, format, types, tests with coverage, build, e2e |
| `pnpm verify`         | All three of the above                               |
| `pnpm assistant:eval` | Assistant evals on the real model (costs money); `--runs N` repeats each case |

> ✅ **`verify` is the definition of done.** CI runs the same thing. The server and web checks need Postgres
> running, the server tests also need OpenSearch (`pnpm db:up` starts both), and `verify:web` also needs the dev
> database migrated and seeded, because its e2e tests use the real API.

---

## 🗺️ What's on the shelf, what's coming

| Status | Feature                                                                        |
| ------ | ------------------------------------------------------------------------------ |
| ✅     | Catalogue in Postgres, product images, search, filters and autocomplete        |
| ✅     | Product detail pages, prescription-only products blocked                       |
| ✅     | Accounts: register, log in, log out                                            |
| ✅     | Symptom assistant on Claude: safety layer, tools, streaming, evals             |
| ✅     | Design system: tokens, dark and light themes, base components, `/design` guide |
| ✅     | Assistant-first redesign: assistant as home, menu, `/shop`, shop from the chat |
| ✅     | Cart and orders: cart page, place an order, order history                      |
| 🚧     | OpenSearch: local index and client done; sync, search on it and evals next     |
| 🔜     | Checkout with a delivery address, and payment (Stripe test mode)               |
| 🔜     | Admin roles and security hardening                                             |

The full roadmap is in [`docs/PLAN.md`](docs/PLAN.md), and every plan has its status in
[`docs/plans/README.md`](docs/plans/README.md). Ideas that aren't worth doing yet are in
[`docs/FUTURE-IMPROVEMENTS.md`](docs/FUTURE-IMPROVEMENTS.md).

---

## 🚀 Deployment (Vercel)

A merge to `main` goes to production, and every PR gets a preview, through Vercel's GitHub integration.
The site and the API are two Vercel projects built from this one repo:

- `meddash` (Root Directory `apps/web`, Vite) serves the site. [`apps/web/vercel.json`](apps/web/vercel.json)
  rewrites `/api/*` to the API project and every other path except `/assets/*` to `index.html`, so the
  browser stays on one domain and the session cookie works unchanged.
- `meddash-api` (Root Directory `apps/server`, Express, domain `meddash-q724.vercel.app`) answers `/api/*`. It strips the `/api` prefix, just
  like the Vite dev proxy. It runs in `fra1`, next to the Neon database in `eu-central-1`.

> **Web previews use production data.** The `/api` rewrite always points at the production API, so signing
> up, filling a cart or placing an order on a web preview writes to the production database. Test changes
> that write data locally. API previews get their own Neon database branch, but the web previews don't call
> them.

One-time setup:

1. Create a hosted Postgres (for example Neon from the Vercel Marketplace).
2. Import the repo in Vercel twice, production branch = `main`: once with Root Directory `apps/web`, once
   with `apps/server`. Point the `/api` rewrite in `apps/web/vercel.json` at the API project's production
   domain.
3. Connect the Neon database to the API project, which sets `DATABASE_URL`, and set `JWT_SECRET`
   (`openssl rand -hex 32`) in its environment variables. Add `ANTHROPIC_API_KEY` there to turn the assistant on.
4. Nothing to migrate by hand: [`apps/server/vercel.json`](apps/server/vercel.json) runs `db:migrate` after
   every API build compiles, so code that doesn't compile never changes the schema. That matters for previews, because the Neon integration gives each Git branch its own
   database branch, copied from production when the branch first deploys. A PR's migrations therefore reach
   production as soon as it merges.
5. To fill an empty hosted database with the seed catalogue, run from the repo root (this replaces all products):
   `read -s "url?Paste DATABASE_URL: "; DATABASE_URL="$url" ALLOW_REMOTE_SEED=1 pnpm db:seed; unset url`.
   Preview databases are copied from production when a Git branch first deploys, so seed production first.

---

## 📂 Where things live

```
apps/
  web/      features/<feature>/{components,hooks,api,utils}, shared code in src/lib
            features: assistant, products, cart, orders, auth, design
  server/   routes -> controllers -> services -> db (Drizzle + Postgres)
            zod schemas in schemas/, OpenAPI in openapi/, OpenSearch in search/
            evals/assistant/  the assistant evals (run by hand, not part of verify)
packages/
  design-system/  tokens, themes (dark default) and base components, as @meddash/design-system
docs/
  PLAN.md   the roadmap
  plans/    one folder per bigger piece of work; index in plans/README.md
  screenshots/  before and after pictures from PRs
```

The zod schemas in `apps/server/src/schemas` are the single source of truth for request and response shapes. The
web app mirrors them in each feature's `types.ts`.

The look of the app comes from the design system: CSS Modules use its semantic tokens, never raw colours or sizes,
and `pnpm verify` rejects raw values. Dark is the default theme and `data-theme="light"` on `<html>` switches to
light. In development, `/design` shows every token in both themes. See the
[design-system README](packages/design-system/README.md).

---

## 🤖 Working with Claude

The repo comes with its own Claude Code setup: conventions in `CLAUDE.md`, permissions and a format-on-edit hook in
`.claude/settings.json`, dev servers in `.claude/launch.json`, and skills in `.claude/skills`.

1. Pick a task from [`docs/PLAN.md`](docs/PLAN.md) and create a branch.
2. For a big phase (database, auth, orders, payment), write a plan in `docs/plans/` and approve it before any code.
3. Build until `pnpm verify` passes. For a new or changed endpoint, use the `/add-endpoint` skill.
4. Run `/code-review high`, plus `/security-review` for auth, cart, payment and security work.
5. Open the PR, fill in the template, and tick the boxes in `docs/PLAN.md`.

When Claude gets something wrong, the fix PR also adds what would have prevented it: a line in the right
`CLAUDE.md`, a lint rule, a test or a hook.

## 🤝 Contributing

House rules per part live in [`apps/web/CLAUDE.md`](apps/web/CLAUDE.md),
[`apps/server/CLAUDE.md`](apps/server/CLAUDE.md) and
[`packages/design-system/CLAUDE.md`](packages/design-system/CLAUDE.md). The short version: no new dependencies without a chat first, and
never commit `dist`, `coverage` or `test-results`.
