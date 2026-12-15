<div align="center">

# 💊 MedDash

**An online pharmacy with a pharmacist that never closes.**<br/>
Say how you feel, get real products from the shelf, and check out without leaving the chat.

![React 19](https://img.shields.io/badge/React_19-149eca?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-222?logo=express&logoColor=white)
![Postgres](https://img.shields.io/badge/Postgres_16-4169e1?logo=postgresql&logoColor=white)
![OpenSearch](https://img.shields.io/badge/OpenSearch-005eb8?logo=opensearch&logoColor=white)

<br/>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/assistant-first/after-dark-desktop-home.png">
  <img src="docs/screenshots/assistant-first/after-light-desktop-home.png" width="72%" alt="The MedDash home page: “How are you feeling today?” with a message box and three starter chips">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/assistant-first/after-dark-phone-pr4-chat-suggestions.png">
  <img src="docs/screenshots/assistant-first/after-light-phone-pr4-chat-suggestions.png" width="20%" alt="The chat on a phone: suggested products with Add buttons">
</picture>

</div>

## ✨ Tour

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/assistant-first/after-dark-desktop-pr4-chat-suggestions.png">
        <img src="docs/screenshots/assistant-first/after-light-desktop-pr4-chat-suggestions.png" alt="Suggestions in the chat with Add buttons">
      </picture>
      <b>🧑‍⚕️ Ask the assistant.</b> Describe how you feel. It asks a question or two, then suggests real products, each with a reason why.
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/assistant-first/after-dark-desktop-pr4-shop-from-chat.png">
        <img src="docs/screenshots/assistant-first/after-light-desktop-pr4-shop-from-chat.png" alt="The cart bar above the message box">
      </picture>
      <b>🛒 Shop from the chat.</b> <b>Add</b> a suggestion, watch the cart bar fill up, or jump to <b>More in Pain relief</b> and come back to the same conversation.
    </td>
  </tr>
  <tr>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/shop-dark.png">
        <img src="docs/screenshots/readme/shop-light.png" alt="The Medicines page with search, aisles and filters">
      </picture>
      <b>💊 Browse the shelves.</b> If you know what you want, <code>/shop</code> has search with autocomplete, aisles, brand and price filters, and <b>Ask</b> on every product.
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/product-dark.png">
        <img src="docs/screenshots/readme/product-light.png" alt="A product page with pack facts, warnings and Add to cart">
      </picture>
      <b>🏷️ Read the label.</b> The pack facts, warnings first, then ingredients and dosage. Prescription-only products can't be added to the cart.
    </td>
  </tr>
  <tr>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/assistant-first/after-dark-desktop-pr5-cart.png">
        <img src="docs/screenshots/assistant-first/after-light-desktop-pr5-cart.png" alt="The cart page with steppers and Place order">
      </picture>
      <b>🧾 Place the order.</b> The server re-checks prices and stock when you order, then the chat notes the order, with no model call.
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/orders-dark.png">
        <img src="docs/screenshots/readme/orders-light.png" alt="The orders list">
      </picture>
      <b>📦 Track it.</b> Your orders and what was in them. Dark or light, your choice, from the account menu.
    </td>
  </tr>
</table>

## 🛡️ How the assistant stays safe

- 🚨 **Red flags skip the AI.** Chest pain, trouble breathing and other urgent signs are caught on the server, before any model call, and get a "get help now" message.
- 🧾 **It can't invent products.** The model recommends by catalogue id, and the server checks every id.
- 🔒 **Prescription-only stays locked.** These products are shown apart, never first, and can't be added to the cart.
- 🙈 **No symptoms in the logs.** Message text is health data, so it is never logged.
- ⏱️ **Sign-in and rate limits.** You need an account to chat, limited to 20 turns per 10 minutes and 200 per day.
- 📏 **Measured.** `pnpm assistant:eval` replays 27 scripted conversations against the real model, using code checks and a tone judge. Add `--runs 5` for pass rates.

```mermaid
flowchart LR
  You([🙂 You]) --> Web["🪟 Web<br/>React + Vite :5173"]
  Web -- "/api/*" --> API["🧑‍⚕️ API<br/>Express + zod :3001"]
  API --> Flags{"🚨 Red flag?"}
  Flags -- yes --> Alert["Get help now<br/>(no model call)"]
  Flags -- no --> Claude["🤖 Claude<br/>tools: search, recommend"]
  Claude <--> DB[("🗄️ Postgres :5433")]
  API -. reindex .-> OS[("🔎 OpenSearch :9200")]
```

## 🚀 Quick start

You need **Node 22+**, **pnpm** and **Docker**.

```bash
pnpm install
cp apps/server/.env.example apps/server/.env   # set JWT_SECRET: openssl rand -hex 32
pnpm db:up                                     # Postgres + OpenSearch
pnpm db:migrate && pnpm db:seed
pnpm dev                                       # http://localhost:5173
```

Add `ANTHROPIC_API_KEY` to `apps/server/.env` to turn the assistant on. Without it, the shop works and the chat answers 503. Add `GROQ_API_KEY` for voice input (the mic in the chat). API docs are at <http://localhost:3001/docs>.

<details>
<summary>🔐 Environment variables</summary>

| Variable                       | Required | What it does                                              |
| ------------------------------ | -------- | --------------------------------------------------------- |
| `DATABASE_URL`                 | ✅       | Postgres connection URL                                   |
| `JWT_SECRET`                   | ✅       | 32+ characters, signs the session cookie                  |
| `ANTHROPIC_API_KEY`            |          | Turns on the assistant                                    |
| `ASSISTANT_MODEL`              |          | Defaults to `claude-haiku-5-5`                            |
| `GROQ_API_KEY`                 |          | Turns on voice input (Groq `whisper-large-v3-turbo`)      |
| `OPENSEARCH_URL` / `_USERNAME` / `_PASSWORD` |  | Set all three or none. Search still runs on Postgres |
| `PORT`, `NODE_ENV`             |          | `3001`; `production` turns on `Secure` cookies            |

The server checks these at startup and names any that are wrong.

</details>

## 🧰 Commands

| Command                     | What it does                                                       |
| --------------------------- | ------------------------------------------------------------------ |
| `pnpm dev`                  | Web and API together                                               |
| `pnpm db:up` / `db:down`    | Start or stop Postgres and OpenSearch (data is kept)               |
| `pnpm db:migrate` / `db:seed` | Apply migrations, or reset the products to the seed catalogue    |
| `pnpm search:reindex`       | Rebuild the OpenSearch index from Postgres                         |
| `pnpm test` / `test:e2e`    | Unit tests, or Playwright against the real API                     |
| `pnpm verify`               | **Definition of done**: lint, format, types, tests, build, e2e (CI runs the same) |
| `pnpm assistant:eval`       | Assistant evals on the real model (costs money, so it's not in CI); results go to Langfuse when its keys are set |

## 📂 Layout

```
apps/web               React app: features/{assistant,products,cart,orders,auth}
apps/server            Express API: routes → controllers → services → db (Drizzle)
apps/server/evals      Assistant evals
packages/design-system Tokens, dark and light themes, and base components (/design shows them all in dev)
docs/PLAN.md           Roadmap, with one plan per piece of work in docs/plans/
```

The zod schemas in `apps/server/src/schemas` define every request and response shape.

## 🗺️ Roadmap

✅ Catalogue, search and product pages · ✅ Accounts · ✅ AI assistant with safety and evals · ✅ Design system ·
✅ Assistant-first redesign · ✅ Cart and orders · 🚧 Search on OpenSearch · 🔜 Checkout and Stripe payment · 🔜 Admin and security hardening

Details are in [`docs/PLAN.md`](docs/PLAN.md) and [`docs/plans/`](docs/plans/README.md).

<details>
<summary>☁️ Deployment (Vercel)</summary>

Two Vercel projects are built from this repo. A merge to `main` deploys production, and every PR gets a preview.

- **`meddash`** (`apps/web`) serves the site and rewrites `/api/*` to the API ([`vercel.json`](apps/web/vercel.json)).
- **`meddash-api`** (`apps/server`) runs in `fra1` next to a Neon Postgres. Migrations run after each build.

> ⚠️ Web previews call the **production** API, so test anything that writes data locally.

The API project needs `DATABASE_URL` (from the Neon integration), `JWT_SECRET` and, for the assistant, `ANTHROPIC_API_KEY` (plus `GROQ_API_KEY` for voice input).
To seed an empty hosted database, run: `read -s "url?DATABASE_URL: "; DATABASE_URL="$url" ALLOW_REMOTE_SEED=1 pnpm db:seed; unset url`.

</details>

## 🤝 Contributing

Each part has its own house rules: [`apps/web`](apps/web/CLAUDE.md), [`apps/server`](apps/server/CLAUDE.md) and
[`packages/design-system`](packages/design-system/CLAUDE.md). In short: no new dependencies without asking, write a
plan in `docs/plans/` before big work, and make `pnpm verify` pass before you open a PR.
