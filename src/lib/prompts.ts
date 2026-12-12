import type { SearchResult } from '@/lib/research'

export interface JudgeVerdict {
  answers: Array<{
    index: number
    accuracy: 'high' | 'medium' | 'low'
    completeness: 'high' | 'medium' | 'low'
    clarity: 'high' | 'medium' | 'low'
    issues: string[]
  }>
  disagreements: string[]
  claimsNeedingVerification: string[]
  verdict: string
}

export function judgePrompt(question: string, answers: Array<{ label: string; content: string }>): string {
  const formatted = answers
    .map((a, i) => `### ANSWER ${i + 1} — ${a.label}\n${a.content}`)
    .join('\n\n')
  return `You are a strict, independent fact-evaluation judge. You did NOT write any of the answers below; evaluate them coldly.

QUESTION:
${question}

CANDIDATE ANSWERS:
${formatted}

Evaluate each answer for: factual accuracy, logical consistency, completeness, relevance, quality of explanation, and whether important claims are supported by evidence or reasoning. Agreement between answers is NOT proof of correctness — several models can share the same mistake. Prioritize evidence and reliable reasoning over majority agreement.

Identify:
- contradictions between answers
- unsupported assumptions and potential hallucinations (including sources/citations that may be invented)
- missing information
- incorrect conclusions

Also list specific factual claims that would need external verification (web search) — only claims that are checkable and material. If nothing needs verification, return an empty list.

Respond with ONLY a JSON object, no prose:
{
  "answers": [{"index": 1, "accuracy": "high|medium|low", "completeness": "high|medium|low", "clarity": "high|medium|low", "issues": ["..."]}],
  "disagreements": ["..."],
  "claimsNeedingVerification": ["..."],
  "verdict": "one short paragraph naming the strongest answer and why"
}`
}

export function synthesisPrompt(params: {
  question: string
  answers: Array<{ label: string; content: string }>
  verdict: JudgeVerdict | null
  sources: SearchResult[]
}): string {
  const formatted = params.answers
    .map((a, i) => `### ANSWER ${i + 1} — ${a.label}\n${a.content}`)
    .join('\n\n')
  const evaluation = params.verdict
    ? `\n\nINDEPENDENT EVALUATION (from a separate judge model — treat as input, not gospel):\n${JSON.stringify(params.verdict, null, 2)}`
    : ''
  const sources =
    params.sources.length > 0
      ? `\n\nWEB SOURCES (retrieved live; use these as evidence and cite them inline as [title](url)):\n${params.sources
          .map((s, i) => `${i + 1}. ${s.title} — ${s.url}${s.publishedDate ? ` (published: ${s.publishedDate})` : ''}\n   ${s.snippet.slice(0, 300)}`)
          .join('\n')}`
      : ''

  return `You are the final synthesizer for an AI ensemble. Several models independently answered the same question; an independent judge evaluated them. Your job is to produce ONE final answer of maximum quality and reliability.

QUESTION:
${params.question}

CANDIDATE ANSWERS:
${formatted}${evaluation}${sources}

Rules:
1. Combine the strongest, most accurate content from the candidates. Remove duplication.
2. Where candidates contradict each other, resolve using the judge evaluation and the web sources above. If sources do not resolve it, present the disagreement honestly.
3. Correct factual mistakes the judge identified. Do not repeat a claim you have reason to doubt.
4. If web sources were provided, cite them inline with markdown links. Never invent sources — cite only the ones given, and only where they genuinely support the claim.
5. Distinguish clearly between verified facts, well-supported reasoning, and estimates. Where something remains uncertain or unverified, say so explicitly.
6. Never claim 100% accuracy or certainty you do not have. Accuracy matters more than confidence.
7. Write the final answer directly, in clear natural prose with markdown. Do not mention "the models", "Answer 1", or this process unless a brief note on disagreement/uncertainty is genuinely useful to the reader.`
}

export function researchQueryPrompt(question: string, claims: string[]): string {
  return `Turn the question and the claims below into ONE effective web search query (a short phrase, no quotes, no explanation). Prefer official/documentation-oriented wording.

QUESTION: ${question}
CLAIMS TO VERIFY: ${claims.slice(0, 5).join('; ') || question}

Respond with ONLY the search query text.`
}
