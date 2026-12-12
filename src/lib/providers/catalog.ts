export type TierKind = 'free' | 'trial'

export interface CatalogEntry {
  name: string
  slug: string
  baseUrl: string
  docsUrl: string
  keysUrl: string
  kind: TierKind
  compatibility: 'openai-compatible'
  notes: string
  verifiedAt: string
}

/**
 * Curated catalog of providers with free API access, verified against each
 * provider's official documentation. Tier details change frequently — these
 * notes are indicative, never guaranteed: always confirm current limits on
 * the provider's own docs page. Token quotas quoted by third-party tracker
 * repositories are not treated as guaranteed here.
 */
export const FREE_PROVIDER_CATALOG: CatalogEntry[] = [
  {
    name: 'Groq',
    slug: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    docsUrl: 'https://console.groq.com/docs/rate-limits',
    keysUrl: 'https://console.groq.com/keys',
    kind: 'free',
    compatibility: 'openai-compatible',
    verifiedAt: '2025-06-01',
    notes:
      'Recurring free tier, no credit card required. Rate limits are per organization and per model (RPM/RPD/TPM/TPD); the authoritative numbers for your account are shown in the Groq console. Returns 429 with rate-limit headers when a limit is hit.',
  },
  {
    name: 'OpenRouter (free models)',
    slug: 'openrouter-free',
    baseUrl: 'https://openrouter.ai/api/v1',
    docsUrl: 'https://openrouter.ai/docs/api-reference/limits',
    keysUrl: 'https://openrouter.ai/settings/keys',
    kind: 'free',
    compatibility: 'openai-compatible',
    verifiedAt: '2025-06-01',
    notes:
      'Models suffixed ":free" are free of charge. Free-model requests are capped (20 requests/min; daily cap rises from 50 to 1,000 once you have bought $10 of credits). Non-free models are billed normally by OpenRouter.',
  },
  {
    name: 'GitHub Models',
    slug: 'github-models',
    baseUrl: 'https://models.github.ai/inference',
    docsUrl: 'https://docs.github.com/en/github-models',
    keysUrl: 'https://github.com/settings/tokens',
    kind: 'free',
    compatibility: 'openai-compatible',
    verifiedAt: '2025-06-01',
    notes:
      'Free tier authenticated with a GitHub personal access token (fine-grained PAT with "Models" permission). Public preview: rate limits are per model, subject to change without notice, and no SLA is published. Pay-as-you-go exists beyond the free tier.',
  },
  {
    name: 'Mistral La Plateforme',
    slug: 'mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    docsUrl: 'https://docs.mistral.ai/administration/rate-limits/',
    keysUrl: 'https://console.mistral.ai/api-keys',
    kind: 'free',
    compatibility: 'openai-compatible',
    verifiedAt: '2025-06-01',
    notes:
      'Free "Experiment" plan on La Plateforme. Requires opting in to data training at sign-up. Exact rate limits are not published publicly; they are shown in your console under Limits. Billed tiers raise limits.',
  },
  {
    name: 'Cerebras Inference',
    slug: 'cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    docsUrl: 'https://inference-docs.cerebras.ai/support/rate-limits',
    keysUrl: 'https://cloud.cerebras.ai',
    kind: 'trial',
    compatibility: 'openai-compatible',
    verifiedAt: '2025-06-01',
    notes:
      'TRIAL CREDITS, not a recurring free tier: per official docs, new accounts receive a one-time credit grant (a payment method may be required). Credits expire — after that, usage is billed. Listed here so trial credits are not mistaken for a standing free quota.',
  },
  {
    name: 'Google AI Studio (Gemini)',
    slug: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com',
    docsUrl: 'https://ai.google.dev/pricing',
    keysUrl: 'https://aistudio.google.com/app/apikey',
    kind: 'free',
    compatibility: 'openai-compatible',
    verifiedAt: '2025-06-01',
    notes:
      'Google AI Studio offers a free tier for Gemini API usage with per-model rate limits (see official pricing page for current numbers). The free tier may use your data to improve products — check Google\'s terms. Also available as a first-class AI Hub provider.',
  },
]
