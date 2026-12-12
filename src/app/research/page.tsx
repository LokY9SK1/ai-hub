"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface Progress {
  phase: string;
  phaseDetail: string;
  queriesPerformed: string[];
  sourcesDiscovered: number;
  pagesOpened: number;
  pagesFailed: number;
  claimsVerified: number;
  currentActivity: string;
}

interface Source {
  title: string;
  url: string;
  snippet: string;
  publishedDate?: string;
}

interface RunSummary {
  id: string;
  question: string;
  mode: string;
  status: string;
  createdAt: string;
}

export default function ResearchPage() {
  const [mode, setMode] = useState<"research" | "superdeep">("research");
  const [question, setQuestion] = useState("");
  const [depth, setDepth] = useState(3);
  const [running, setRunning] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [phases, setPhases] = useState<string[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [report, setReport] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<RunSummary[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const reportRef = useRef<HTMLDivElement>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch("/api/research");
      if (res.ok) setHistory((await res.json()).runs ?? []);
    } catch {}
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("question");
    const m = params.get("mode");
    if (m === "superdeep" || m === "research") setMode(m);
    if (q) setQuestion(q);
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  async function start(opts?: { resumeRunId?: string }) {
    const resumeRunId = opts?.resumeRunId;
    const q = question.trim();
    if ((!q && !resumeRunId) || running) return;
    setError(null);
    setRunning(true);
    setProgress(null);
    setPhases(resumeRunId ? [`Resuming run ${resumeRunId.slice(0, 8)} from its last completed phase…`] : []);
    setSources([]);
    setReport("");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, mode, depth, ...(resumeRunId ? { resumeRunId } : {}) }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const detail = await res.json().catch(() => null);
        throw new Error((detail as { error?: string } | null)?.error ?? `Request failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
          const raw = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          const evLine = raw.split("\n").find((l) => l.startsWith("event:"));
          const dataLine = raw.split("\n").find((l) => l.startsWith("data:"));
          if (!evLine || !dataLine) continue;
          const ev = evLine.slice(6).trim();
          let data: Record<string, unknown>;
          try {
            data = JSON.parse(dataLine.slice(5));
          } catch {
            continue;
          }
          if (ev === "run") setRunId(data.runId as string);
          else if (ev === "resumed")
            setPhases((prev) => [
              ...prev,
              `Resumed from checkpoint (rounds already completed: ${data.roundsCompleted ?? 0}, continuing at ${data.fromPhase ?? "next phase"})`,
            ]);
          else if (ev === "phase") setPhases((prev) => [...prev, `${data.phase} — ${data.detail}`]);
          else if (ev === "progress") setProgress(data.progress as Progress);
          else if (ev === "sources") {
            const total = data.total as number;
            setProgress((prev) => (prev ? { ...prev, sourcesDiscovered: total } : prev));
          } else if (ev === "page") {
            const ok = data.ok as boolean;
            setProgress((prev) =>
              prev
                ? { ...prev, pagesOpened: prev.pagesOpened + (ok ? 1 : 0), pagesFailed: prev.pagesFailed + (ok ? 0 : 1) }
                : prev
            );
          } else if (ev === "finding") {
            setProgress((prev) => (prev ? { ...prev, claimsVerified: prev.claimsVerified + 1 } : prev));
          } else if (ev === "report") setReport(data.text as string);
          else if (ev === "error") setError(data.message as string);
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") setError(err.message);
    } finally {
      setRunning(false);
      abortRef.current = null;
      loadHistory();
    }
  }

  async function cancel() {
    if (runId) await fetch(`/api/research/${runId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }) }).catch(() => {});
    abortRef.current?.abort();
    setRunning(false);
  }

  async function resumeRun(id: string) {
    if (running) return;
    const res = await fetch(`/api/research/${id}`).catch(() => null);
    if (res?.ok) {
      const run = await res.json();
      setQuestion(run.question ?? "");
      setMode(run.mode === "superdeep" ? "superdeep" : "research");
      setReport(run.report ?? "");
      setSources(run.sources ?? []);
    }
    await start({ resumeRunId: id });
  }

  async function openRun(id: string) {
    const res = await fetch(`/api/research/${id}`).catch(() => null);
    if (!res?.ok) return;
    const run = await res.json();
    setQuestion(run.question);
    setMode(run.mode === "superdeep" ? "superdeep" : "research");
    setReport(run.report ?? "");
    setSources(run.sources ?? []);
    setProgress(run.progress);
    setPhases(run.status === "done" ? ["Completed run loaded from history"] : [`Run status: ${run.status}`]);
    setError(run.error);
    setRunId(run.id);
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">
            {mode === "superdeep" ? "🧠 SUPERDEEP research" : "🔎 Research"}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {mode === "superdeep"
              ? "Maximum-depth multi-phase research: planning, multi-round searching, source reading, claim verification, and a fully cited report. Slower, much more thorough."
              : "Fast internet research with multiple queries, source reading and a cited answer."}
          </p>
        </div>
        <Link href="/" className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm transition-colors hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900">
          ← Back to chat
        </Link>
      </div>

      <div className="mb-4 flex rounded-xl border border-gray-200 p-1 dark:border-gray-700">
        {(["research", "superdeep"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              mode === m ? "bg-accent text-white" : "text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
          >
            {m === "research" ? "🔎 Research (fast)" : "🧠 SUPERDEEP (deep)"}
          </button>
        ))}
      </div>

      <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="What should be researched? e.g. 'Compare the energy consumption of training vs inference for large language models'"
          rows={3}
          className="w-full resize-y rounded-xl border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
        />
        {mode === "superdeep" && (
          <label className="mt-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            Depth (search/analysis rounds):
            <select
              value={depth}
              onChange={(e) => setDepth(Number(e.target.value))}
              className="rounded-lg border border-gray-200 bg-transparent px-2 py-1 dark:border-gray-700"
            >
              {[1, 2, 3, 4, 5].map((d) => (
                <option key={d} value={d}>
                  {d} {d === 5 ? "(deepest)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={() => start()}
            disabled={running || !question.trim()}
            className="rounded-xl bg-accent px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            {running ? "Researching…" : mode === "superdeep" ? "Start SUPERDEEP research" : "Start research"}
          </button>
          {running && (
            <button onClick={cancel} className="rounded-xl border border-gray-200 px-4 py-2 text-sm transition-colors hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800">
              Cancel
            </button>
          )}
        </div>
        {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      </div>

      {(running || progress) && (
        <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
          <h2 className="mb-2 text-sm font-semibold">Live progress</h2>
          {progress ? (
            <div className="space-y-1.5 text-xs text-gray-600 dark:text-gray-300">
              <p className="font-medium text-accent">{progress.phase}: {progress.currentActivity}</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
                <span>Searches performed: <b>{progress.queriesPerformed.length}</b></span>
                <span>Sources discovered: <b>{progress.sourcesDiscovered}</b></span>
                <span>Pages opened: <b>{progress.pagesOpened}</b></span>
                <span>Pages failed: <b>{progress.pagesFailed}</b></span>
                <span>Claims verified: <b>{progress.claimsVerified}</b></span>
              </div>
              {progress.queriesPerformed.length > 0 && (
                <p className="pt-1 text-[11px] text-gray-400">Queries: {progress.queriesPerformed.slice(-5).join(" · ")}</p>
              )}
            </div>
          ) : (
            <p className="text-xs text-gray-400">Starting…</p>
          )}
          {phases.length > 0 && (
            <ol className="mt-3 space-y-1 border-l-2 border-gray-100 pl-3 text-[11px] text-gray-500 dark:border-gray-800 dark:text-gray-400">
              {phases.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ol>
          )}
        </div>
      )}

      {sources.length > 0 && (
        <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
          <h2 className="mb-2 text-sm font-semibold">Sources actually retrieved ({sources.length})</h2>
          <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
            {sources.map((s, i) => (
              <p key={i}>
                <a href={s.url} target="_blank" rel="noreferrer" className="text-accent underline">
                  [{i + 1}] {s.title}
                </a>
                {s.publishedDate ? <span className="text-gray-400"> · {s.publishedDate}</span> : null}
              </p>
            ))}
          </div>
        </div>
      )}

      {report && (
        <div ref={reportRef} className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
          <h2 className="mb-3 text-sm font-semibold">Research report</h2>
          <div className="markdown-body text-sm">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{report}</ReactMarkdown>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-2 text-sm font-semibold">Past runs</h2>
          <div className="space-y-1.5">
            {history.map((h) => (
              <div key={h.id} className="flex items-center gap-2">
                <button
                  onClick={() => openRun(h.id)}
                  className="flex min-w-0 flex-1 items-center justify-between rounded-xl border border-gray-200 px-3 py-2 text-left text-xs transition-colors hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900"
                >
                  <span className="truncate">{h.question}</span>
                  <span className="ml-3 shrink-0 text-[10px] text-gray-400">
                    {h.mode} · {h.status} · {new Date(h.createdAt).toLocaleDateString()}
                  </span>
                </button>
                {h.status !== "done" && (
                  <button
                    onClick={() => resumeRun(h.id)}
                    disabled={running}
                    title="Continue this run from its last completed phase"
                    className="shrink-0 rounded-lg border border-gray-200 px-2 py-1 text-[10px] transition-colors hover:bg-gray-50 disabled:opacity-40 dark:border-gray-800 dark:hover:bg-gray-900"
                  >
                    ▶ Resume
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
