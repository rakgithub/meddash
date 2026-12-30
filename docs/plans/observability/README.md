# Plan — Observability with OpenTelemetry

Status: PR 1 in progress (drafted 2026-12-09, revised 2026-12-30 after a review against the code).
Roadmap entry: [Track — Observability (OpenTelemetry)](../../PLAN.md#track--observability-opentelemetry).
Builds on: [Symptom assistant backend](../symptom-assistant-backend/README.md) (its "Tracing", "Usage dashboard"
and "Evals in CI" ideas).

## Goal

When something goes wrong, find out what and where in minutes, from one id:

- **One trace per user action**, from the click in the browser through Vercel, Express, Postgres and every
  Anthropic and Groq call, with timings. The trace id is the id users and support quote.
- **Logs linked to traces:** every log line written during a request carries `trace_id` and `span_id`, so a log
  line opens its trace and a trace shows its logs. The one exception is the red-flag count (decision 6).
- **Dashboards and alerts:** latency and errors per route, assistant outcomes, tokens and cost, so problems are
  seen before a user reports them.
- **Browser errors and real-user timings,** in the same traces.
- **No health data in telemetry.** Symptoms, messages, case files, recordings, transcripts, search text and model
  text are never in a span, log or metric. This is enforced in code and tested, not left to convention.
- **Vendor-neutral:** OpenTelemetry (OTel) on the server and OTLP to the backend, so the backend can change
  without touching the app.

## Current state

| What                  | Today                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Request correlation   | None: nothing ties a log line or an error response to a request                                                                                     |
| Unexpected errors     | `console.error(err)` in `errorHandler.ts` and the assistant controller. **Can leak health data** (below)                                            |
| Expected errors (4xx) | Not logged: 400, 401, 404, 409 and 429 leave no trace on the server                                                                                 |
| Requests              | No request log: no method, route, status or duration                                                                                                |
| Assistant turns       | One stdout JSON line per turn (`logTurnToStdout`): model, tokens, cache, tool rounds, duration, stop reason. No outcome, no line for red-flag turns |
| Voice input           | Three `console.error` calls in `transcription.service.ts`, status or error name only; no timings                                                    |
| Database              | Pool errors logged; no query timings                                                                                                                |
| Browser               | `console.error` in the user's own console only; no error boundary, so a render error is a blank page                                                |
| Metrics, alerts       | None                                                                                                                                                |
| Where logs go         | Vercel function logs (stdout), searchable only by text and time                                                                                     |
| Evals                 | Traced to Langfuse with their own global `NodeSDK` (`evals/assistant/langfuse.ts`); synthetic cases only                                            |

**The leak:** when a query fails, Drizzle throws a `DrizzleQueryError` whose message is
`Failed query: <sql>\nparams: <values>`. Its message and stack therefore hold the real parameter values, such as
the user's search text or email, and both `console.error(err)` calls print them to the Vercel logs. PR 1 fixes it.

The API runs as Vercel serverless functions in `fra1`; the web app is a Vite SPA on Vercel that rewrites `/api/*`
to the API project, so browser calls to the API are same-origin. OpenSearch is only used by the reindex script so
far, so it has no request spans yet.

## Cost constraint: free tiers

MedDash is a hobby demo that runs at $0 (see the [search plan](../opensearch-search/README.md#cost-constraint-everything-on-free-tiers)).

| Piece             | Free option                                 | What to check at the start of PR 2                        |
| ----------------- | ------------------------------------------- | --------------------------------------------------------- |
| Traces, logs      | Grafana Cloud free tier (Tempo, Loki)       | Monthly ingest limits, retention, OTLP endpoint region    |
| Browser           | Grafana Cloud Frontend Observability (Faro) | Included in the free tier, session limits, IP handling    |
| Alerts            | Grafana Cloud alerting                      | Log-based rules and email contact points on the free tier |
| Local development | `grafana/otel-lgtm` image in Docker Compose | Nothing: collector, Tempo, Loki and Grafana in one box    |

## Decisions to make first

1. **New dependencies (need approval).** Server: `@opentelemetry/api`, `@opentelemetry/sdk-node` (today a dev
   dependency for the evals), `@opentelemetry/resources`, `@opentelemetry/semantic-conventions`, the OTLP exporters
   for traces and logs (`@opentelemetry/exporter-*-otlp-proto`), the instrumentations for `http`, `express`, `pg`,
   `undici` and `pino` (one package each, not `auto-instrumentations-node`, to keep cold starts small), `pino`, and
   `@vercel/functions` (`waitUntil`). Web: `@grafana/faro-web-sdk` and `@grafana/faro-web-tracing`.
   The lockfile already holds `@opentelemetry/api` 1.9.1 and 1.10.0. An API newer than the registered one silently
   becomes a no-op, so the server must use the same version as the SDK.
2. **Backend: Grafana Cloud.** Native OTLP, frontend observability, dashboards and alerts as code, an EU region
   and a free tier. Alternatives with OTLP: Honeycomb (best trace exploration, logs weaker), Datadog (no useful
   free tier), Axiom. The server only speaks OTLP, so this is reversible.
3. **Browser telemetry: Faro, not the plain OTel web SDK.** Faro is Grafana's browser SDK: errors, Web Vitals,
   sessions and `fetch` tracing with `traceparent`, sent to an ingest endpoint whose key is meant to be public. The
   plain OTel web SDK would need our own `/api` proxy to keep the OTLP token secret. If decision 2 changes, switch
   to the plain web SDK.
4. **The trace id is the request id.** No separate request id: every response carries the W3C trace id
   (32 hex characters) in an `X-Request-Id` header and every error body in `error.requestId` (an additive API
   contract change: schema, OpenAPI and web types together). Incoming `traceparent` is accepted: the propagator
   only accepts the strict hex format, so a caller can't put free text into logs.
5. **Errors go to traces and logs, not a separate tracker.** Unexpected errors are recorded in sanitised form
   (PR 1) on the active span and logged once; browser errors go through Faro. A separate tracker (Sentry) is not
   needed while one backend shows errors, traces and logs together.
6. **No user id in telemetry, and red flags are only counted.** A trace that ties a user to an assistant turn, and
   above all to a `red_flag` outcome, is health data about that person; hashing the id doesn't change that. The
   quoted reference is the way from a user to a trace. A red-flag turn is counted by a log line with no trace id,
   and its span carries no outcome. The cost: support can't look up a user's traces without a reference.
7. **Metrics are derived in the backend, not exported by the app.** Serverless instances are short-lived and
   freeze between requests, so in-process counters, periodic exports and pool gauges are unreliable. One log line
   per request and per assistant turn carries the numbers; dashboards and alerts query those lines (LogQL) and
   traces (TraceQL).
8. **Every request is sampled** (`AlwaysOnSampler`, also when an incoming `traceparent` says "not sampled").
   Traffic is small, and a sampled-out request would give the user a reference with no trace behind it. Revisit
   only if ingest nears the free limit.
9. **No collector in production for now.** There is no always-on host on the free tiers, so the app exports
   straight to Grafana Cloud and the redaction runs in the app. Locally the `otel-lgtm` image includes a collector.
10. **Error boundary: a class component or `react-error-boundary`.** `apps/web/CLAUDE.md` asks for function
    components only, and React has no hook for this (see
    [`FUTURE-IMPROVEMENTS.md`](../../FUTURE-IMPROVEMENTS.md#error-boundary-around-the-routes)). Recommended: one
    small class with a comment saying why, so there is no new dependency.

## Architecture

```
Browser (Faro: errors, Web Vitals, fetch spans)
   │  traceparent on /api/* (same origin)
   ▼
Vercel rewrite ──► Express on Vercel functions
                     ├─ http/express spans (route, status, duration)
                     ├─ pg spans (statement with $n placeholders, no values)
                     ├─ undici spans (Anthropic, Groq)
                     ├─ assistant spans (GenAI conventions, no content)
                     ├─ pino logs with trace_id / span_id
                     └─ allow-list in front of both exporters ──► OTLP ──► Grafana Cloud
                                                                    (Tempo, Loki, alerts)
```

When search moves to OpenSearch, its client uses Node's `http`, so the `http` instrumentation covers it.

### Health-data rules

The allow-lists enforce these rules and their tests check them. Anything not listed is dropped, not passed
through.

| Source              | Kept                                                                    | Never kept                                                      |
| ------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| HTTP server spans   | Method, route template (`/products/:id`), status, duration              | Raw path, query string (`/search?q=headache`), body, cookies    |
| HTTP client spans   | Host, method, status, duration                                          | URL query, request and response bodies                          |
| Postgres spans      | Statement with `$1` placeholders, operation, table, duration            | Parameter values (`enhancedDatabaseReporting` off)              |
| Assistant spans     | Model, token counts, tool names, counts, outcome other than `red_flag`  | Prompts, messages, case file, tool inputs and results           |
| Voice transcription | Provider, model, status, duration, audio size                           | Recording, transcript, provider error body                      |
| Errors (all spans)  | Error name, Postgres error code, stack frames                           | Error message, `cause` message, span status message             |
| Logs                | Fixed message text, level, ids, route template, numbers, error as above | Request bodies, `err.message`, `err.details`, raw paths         |
| Browser (Faro)      | Route template, Web Vitals, error name and stack frames, fetch spans    | Input values, query strings (`?q=`, `?ask=`), messages, console |
| Everywhere          | Trace id, Faro session id                                               | User id, email, name                                            |

## PRs

### PR 1 — Safe error logging

Fixes the leak above on its own, before any telemetry and with no new dependency.

- `src/errors/describeError.ts`: turns an unknown error into `{ name, code?, frames }`. `code` is the Postgres
  or system code (`ECONNREFUSED`), also when it sits on `cause`. The message is left out because Drizzle's
  and Postgres's messages can hold values. `stack` repeats the message, so only what follows it is kept.
- Used by `errorHandler`, the assistant controller, the DB pool listener and the shutdown handler instead of
  logging the error itself.
- Tests: a `DrizzleQueryError` with health text in its parameters, including multi-line text that looks like a
  stack frame, leaves none of it in the output.
- Done when: a failed search query logs its error name, code and frames, and no search text.

### PR 2 — Grafana stack, server traces and the trace id

**First, a spike on a Vercel preview.** `src/index.mts` is both the local and the Vercel entry, and Vercel only
accepts an entry that imports `express` itself. A static import loads Express before the
`import-in-the-middle` hook is registered, so it may silently go untraced. Try, in this order:

1. Loading `instrumentation` with `NODE_OPTIONS=--import`, if Vercel's runtime allows it.
2. Keeping the static `express` import for Vercel and loading the app with a dynamic `import()` after the hook.
3. If neither works: our own request middleware and small span wrappers around the pool and `fetch`.

Write the result here before building the rest. Then:

- Create the Grafana Cloud stack (EU), an OTLP token and the Vercel env vars for the API, with the steps written
  down in `docs/runbooks/observability.md` so the stack can be recreated.
- `src/instrumentation.ts`: `NodeSDK` with resource attributes (`service.name=meddash-api`, `service.version` =
  git SHA from `VERCEL_GIT_COMMIT_SHA`, `deployment.environment.name`), the chosen instrumentations, and the
  standard `OTEL_EXPORTER_OTLP_*` env vars.
- With no endpoint set (tests, CI, local without Docker), pass empty processor lists explicitly: `NodeSDK` falls
  back to an OTLP exporter when nothing is configured. Trace ids still exist, so `X-Request-Id` works everywhere.
- An allow-list wrapper around the trace exporter applies the health-data rules to attributes, events and status
  messages. It covers exceptions recorded by the instrumentations themselves, which use the raw message. Unit tests
  feed it spans with health text in each of those places and assert none survives.
- Flushing on Vercel: a `BatchSpanProcessor`, flushed after each response with `waitUntil` from
  `@vercel/functions`, including assistant streams the user stopped.
- `middleware/requestId.ts` puts the active trace id in the `X-Request-Id` header, and `errorHandler` and the
  assistant's `event: error` add it as `requestId` (decision 4); `ErrorResponse` in OpenAPI documents it.
- Unexpected errors: the output of `describeError` as an exception event, and status `ERROR`, on the request span.
- Tests: Supertest uses `createApp()`, which doesn't load the instrumentation, so the Vitest setup registers an
  in-memory tracer provider and the route tests open a request span. They check that the header and the body id
  match. A separate test starts the real entry and asserts Express and Postgres spans.
- `docker-compose.yml`: an `otel-lgtm` service under an `observability` profile; README: how to see local traces.
- Measure cold starts before and after on the preview, and write the numbers here.
- Done when: a request to a preview deployment shows one trace with Express, Postgres and Anthropic spans in
  Grafana Cloud, and the redaction tests pass.

### PR 3 — Structured logs linked to traces

- `pino` as the server logger (`src/lib/logger.ts`), JSON to stdout and OTLP logs export; the pino instrumentation
  adds `trace_id` and `span_id`.
- An allow-list of log fields, applied before both stdout and the OTLP export, since logs don't pass through the
  span exporter. Unknown fields are dropped. Tests feed it health text under unexpected keys.
- One line per request: method, route template, status, duration.
- Flush logs with the spans in `waitUntil`.
- Replace every `console.*` in the server's request path (error handler, assistant controller, transcription
  service, DB pool, startup) and make the lint rule an error there. Scripts (seed, catalogue, reindex, evals) keep
  plain console output.
- Expected errors: `warn` for 401, 403, 409 and 429, `info` for 400 and 404, without the message or `details`
  (validation messages can echo input, and the 404 message holds the raw path).
- Done when: a 429 and a 500 each produce one error line that opens its trace in Grafana.

### PR 4 — Assistant and voice instrumentation

- Manual spans in `runTurn` and `runCompare`, following the OTel GenAI semantic conventions:
  - `chat <model>` per model call: `gen_ai.operation.name`, `gen_ai.provider.name=anthropic`,
    `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, cache read/write tokens,
    `gen_ai.response.finish_reasons`.
  - `execute_tool <name>` per tool call: tool name, duration, error flag, result counts (products found, shown,
    ruled out). No tool input or output.
  - A parent `assistant.turn` or `assistant.compare` span: `meddash.assistant.outcome` (`answered`,
    `asked_question`, `products`, `refusal`, `error`, `aborted`), tool rounds, history length, products shown.
- Red flags: no outcome on the span, and one `assistant_red_flag` log line written outside the request's context, so
  it has no trace id (decision 6).
- Content capture stays off; no community LLM auto-instrumentation (they can record prompts).
- One log line per turn replaces `logTurnToStdout` and `logCompareToStdout`: outcome, tokens, tool rounds,
  duration, time to first part, and cost in USD from the prices in `evals/assistant/cost.ts` (moved to
  `src/services/assistant/` so both use one table). A model without a price logs no cost and a warning.
- The evals already record each model call as a Langfuse generation. Keep the new spans out of that exporter with
  its `shouldExportSpan` option, or tokens and cost are likely counted twice.
- Voice: a span around the Groq call with the fields in the health-data rules.
- Rate-limit decisions as span attributes (`meddash.rate_limit.allowed`, retry-after).
- Done when: one trace shows a full turn with its model rounds and tool calls, tests cover each outcome, and a test
  asserts that a red-flag turn leaves no outcome on its span and no trace id on its log line.

### PR 5 — Browser: Faro, error boundary and the reference for users

- Create the Faro app in the Grafana stack; Vercel env var for the web project.
- Faro in `apps/web/src/lib/telemetry.ts`, started in `main.tsx` only when `VITE_FARO_URL` is set: errors, Web
  Vitals, route changes, and `fetch` tracing that adds `traceparent` to `/api/*` requests, so traces start at the
  click. Console capture off.
- A `beforeSend` hook applies the browser rules to every item, not only fetch spans: Faro attaches the page URL to
  each one, and `/shop?q=` and `/?ask=` can hold symptoms. Tests feed it both URLs and an error message with health
  text.
- React 19 root error options (`onUncaughtError`, `onCaughtError`) report to Faro; an error boundary around the
  routes (decision 10; the item in `FUTURE-IMPROVEMENTS.md` moves here).
- Assistant SSE: a span from send to the first part and to `done`, so time to first word is measured from the
  user's side.
- Users see a reference on failures: the assistant's error message and the error boundary show the full trace id
  with a copy button. A shortened id would need a search over a time range instead of a direct lookup. The boundary
  shows the id of the last API call, if there was one.
- Done when: a thrown render error shows the fallback and reaches Grafana, and its reference opens the API call
  that preceded it.

### PR 6 — Dashboards, alerts and runbook

- Dashboards as code in `observability/dashboards/*.json`: API overview (requests, errors, p50/p95 by route),
  assistant (turns by outcome, red-flag count, tokens, cost per day, tool rounds, p95 time to first part), database
  (slowest statements, connection timeouts). A script uploads them with the Grafana API.
- Alert rules as code in `observability/alerts/`, on counts rather than percentages, because at this traffic one
  failure can be 100% of a window:
  - 3 or more 5xx responses in 10 minutes.
  - 3 or more assistant turns ending in `error` in 15 minutes.
  - Model cost today over the daily budget.
  - Any Postgres connection timeout.
- Turn on the email contact point.
- Finish `docs/runbooks/observability.md`:
  - From a user's reference to the trace, its logs and the other traces of the same browser session.
  - From an alert to the failing route, release (`service.version`) and dependency.
  - Checking cost and token spend; what to do when a free-tier limit is near.
  - The health-data rules and how to check a new span or log against them.
- Done when: the dashboards load from the repo, each alert fires once against a staged failure, and a deliberate
  production failure is found from its reference in under five minutes by following the runbook.

## Out of scope

- Storing conversation content anywhere, including in traces or logs for debugging.
- Looking up a user's traces by user id (decision 6).
- SLOs and percentage-based alerts, until there is enough traffic for them to mean something.
- Session replay (records what users type and see).
- A production OTel collector and tail sampling (decision 9).
- Profiling (continuous CPU/memory profiles).
- Evals in CI; scheduling them is a separate plan.

## Risks

- **Instrumentation order on Vercel.** The biggest unknown, so PR 2 starts with it and has a fallback.
- **Cold starts.** The SDK adds start-up time on Vercel. Measured in PR 2; keep to individual instrumentations.
- **Lost telemetry on freeze.** Covered by `waitUntil` flushing; verified on a preview deployment in PR 2.
- **Health data leaking through a new field.** Both exporters use allow-lists with tests; every PR that adds spans
  or logs checks them against the health-data rules.
- **Less detail in errors.** Leaving out messages makes some failures harder to diagnose. Name, code, frames and
  the trace usually suffice; a known-safe message can be added to the allow-list case by case.
- **Free-tier limits.** A traffic spike could pass ingest limits. Lowering volume means adding a sampler and
  redeploying: Vercel env var changes only apply to new deployments.

## Done when

- A user's reference finds the whole request across browser, API, database and model in one trace.
- Every log line written during a request carries a trace id, except the red-flag count; there is no `console.*`
  in the server's request path.
- Dashboards and alerts live in the repo and are in use.
- The redaction tests pass and no span or log contains health data or a user id.
- `pnpm verify` passes, the roadmap entry is ticked and this plan's status updated.
