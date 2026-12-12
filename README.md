# AI Hub — Unified AI Platform

One intelligent assistant across **OpenAI (ChatGPT), Anthropic (Claude), Google (Gemini), DeepSeek, and any OpenAI-compatible provider** — with multi-account support, smart routing, automatic fallback, multi-model reasoning, independent evaluation, web verification, and answer synthesis.

## Features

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
- Multiple conversations with history and **search**, markdown + syntax-highlighted code, streaming responses with live status ("Collecting an independent answer from…"), copy, regenerate, stop, model override, file attachment (text files inlined as context), dark/light mode, responsive layout.

### Verification (fact-checking)
- Configure a **Tavily** or **Brave Search** API key in Accounts → Web verification. Max Accuracy then retrieves live sources and cites them inline. Without a key, AI Hub **explicitly states that claims were not externally verified**. Sources are only the ones actually returned by the search API — invented citations are prohibited by the synthesis prompt, and unresolvable disagreements are presented as such.

## Getting started

```bash
npm install
npx prisma db push      # creates the SQLite database in prisma/db/
npm run dev             # http://localhost:3000
```

1. Open **Accounts**, add at least one account (built-in provider or a catalog/custom provider).
2. Optionally configure a search key for fact verification.
3. Chat. Switch to **Max Accuracy** for important questions.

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

## Known limitations

- **OAuth**: not available for these providers' inference APIs (see note above); API keys only.
- **Multimodal**: chat is text-only in this version; file attachments are text files inlined as context.
- **Quotas**: most providers do not expose remaining quota via API; AI Hub tracks actual usage itself and surfaces provider-reported numbers only when headers are present.
- **Free-tier figures** in the catalog are indicative and verified at writing time; they change frequently and are never treated as guaranteed.
- **Parallel execution**: ensemble answers are collected concurrently per model but the pipeline awaits each before judging; heavy parallelism is bounded by the ensemble cap.

## Scope

Routing uses only legitimate API access — your own keys, your own quotas, official endpoints. Accounts are never rotated to evade provider-enforced restrictions; when a limit is hit, traffic legitimately moves to another configured account or provider.
