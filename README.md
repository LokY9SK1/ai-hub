# AI Hub — Unified AI Assistant

One intelligent assistant across **OpenAI (ChatGPT), Anthropic (Claude), Google (Gemini), DeepSeek**, and other API-accessible providers — with smart routing, automatic fallback, and full transparency about which model answered and why.

## Features

- **Multiple providers, one chat** — connect any number of providers with your own API keys; enable/disable providers and individual models per provider.
- **Intelligent model selection** — every request is classified (coding, math, reasoning, research, general) and routed to the best available model based on strengths, priority, cost, and provider health.
- **Automatic fallback** — rate limits (429), outages (5xx), and network errors trigger an automatic retry on the next-best provider. Repeated failures open a 60-second circuit breaker per provider, after which it is retried automatically. No manual switching, ever.
- **Transparent routing** — every assistant message carries a model badge; click it to see exactly why that model was chosen (including fallback history).
- **Manual override** — pick a specific model from the composer dropdown when you want to; auto fallback still protects you if that model fails.
- **Usage & cost tracking** — per-provider tokens and estimated spend, tracked from real API usage metadata. Costs are estimates based on public per-token pricing.
- **Modern chat UI** — sessions and history, streaming responses, markdown with syntax-highlighted code blocks, dark/light mode, responsive from mobile to desktop.
- **Secure key storage** — API keys are encrypted at rest (AES-256-GCM) server-side and never sent to the browser; the UI shows only masked hints.

## Getting started

```bash
npm install
npx prisma db push      # creates the SQLite database in prisma/db/
npm run dev             # http://localhost:3000
```

1. Open **Providers** in the sidebar and paste an API key for at least one provider
   (get keys from each provider's console — links are in the registry).
2. Enable the provider and the models you want in the pool.
3. Chat. Auto mode does the rest.

### Configuration

Copy `.env.example` to `.env` to set `AIHUB_SECRET` — the encryption secret for stored API keys. If unset, a random secret is generated locally on first run. **Set a stable secret if you deploy or move the data directory**, or previously stored keys cannot be decrypted.

## Architecture

```
src/
  lib/
    providers/           # Pluggable provider adapters (one file per API shape)
      types.ts           #   ProviderAdapter interface, SSE chunk types, ProviderError
      openai.ts          #   OpenAI-compatible adapter (OpenAI, DeepSeek, OpenRouter, …)
      anthropic.ts       #   Anthropic Messages API adapter
      google.ts          #   Gemini streamGenerateContent adapter
      registry.ts        #   Provider catalog: models, strengths, pricing, seeding
    router.ts            #   Classification → candidate scoring → fallback → circuit breaker
    crypto.ts            #   AES-256-GCM vault for API keys
    db.ts                #   Prisma client singleton
  app/
    api/chat/route.ts    #   Streaming (SSE) chat endpoint with routing metadata
    api/providers/…      #   Provider & model management
    api/chats/…          #   Sessions & history
    api/stats/route.ts   #   Usage aggregation
  components/            #   Chat UI, sidebar, composer, message renderer
```

**Adding a new provider:** implement the `ProviderAdapter` interface (one async generator), add a `ProviderDef` entry to `PROVIDER_DEFS` in `registry.ts` with its models, strengths, and pricing — the router, fallback engine, and UI pick it up automatically.

## Scope notes

- The router only uses **legitimate API access**: your own keys, your own quotas, and each provider's official endpoints. Nothing here attempts to bypass rate limits or terms of service — when a provider is exhausted, traffic simply moves to another one you configured.
- Ensemble/synthesis mode (asking several models and merging answers) is planned as a follow-up; the current build focuses on the core chat + routing experience.
