# Plan — Observability with OpenTelemetry

Status: Draft (2026-12-09).
Roadmap entry: [Track — Observability (OpenTelemetry)](../../PLAN.md#track--observability-opentelemetry).
Builds on: [Symptom assistant backend](../symptom-assistant-backend/README.md) (its "Tracing", "Usage dashboard"
and "Evals in CI" ideas).

## Goal

When something goes wrong, find out what, where and for whom in minutes, from one id:

- **One trace per user action**, from the click in the browser through Vercel, Express, Postgres, OpenSearch and
  every Anthropic call, with timings. The trace id is the id users and support quote.
- **Logs linked to traces:** every log line carries `trace_id` and `span_id`, so a log line opens its trace and a
  trace shows its logs.
- **Metrics and alerts:** latency and error rate per route, assistant outcomes, tokens and cost, with alerts and
  SLOs, so problems are seen before a user reports them.
- **Browser errors and real-user timings,** in the same traces.
- **No health data leaves the server.** Symptoms, messages, case files, search text and model text are never in
  a span, log or metric. This is enforced in code and tested, not left to convention.
- **Vendor-neutral:** OpenTelemetry (OTel) everywhere and OTLP to the backend, so the backend can change without
  touching the app.

## Current state

| What                  | Today                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Request correlation   | None: nothing ties a log line or an error response to a request                                                          |
| Unexpected errors     | `console.error(err)` in `errorHandler.ts` and the assistant controller, with no request context                          |
| Expected errors (4xx) | Not logged: 400, 401, 404, 409 and 429 leave no trace on the server                                                      |
| Requests              | No request log: no method, route, status or duration                                                                     |
| Assistant turns       | One stdout JSON line per turn (`logTurnToStdout`): model, tokens, cache, tool rounds, duration, stop reason. No outcome. |
| Database              | Pool errors logged; no query timings                                                                                     |
| Browser               | `console.error` in the user's own console only; no error boundary, so a render error is a blank page                     |
| Metrics, alerts       | None                                                                                                                     |
| Where logs go         | Vercel function logs (stdout), searchable only by text and time                                                          |

The API runs as Vercel serverless functions in `fra1`; the web app is a Vite SPA on Vercel that rewrites `/api/*`
to the API project, so browser calls to the API are same-origin.

## Cost constraint: free tiers

MedDash is a hobby demo that runs at $0 (see the [search plan](../opensearch-search/README.md#cost-constraint-everything-on-free-tiers)).

| Piece                 | Free option                                  | What to check before PR 1                                       |
| --------------------- | -------------------------------------------- | --------------------------------------------------------------- |
| Traces, logs, metrics | Grafana Cloud free tier (Tempo, Loki, Mimir) | Monthly ingest limits, retention, OTLP endpoint region (EU)     |
| Browser               | Grafana Cloud Frontend Observability (Faro)  | Included in the free tier, session limits                       |
| Alerts                | Grafana Cloud alerting                       | Contact points on the free tier (email is enough)               |
| Local development     | `grafana/otel-lgtm` image in Docker Compose  | None: collector, Tempo, Loki, Prometheus and Grafana in one box |

## Decisions to make first

1. **New dependencies (need approval).** Server: `@opentelemetry/api`, `@opentelemetry/sdk-node`,
   `@opentelemetry/resources`, `@opentelemetry/semantic-conventions`, the OTLP exporters for traces, metrics and
   logs (`@opentelemetry/exporter-*-otlp-proto`), the instrumentations for `http`, `express`, `pg`, `undici` and
   `pino` (one package each, not `auto-instrumentations-node`, to keep cold starts small), `pino`, and
   `@vercel/functions` (`waitUntil`). Web: `@grafana/faro-web-sdk` and `@grafana/faro-web-tracing`.
2. **Backend: Grafana Cloud.** Native OTLP for all three signals, frontend observability built on OTel,
   dashboards and alerts as code, an EU region and a free tier. Alternatives with OTLP: Honeycomb (best trace
   exploration, logs weaker), Datadog (no useful free tier), Axiom. The app only speaks OTLP, so this is
   reversible.
3. **Browser telemetry: Faro, not the plain OTel web SDK.** Faro is Grafana's OTel-based browser SDK: errors,
   Web Vitals, sessions and `fetch` tracing with `traceparent`, sent to an ingest endpoint whose key is meant to
   be public. The plain OTel web SDK would need our own `/api` proxy to keep the OTLP token secret. If decision 2
   changes, switch to the plain web SDK.
4. **The trace id is the request id.** No separate request id: every response carries the W3C trace id
   (32 hex characters) in an `X-Request-Id` header and every error body in `error.requestId` (an additive API
   contract change: schema, OpenAPI and web types together). Incoming `traceparent` is accepted: the propagator
   only accepts the strict hex format, so a caller can't put free text into logs.
5. **Errors go to traces, not a separate tracker.** Unexpected errors are recorded on the active span
   (`recordException`, status `ERROR`) and logged once with pino; browser errors go through Faro. A separate
   tracker (Sentry) is not needed while one backend shows errors, traces and logs together. Revisit if issue
   grouping and assignment become a need.
6. **Users are identified by internal id only.** `enduser.id` is the numeric user id: enough to find one user's
   traces, no email or name. Decide whether to hash it (removes the direct link, but support can no longer look
   a user up).
7. **No collector in production for now.** There is no always-on host on the free tiers, so the app exports
   straight to Grafana Cloud and the redaction runs in the app (PR 1). Locally the `otel-lgtm` image includes a
   collector. Add a production collector (tail sampling, a second redaction pass) if the app gets an always-on
   host.

## Architecture

```
Browser (Faro: errors, Web Vitals, fetch spans)
   │  traceparent on /api/* (same origin)
   ▼
Vercel rewrite ──► Express on Vercel functions
                     ├─ http/express spans (route, status, duration)
                     ├─ pg spans (statement with $n placeholders, no values)
                     ├─ undici spans (Anthropic, Voyage, OpenSearch over HTTP)
                     ├─ assistant spans (GenAI conventions, no content)
                     ├─ pino logs with trace_id / span_id
                     └─ redaction span processor ──► OTLP ──► Grafana Cloud
                                                              (Tempo, Loki, Mimir, alerts)
```

### Health-data rules

These are the rules the redaction processor (PR 1) enforces and its tests check. Anything not listed is dropped,
not passed through.

| Source            | Kept                                                         | Never kept                                         |
| ----------------- | ------------------------------------------------------------ | -------------------------------------------------- |
| HTTP server spans | Method, route template (`/products/:id`), status, duration   | Query string (`/search?q=headache`), body, cookies |
| HTTP client spans | Host, method, status, duration                               | Full URL query, request and response bodies        |
| Postgres spans    | Statement with `$1` placeholders, operation, table, duration | Parameter values (`enhancedDatabaseReporting` off) |
| Assistant spans   | Model, token counts, tool names, outcome, counts             | Prompts, messages, case file, tool inputs/results  |
| Logs              | Message, level, error name and stack, ids                    | Request bodies, `err.details` from validation      |
| Browser (Faro)    | Route path, Web Vitals, error message and stack, fetch spans | Input values, URL query strings, console arguments |

## PRs

### PR 1 — OTel on the server: traces and the trace id

- `src/instrumentation.ts`: `NodeSDK` with resource attributes (`service.name=meddash-api`,
  `service.version` = git SHA from `VERCEL_GIT_COMMIT_SHA`, `deployment.environment.name`), the `http`,
  `express`, `pg` and `undici` instrumentations, and OTLP export configured only by the standard
  `OTEL_EXPORTER_OTLP_*` env vars. With no endpoint set (tests, CI, local without Docker) it exports nothing.
- Loaded before anything it instruments: ESM needs the `import-in-the-middle` hook registered first, so the
  entry files import `instrumentation.ts` and then load the app with a dynamic `import()`. Same for the Vercel
  entry and `index.mts`.
- Flushing on Vercel: a `BatchSpanProcessor`, flushed after each response with `waitUntil` from
  `@vercel/functions`, so spans aren't lost when the function freezes.
- `RedactingSpanProcessor`: applies the health-data rules above to every span before export (allow-list of
  attributes per span kind; query strings stripped from `url.full`, `url.query`, `http.target`). Unit tests feed
  it spans with health text and assert none survives.
- `middleware/requestId.ts` puts the active trace id in the `X-Request-Id` header, and `errorHandler` and the
  assistant's `event: error` add it as `requestId` (decision 4); `ErrorResponse` in OpenAPI documents it. Route
  tests check the header and that the body id matches it.
- Unexpected errors: `recordException` and status `ERROR` on the request span, in `errorHandler` and the
  assistant controller.
- `docker-compose.yml`: an `otel-lgtm` service under an `observability` profile; README: how to see local traces.
- Done when: a local request shows one trace with the Express, Postgres and Anthropic spans in local Grafana,
  and the redaction tests pass.

### PR 2 — Structured logs linked to traces

- `pino` as the server logger (`src/lib/logger.ts`), JSON to stdout and OTLP logs export; the pino
  instrumentation adds `trace_id` and `span_id` to every line through `AsyncLocalStorage`.
- Replace every `console.*` in `src/` (error handler, assistant controller, DB pool, startup) and make the lint
  rule an error. Scripts (seed, reindex, evals) keep plain stdout.
- Expected errors: `warn` for 401, 403, 409 and 429, `info` for 400 and 404, each with route and status but not
  `details` (validation messages can echo input).
- Pino redaction paths as a second guard (`req.body`, `*.caseFile`, `*.history`, `*.userText`, `*.text`).
- Done when: a 429 and a 500 each produce one log line that opens its trace in Grafana.

### PR 3 — Assistant instrumentation (GenAI conventions)

- Manual spans in `runTurn` and `runCompare`, following the OTel GenAI semantic conventions:
  - `chat <model>` per model call: `gen_ai.operation.name`, `gen_ai.provider.name=anthropic`,
    `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens`,
    `gen_ai.usage.output_tokens`, cache read/write tokens, `gen_ai.response.finish_reasons`.
  - `execute_tool <name>` per tool call: tool name, duration, error flag, result counts (products found,
    shown, ruled out). No tool input or output.
  - A parent `assistant.turn` span: `meddash.assistant.outcome` (`answered`, `asked_question`, `products`,
    `red_flag`, `refusal`, `error`, `aborted`), tool rounds, history length, products shown.
- Content capture stays off; no community LLM auto-instrumentation (they record prompts by default).
- Metrics: `gen_ai.client.token.usage` and `gen_ai.client.operation.duration` histograms, a
  `meddash.assistant.turns` counter by outcome, and `meddash.assistant.cost` in USD from the prices in
  `evals/assistant/cost.ts` (moved to `src/services/assistant/` so both use one table).
- Replace `logTurnToStdout` and `logCompareToStdout`; the eval runner reads usage from the same place.
- Rate-limit decisions as span attributes (`meddash.rate_limit.allowed`, retry-after).
- Done when: one trace shows a full turn with its model rounds and tool calls, and the outcome counter has a
  value for each outcome in the route tests.

### PR 4 — Metrics, dashboards and alerts

- HTTP metrics from the instrumentation (`http.server.request.duration` by route and status) and Postgres pool
  metrics (connections in use, waiting).
- Dashboards as code in `observability/dashboards/*.json`: API overview (rate, errors, p50/p95 by route),
  assistant (turns by outcome, tokens, cost per day, tool rounds, red-flag rate, p95 time to first part),
  database. A script uploads them with the Grafana API.
- Alert rules as code in `observability/alerts/`: 5xx rate over 2% for 5 minutes, assistant `error` outcome
  over 5% for 10 minutes, assistant p95 over 15 s, daily model cost over the budget, Postgres pool exhausted.
- SLOs: 99.5% of API requests succeed, 95% of assistant turns finish without `error`, both over 28 days.
- Done when: the dashboards load from the repo and each alert fires once against a staged failure.

### PR 5 — Browser: Faro, error boundary and the trace id for users

- Faro in `apps/web/src/lib/telemetry.ts`, started in `main.tsx` only when `VITE_FARO_URL` is set: errors,
  Web Vitals, route changes, and `fetch` tracing that adds `traceparent` to `/api/*` requests, so traces start at
  the click. Faro's URL and console capture set to drop query strings and console arguments.
- React 19 root error options (`onUncaughtError`, `onCaughtError`) report to Faro; an error boundary around the
  routes (the item in [`FUTURE-IMPROVEMENTS.md`](../../FUTURE-IMPROVEMENTS.md#error-boundary-around-the-routes),
  which moves here).
- Assistant SSE: a span from send to the first part and to `done`, so time to first word is measured from the
  user's side.
- Users see a short reference on failures: the assistant's error message and the error boundary show the first
  8 characters of the trace id ("Reference: 3f1c9a2e"), which support can search for.
- Done when: a thrown render error shows the fallback, reaches Grafana, and its trace links to the API call that
  preceded it.

### PR 6 — Production setup and runbook

- Create the Grafana Cloud stack (EU), API tokens for OTLP and for dashboard upload, the Faro app; Vercel env
  vars for both projects. Steps written down so the stack can be recreated.
- Turn on the alert contact point (email).
- `docs/runbooks/observability.md`:
  - From a user report with a reference to the trace, its logs and the user's other recent traces.
  - From an alert to the failing route, release (`service.version`) and dependency.
  - Checking cost and token spend; what to do when a free-tier limit is near (sampling ratio env var).
  - The health-data rules and how to check a new span or log against them.
- Done when: a deliberate production failure is found from its reference in under five minutes by following the
  runbook.

## Out of scope

- Storing conversation content anywhere, including in traces or logs for debugging.
- Session replay (records what users type and see).
- A production OTel collector (decision 7) and tail sampling.
- Profiling (continuous CPU/memory profiles).
- Evals in CI; they can later emit traces to the same backend, but scheduling them is a separate plan.

## Risks

- **ESM instrumentation order.** If an instrumented module loads before the hook, it is silently not traced.
  PR 1 adds a test that a Postgres query and an Express request produce spans.
- **Cold starts.** The SDK adds start-up time on Vercel. Measure before and after in PR 1; keep to individual
  instrumentations and the proto exporters.
- **Lost telemetry on freeze.** Covered by `waitUntil` flushing; verify in a preview deployment.
- **Health data leaking through a new attribute.** The redaction processor is an allow-list and has tests; every
  PR that adds spans or logs checks them against the health-data rules.
- **Free-tier limits.** A traffic spike could pass ingest limits. A head-sampling ratio env var
  (`OTEL_TRACES_SAMPLER_ARG`) lowers volume without a deploy. Head sampling decides at the start of a request,
  so it also drops some error traces; keeping every error trace needs tail sampling in a collector
  (decision 7). Error logs and metrics are not sampled, so errors stay visible either way.

## Done when

- A user's reference finds the whole request across browser, API, database and model in one trace.
- Every log line carries a trace id; there is no `console.*` in `apps/server/src`.
- Dashboards and alerts live in the repo and are in use.
- The redaction tests pass and no span, log or metric contains health data.
- `pnpm verify` passes, the roadmap entry is ticked and this plan's status updated.
