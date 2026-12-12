# AI Hub — Unified AI Platform

One intelligent assistant across **Ollama (local), OpenAI (ChatGPT), Anthropic (Claude), Google (Gemini), DeepSeek, Groq, OpenRouter, GitHub Models, Mistral and any OpenAI-compatible provider** — with multi-account support, smart routing, automatic fallback, multi-model reasoning, independent evaluation, web verification, and answer synthesis. Built free-first: **Zero Cost mode (on by default) blocks every paid provider** so the platform runs entirely on local models and genuinely free tiers.

## Features

### Four modes
1. **CHAT** — the everyday assistant (Fast / Max Accuracy / manual model, web search, voice, agents' prompts, Library, export).
2. **RESEARCH** (`/research`) — fast internet research: multiple queries, webpage reading, deduplicated sources, claim extraction and a cited report.
3. **SUPERDEEP** (`/research`, SUPERDEEP tab) — maximum-depth multi-phase research: planning → multi-round searching → source reading → claim verification with cross-domain checks → additional research rounds → a comprehensive cited report (executive summary, findings, contradictions, uncertainties, source list). Live progress panel shows every query, discovered source, opened/failed page and verified claim — all real, never fabricated. Configurable depth (1–5 rounds), per-request timeouts, cancellation, and persisted checkpoints (plan, sources, findings, report) per run.
4. **AGENT** (`/agent`) — an autonomous task executor: it plans steps (via the best available model), then executes tools — `search_web`, `read_page`, `list_files`, `read_file`, and (with permission) `write_file`, `delete_file`, `run_command` inside a **sandboxed project workspace**. Three permission levels: read-only, ask-before-change, authorized-in-workspace. Destructive actions (delete, commands) always require per-action confirmation; commands are allowlisted (`npm test`, `npm run lint`, `node`, `python3`, …) and run only inside the workspace with a timeout. Live plan/step/log panels show exactly what ran; running tasks can be cancelled.

### Projects (`/projects`)
- Create projects with descriptions; each gets its own file workspace (`AIHUB_WORKSPACE` directory, gitignored)
- Create, view, edit and delete project files; link conversations (DB relation) and run agents inside a project's workspace
- Agent file access is strictly path-contained — path traversal is rejected (verified by test)

### Anonymous & authenticated usage
- **Anonymous mode** — open AI Hub and chat immediately: no registration, no email, no API keys, no payment. Keyless providers (local Ollama) answer, and web research runs through anonymous Wikipedia search (official public API). A single Settings choice ("Provider access") switches between **Anonymous mode**, **My connected providers** (only your own API-key accounts), and **Automatic** (both, with fallback) — Automatic is the default and never requires an account.
- **Never silently paid** — in every mode, Zero Cost protection (below) applies; anonymous usage can only reach keyless free providers, and manual selection of a keyed or paid provider in Anonymous mode is rejected with an explanation.

### Free-first & Ollama (local AI)
- **Zero Cost mode** — enabled by default in Settings. When on, paid providers (OpenAI, Anthropic, DeepSeek, trial-credit platforms) are excluded from routing *and* manual selection is rejected with a clear explanation. No request can ever reach a paid API, and no fallback can silently switch to one. Trial-credit providers (e.g. Cerebras) are treated as paid because their credits expire and a payment method may be charged.
- **Tier transparency** — every provider is labeled Free / Trial credits / Paid, with a note on its actual quota model and the date the tier was verified against official documentation.
- **Ollama integration** — connect a local Ollama install (no API key, works offline): installed models with on-disk size and estimated RAM (~1.2 × model size), your hardware summary, per-model hardware-fit recommendations, model suggestions, and one-click model download with live progress (`ollama pull` streaming). Ollama models participate in Fast mode, Max Accuracy mode and fallback like any cloud provider — with $0 cost.
- **Free search for verification** — Tavily or Brave Search free tiers power the Web search toggle and claim verification. With no key configured, verification falls back to **anonymous Wikipedia search** (official MediaWiki API, no key, no cost); the verification note always states which search provider ran, so keyed and anonymous verification are clearly distinguishable.

### Advanced internet search
- Anonymous multi-provider search — **Wikipedia/MediaWiki** (search + page extracts), **Stack Exchange**, **arXiv**, and **Hacker News** (all official keyless APIs) merged with deduplication — plus keyed Tavily/Brave, with **multi-query searches**, **webpage fetching and text extraction** (title, publication-date detection, 1.5 MB/15 s limits), **result deduplication**, **10-minute caches** for pages and searches, per-query delays (rate limiting), automatic fallback (keyed → anonymous), and graceful per-provider failure handling.

### Additional capabilities
- **Conversation export** — download any conversation as Markdown, plain text, or a dependency-free generated PDF (`/api/chats/[id]/export?format=md|txt|pdf`); the chat header has an export button.
- **Research history** — every research/superdeep run is persisted with status, plan, sources, findings and report, and can be reopened from the research page.
- **Agent task history** — agent tasks persist goal, permission, plan, execution log and result.

### Providers & accounts
- **Multi-account per provider** — connect any number of independently configured accounts per provider (e.g. three OpenAI keys), each with its own name, priority, enable/disable state, base-URL override, and independent usage tracking.
- **Custom OpenAI-compatible providers** — add any service exposing `/chat/completions` (Groq, OpenRouter, GitHub Models, Ollama, vLLM, …) with a name and base URL.
- **Free-tier catalog** — a curated, documentation-verified catalog of providers with free access (Groq, OpenRouter free models, GitHub Models, Mistral La Plateforme, Google AI Studio) clearly labeled **recurring free tier** vs **trial credits only** (Cerebras is listed as trial-credits so it is not mistaken for a standing quota). Tier details change — always confirm on the provider's own docs.
- **Model auto-discovery** — fetch each account's available models via the standard `/models` endpoint; the catalog refreshes automatically at least every 12 hours and on demand.
- **Connection testing** per account.
- **OAuth note**: consumer subscriptions (ChatGPT Plus, Claude Pro, Gemini Advanced) do **not** grant API access, and none of the four built-in providers currently offers an OAuth flow that issues inference API credentials to third-party apps. AI Hub therefore uses API-key authentication — the only legitimate, provider-supported method for this use case. Keys are encrypted at rest (AES-256-GCM) and never leave the server.

### Two operating modes
- **⚡ Fast** — one request, the best single model, automatic fallback. Minimal latency and cost.
- **🎯 Max Accuracy** — every connected, available, enabled model participates (up to a configurable ensemble cap, default 6): independent answers in parallel, a separate judge model evaluates accuracy/completeness/clarity and flags disagreements and unverifiable claims, key claims are verified against live web sources (when a search key is configured), and a final answer is synthesized with citations and explicit uncertainty.

### Routing & reliability
- Requests are classified (coding / math / reasoning / creative / research / current / general + complexity) and matched against model strengths, priorities, cost, and account health.
- **Automatic fallback** on 401/429/5xx/network errors; retry rounds with exponential backoff; each account is tried at most once per request.
- **Per-account circuit breaker** — 3 failures within 5 minutes opens the account for 60 seconds (resettable manually); unavailable accounts are not called again until cooldown expires.
- Provider-reported rate-limit headers (e.g. OpenAI-compatible `x-ratelimit-remaining-*`) are captured and shown in the dashboard when a provider exposes them — never fabricated otherwise.

### Transparency
- Every assistant answer carries a model badge (routing reason on click), token counts, estimated cost, and latency.
- Max Accuracy answers include an expandable **analysis panel**: participating models and their individual answers, judge scores and disagreements, verification sources with links, skipped models with reasons, and why the final answer was chosen.
- The **Usage & Stats dashboard** shows per-account requests, tokens, estimated costs, failures, rate-limit events, availability, recent request history, and totals.
- The accounts page shows catalog/registered/connected provider counts and the available-model total.

### Chat interface
- Multiple conversations with history, **search** and **rename**, markdown + syntax-highlighted code, tables, streaming responses with live status, copy, regenerate, stop, model override, **agents** (reusable personas with their own system prompt, selectable per conversation), **file attachment** (text files inlined as context), **web search toggle**, **voice input** (browser Web Speech API in Chromium browsers; the button hides where unsupported), suggested prompts on the welcome screen, **Library** (star any answer with ☆ Save and find it later), dark/light mode, responsive layout.

### Pages
- **Chat** (`/`) — Le Chat-inspired workspace: sidebar with New Chat, Search, Models, Agents, Library, Providers, Usage & Limits, Settings; profile and theme at the bottom; large composer with mode switch, model selector, attach, web search and voice buttons.
- **Models** (`/models`) — Ollama management (installed models, hardware fit, download with progress) plus the full provider/model catalog with tier badges and verification dates.
- **Agents** (`/agents`) — create, edit and delete agents (name + system prompt).
- **Library** (`/library`) — saved (starred) answers.
- **Settings** (`/settings`) — Zero Cost mode toggle, web-search key configuration (encrypted at rest), Max Accuracy participant cap, theme.
- **Providers** (`/providers`) — accounts, priorities, keys, connection tests, custom providers.
- **Usage & Limits** (`/stats`) — requests, tokens, estimated costs, failures, rate-limit events, provider-reported quotas (never fabricated), Zero Cost status.

### Verification (fact-checking)
- Configure a **Tavily** or **Brave Search** API key in Accounts → Web verification. Max Accuracy then retrieves live sources and cites them inline. Without a key, AI Hub **explicitly states that claims were not externally verified**. Sources are only the ones actually returned by the search API — invented citations are prohibited by the synthesis prompt, and unresolvable disagreements are presented as such.

## Getting started

```bash
npm install
npx prisma db push      # creates the SQLite database in prisma/db/
npm run dev             # http://localhost:3000
```

1. **Zero Cost mode is on by default** — the app works immediately with a local [Ollama](https://ollama.com) install and no API keys at all (`ollama serve`, then add the Ollama account on the Providers page).
2. To add free-tier cloud providers, open **Providers**, create an account with a free API key (Groq, OpenRouter `:free` models, GitHub Models, Google AI Studio, Mistral).
3. Optionally configure a free Tavily or Brave Search key in **Settings** for web verification.
4. Chat. Switch to **Max Accuracy** for important questions; every connected free model participates.

### Configuration

Copy `.env.example` to `.env` to set `AIHUB_SECRET` (encryption key for stored credentials). If unset, a random secret is generated locally. **Set a stable secret when deploying**, or stored keys cannot be decrypted.

## Architecture

```
src/lib/
  providers/   adapters (OpenAI-compatible, Anthropic, Gemini) + registry + catalog + types
  router.ts    classification, per-account scoring, fallback + backoff, circuit breaker
  orchestrator.ts  Fast & Max Accuracy pipelines (ensemble → judge → verify → synthesize)
  prompts.ts   judge / synthesis / research-query prompts
  research.ts  Tavily & Brave web-search adapters
  discovery.ts model auto-discovery across all accounts
  settings.ts  search config, ensemble cap, discovery timestamp
  crypto.ts    AES-256-GCM credential vault
```

**Adding a provider:** implement the `ProviderAdapter` interface (stream + optional listModels) and add a `ProviderDef` to the registry — or, for OpenAI-compatible services, just add a custom provider in the UI.

## Zero-setup behavior

- **Ollama auto-provisioning**: on first request the app creates the local Ollama provider's account automatically and imports your installed models (`ollama pull` a model and it appears; the check is TTL-cached, so new models show up within about a minute). No registration, API key, or manual setup is needed to chat.
- **On-demand model discovery**: if a connected account has no models yet (e.g. discovery was interrupted), the router retries discovery automatically before reporting an error.
- **Specific errors, not dead ends**: when no model is available the API explains exactly why — no accounts configured (with Ollama setup steps), accounts blocked by Zero Cost mode, connected accounts with no discovered models, accounts cooling down after failures, or scope filtering (e.g. "My connected providers" excludes keyless Ollama). When every attempt failed on an unreachable local Ollama server, the error includes install/start instructions.
- **Authentication types** are labeled per provider in the UI: `Local` (Ollama — no credentials) vs `API key` (encrypted at rest; consumer subscriptions and OAuth sign-in do not grant access to these providers' inference APIs — this is a provider-side limitation, stated on each provider card).

## Connecting accounts

- **Save & test**: every account is connection-tested as it is saved; a failed test returns the provider's exact error and the account is **not** stored. Saved accounts are re-tested automatically and models are imported immediately.
- **Connection test button** works for every account type — keyed, keyless custom servers, and local Ollama — and reports specifics (invalid key 401, unreachable local server, rate limit 429).
- **Keyless OpenAI-compatible servers** (LM Studio, llama.cpp, vLLM, text-generation-webui…) are supported: add a custom provider with a base URL and save the account with an empty API key; models are discovered automatically when the server exposes `/models`. No `Authorization` header is sent for keyless accounts.
- **OAuth**: intentionally not shown as an option — none of the integrated providers (OpenAI, Google AI Studio, Anthropic, DeepSeek) officially supports OAuth for third-party inference API access. The plumbing (`oauthSupported` per provider) exists so a provider can be added later without UI changes; OAuth will only ever be displayed for providers that officially support it.
- Multiple accounts per provider, priorities, enable/disable, key rotation (edit), circuit reset and removal are unchanged.

## Known limitations

- **OAuth**: not available for these providers' inference APIs (see note above); API keys only. Agent workspaces never touch browser cookies or session tokens.
- **Anonymous AI providers**: no major commercial LLM API offers keyless inference, so anonymous mode is limited to genuinely keyless options — local Ollama models. No unofficial "free endpoint" lists are used, and AI Hub never claims anonymous access to a provider that actually requires authentication.
- **Anonymous search** fans out over four officially documented, keyless APIs — Wikipedia/MediaWiki, Stack Exchange, arXiv, and Hacker News (Algolia) — and merges results with deduplication; each provider can fail without breaking the others. It is still not a general web index, so connect a free Tavily or Brave key for full-web coverage.
- **Voice input** uses the browser's Web Speech API (Chromium browsers, requires the browser's own speech service; no server-side speech processing).
- **Ollama model pulls** stream progress from your local Ollama server; download speed and disk usage depend entirely on your machine.
- **Multimodal**: chat is text-only in this version; file attachments are text files inlined as context.
- **Quotas**: most providers do not expose remaining quota via API; AI Hub tracks actual usage itself and surfaces provider-reported numbers only when headers are present.
- **Free-tier figures** in the catalog are indicative and verified at writing time (per-entry `verifiedAt` dates); they change frequently and are never treated as guaranteed.
- **SUPERDEEP resume**: every round is checkpointed to the database (plan, discovered sources, opened pages with extracted text, extracted claims, completed-round count). An interrupted or errored run can be resumed from the Research page (`▶ Resume`) and continues from its last completed round instead of restarting; work within an in-flight round that had not yet been checkpointed is redone.
- **Research/agent quality**: planning, claim extraction and report writing run through the router's selected model with deterministic fallbacks (clearly labeled in the report when a model is unavailable); report depth depends on the models you have available.
- **Agent scope**: server-side tools only — workspace-sandboxed file operations, a strictly allowlisted command runner (no shell ever invoked: commands are tokenized, shell metacharacters are rejected, `cat`/`node`/`python3` arguments must stay inside the workspace), and SSRF-guarded web access (private ranges, IPv6 locals, CGNAT and DNS-resolved private addresses are blocked; redirects are re-validated on every hop). It executes a plan → tools → summary pipeline, not long interactive shell sessions.
- **Parallel execution**: ensemble answers are collected concurrently per model but the pipeline awaits each before judging; heavy parallelism is bounded by the ensemble cap.
- **No cost guarantee**: Zero Cost mode blocks known paid providers, but ultimate responsibility for provider terms and billing stays with the account owner — verify tier status on each provider's official docs.

## Scope

Routing uses only legitimate API access — your own keys, your own quotas, official endpoints. Accounts are never rotated to evade provider-enforced restrictions; when a limit is hit, traffic legitimately moves to another configured account or provider.
