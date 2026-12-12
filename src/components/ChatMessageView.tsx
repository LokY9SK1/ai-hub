"use client";

import { HTMLAttributes, useMemo, useState } from "react";
import ReactMarkdown, { ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";

export interface ParticipantAnalysis {
  provider: string;
  account: string;
  model: string;
  status: "ok" | "failed";
  answer?: string;
  error?: string;
  evaluation?: {
    accuracy: string;
    completeness: string;
    clarity: string;
    issues: string[];
  };
  tokensIn: number;
  tokensOut: number;
  cost: number;
}

export interface AnswerAnalysis {
  mode: string;
  taskType: string;
  complexity: number;
  participants: ParticipantAnalysis[];
  judge: {
    model: string;
    verdict: string;
    disagreements: string[];
    claimsNeedingVerification: string[];
  } | null;
  verification: {
    performed: boolean;
    searchProvider: string | null;
    sources: Array<{ title: string; url: string; publishedDate?: string }>;
    note: string;
  };
  skipped?: Array<{ name: string; reason: string }>;
  whySelected: string;
  routingFallbacks: string[];
}

export interface MessageData {
  id: string;
  role: string;
  content: string;
  mode?: string | null;
  provider?: string | null;
  model?: string | null;
  routedReason?: string | null;
  analysis?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  cost?: number;
  latencyMs?: number;
  starred?: boolean;
}

function AnalysisPanel({ analysis }: { analysis: AnswerAnalysis }) {
  return (
    <div className="mt-3 space-y-4 rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs dark:border-gray-800 dark:bg-gray-900/60">
      <div>
        <p className="font-semibold text-gray-700 dark:text-gray-200">
          Answer analysis — {analysis.mode === "max" ? "Maximum Accuracy mode" : "Fast mode"}
        </p>
        <p className="mt-1 text-gray-500 dark:text-gray-400">
          Task: {analysis.taskType} · complexity {analysis.complexity}/5 ·{" "}
          {analysis.participants.filter((p) => p.status === "ok").length} model(s) answered
        </p>
      </div>

      <div>
        <p className="mb-2 font-semibold text-gray-700 dark:text-gray-200">Participating models</p>
        <div className="space-y-3">
          {analysis.participants.map((p, i) => (
            <div key={i} className="rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-950">
              <p className="font-medium text-gray-700 dark:text-gray-200">
                {p.provider} · {p.model}
                <span className="ml-2 text-gray-400">(account “{p.account}”)</span>
                {p.status === "failed" && (
                  <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-900/40 dark:text-red-300">
                    failed
                  </span>
                )}
              </p>
              {p.evaluation && (
                <p className="mt-1 text-gray-500 dark:text-gray-400">
                  Judge: accuracy {p.evaluation.accuracy} · completeness {p.evaluation.completeness} · clarity{" "}
                  {p.evaluation.clarity}
                  {p.evaluation.issues.length > 0 && ` · issues: ${p.evaluation.issues.join("; ")}`}
                </p>
              )}
              {p.error && <p className="mt-1 text-red-600 dark:text-red-400">{p.error}</p>}
              {p.answer && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                    Show full model answer
                  </summary>
                  <div className="markdown-body mt-2 text-[12px] leading-6">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{p.answer}</ReactMarkdown>
                  </div>
                </details>
              )}
            </div>
          ))}
        </div>
      </div>

      {analysis.judge && (
        <div>
          <p className="font-semibold text-gray-700 dark:text-gray-200">Independent evaluation</p>
          {analysis.judge.model !== "n/a" && (
            <p className="text-gray-400">Evaluator: {analysis.judge.model}</p>
          )}
          <p className="mt-1 text-gray-600 dark:text-gray-300">{analysis.judge.verdict}</p>
          {analysis.judge.disagreements.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-amber-700 dark:text-amber-400">
              {analysis.judge.disagreements.map((d, i) => (
                <li key={i}>Disagreement: {d}</li>
              ))}
            </ul>
          )}
          {analysis.judge.claimsNeedingVerification.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-gray-500 dark:text-gray-400">
              {analysis.judge.claimsNeedingVerification.map((c, i) => (
                <li key={i}>Claim to verify: {c}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div>
        <p className="font-semibold text-gray-700 dark:text-gray-200">Verification</p>
        <p className="mt-1 text-gray-600 dark:text-gray-300">{analysis.verification.note}</p>
        {analysis.verification.performed && (
          <p className="mt-1 text-gray-400">
            Search provider: {analysis.verification.searchProvider} · {analysis.verification.sources.length} source(s)
            retrieved live
          </p>
        )}
        {analysis.verification.sources.length > 0 && (
          <ul className="mt-2 space-y-1">
            {analysis.verification.sources.map((s, i) => (
              <li key={i}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-indigo-600 underline dark:text-indigo-400"
                >
                  {s.title}
                </a>
                {s.publishedDate && <span className="text-gray-400"> · {s.publishedDate}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {analysis.skipped && analysis.skipped.length > 0 && (
        <div>
          <p className="font-semibold text-gray-700 dark:text-gray-200">Models skipped</p>
          <ul className="mt-1 list-disc pl-5 text-gray-500 dark:text-gray-400">
            {analysis.skipped.map((s, i) => (
              <li key={i}>
                {s.name}: {s.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className="font-semibold text-gray-700 dark:text-gray-200">Why this final answer</p>
        <p className="mt-1 text-gray-600 dark:text-gray-300">{analysis.whySelected}</p>
        {analysis.routingFallbacks.length > 0 && (
          <p className="mt-1 text-gray-400">Fallbacks during routing: {analysis.routingFallbacks.join(" | ")}</p>
        )}
      </div>
    </div>
  );
}

export default function ChatMessageView({
  message,
  onRegenerate,
}: {
  message: MessageData;
  onRegenerate?: () => void;
}) {
  const [showReason, setShowReason] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [copied, setCopied] = useState(false);
  const [starred, setStarred] = useState(Boolean(message.starred));
  const isUser = message.role === "user";
  const isSaved = !message.id.startsWith("local-");

  async function toggleStar() {
    const next = !starred;
    setStarred(next);
    try {
      const res = await fetch(`/api/messages/${message.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ starred: next }),
      });
      if (!res.ok) setStarred(!next);
    } catch {
      setStarred(!next);
    }
  }

  const parsedAnalysis: AnswerAnalysis | null = useMemo(() => {
    if (!message.analysis) return null;
    try {
      return JSON.parse(message.analysis) as AnswerAnalysis;
    } catch {
      return null;
    }
  }, [message.analysis]);

  function copy() {
    navigator.clipboard?.writeText(message.content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className={`flex w-full ${isUser ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] md:max-w-[75%] ${isUser ? "order-1" : ""}`}>
        <div
          className={
            isUser
              ? "rounded-2xl rounded-br-md bg-accent px-4 py-3 text-white"
              : "rounded-2xl rounded-bl-md border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900"
          }
        >
          {isUser ? (
            <p className="whitespace-pre-wrap text-[15px] leading-7">{message.content}</p>
          ) : (
            <div className="markdown-body">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={{
                  code({ className, children, ...props }: HTMLAttributes<HTMLElement> & ExtraProps) {
                    const match = /language-(\w+)/.exec(className || "");
                    const text = String(children).replace(/\n$/, "");
                    if (match) {
                      return (
                        <SyntaxHighlighter
                          style={oneDark}
                          language={match[1]}
                          PreTag="div"
                          customStyle={{ margin: 0, background: "transparent" }}
                        >
                          {text}
                        </SyntaxHighlighter>
                      );
                    }
                    return (
                      <code className={className} {...props}>
                        {children}
                      </code>
                    );
                  },
                }}
              >
                {message.content || "…"}
              </ReactMarkdown>
            </div>
          )}
        </div>

        {!isUser && (
          <div className="relative mt-1.5 flex flex-wrap items-center gap-2 px-1 text-[11px] text-gray-400 dark:text-gray-500">
            {message.mode === "max" && (
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-medium text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                Max Accuracy
              </span>
            )}
            {message.provider && message.model && (
              <button
                onClick={() => setShowReason((v) => !v)}
                className="rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-600 transition-colors hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
              >
                {message.provider} · {message.model}
              </button>
            )}
            {typeof message.tokensOut === "number" && message.tokensOut > 0 && (
              <span>
                {message.tokensOut}/{message.tokensIn} tokens
              </span>
            )}
            {typeof message.cost === "number" && message.cost > 0 && (
              <span>· ${message.cost.toFixed(5)}</span>
            )}
            {typeof message.latencyMs === "number" && message.latencyMs > 0 && (
              <span>· {(message.latencyMs / 1000).toFixed(1)}s</span>
            )}

            <button
              onClick={copy}
              className="ml-auto rounded px-1.5 py-0.5 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-300"
            >
              {copied ? "Copied ✓" : "Copy"}
            </button>
            {isSaved && (
              <button
                onClick={toggleStar}
                className={`rounded px-1.5 py-0.5 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-300 ${
                  starred ? "text-amber-500" : ""
                }`}
                title={starred ? "Remove from Library" : "Save to Library"}
              >
                {starred ? "★ Saved" : "☆ Save"}
              </button>
            )}
            {onRegenerate && (
              <button
                onClick={onRegenerate}
                className="rounded px-1.5 py-0.5 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-300"
              >
                Regenerate
              </button>
            )}
            {parsedAnalysis && (
              <button
                onClick={() => setShowAnalysis((v) => !v)}
                className="rounded px-1.5 py-0.5 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-300"
              >
                {showAnalysis ? "Hide analysis" : "Show analysis"}
              </button>
            )}
            {showReason && message.routedReason && (
              <div className="absolute left-1 top-6 z-10 max-w-sm rounded-lg border border-gray-200 bg-white p-3 text-xs text-gray-600 shadow-lg dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
                {message.routedReason}
              </div>
            )}
          </div>
        )}

        {!isUser && showAnalysis && parsedAnalysis && <AnalysisPanel analysis={parsedAnalysis} />}
      </div>
    </div>
  );
}
