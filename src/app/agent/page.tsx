"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface PlanStep {
  title: string;
  tool?: string;
  args?: Record<string, unknown>;
}

interface LogEntry {
  at: string;
  event: string;
  tool?: string;
  ok?: boolean;
  error?: string;
  [key: string]: unknown;
}

interface ProjectOption {
  id: string;
  name: string;
}

export default function AgentPage() {
  const [goal, setGoal] = useState("");
  const [permission, setPermission] = useState<"readonly" | "ask" | "authorized">("readonly");
  const [projectId, setProjectId] = useState("");
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [running, setRunning] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlanStep[]>([]);
  const [currentStep, setCurrentStep] = useState<number>(-1);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [summary, setSummary] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ confirmId: string; tool: string; args: Record<string, unknown> } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const g = params.get("goal");
    if (g) setGoal(g);
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setProjects(d.projects ?? []))
      .catch(() => {});
  }, []);

  const sendConfirm = useCallback(async (confirmId: string, approved: boolean) => {
    if (!taskId) return;
    await fetch(`/api/agent/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "confirm", confirmId, approved }),
    }).catch(() => {});
    setConfirm(null);
  }, [taskId]);

  async function start() {
    const g = goal.trim();
    if (!g || running) return;
    setError(null);
    setRunning(true);
    setPlan([]);
    setCurrentStep(-1);
    setLog([]);
    setSummary("");
    setConfirm(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: g, permission, ...(projectId ? { projectId } : {}) }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`);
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
          if (ev === "task") setTaskId(data.taskId as string);
          else if (ev === "plan") setPlan((data.plan as PlanStep[]) ?? []);
          else if (ev === "step") {
            const idx = (data.step as { index: number })?.index ?? -1;
            setCurrentStep(idx);
            setLog((prev) => [...prev, { at: new Date().toISOString(), event: "step", tool: (data.step as { title?: string })?.title }]);
          } else if (ev === "tool_result") {
            const result = data.result as { error?: string; declined?: boolean } | undefined;
            setLog((prev) => [
              ...prev,
              { at: new Date().toISOString(), event: "tool_result", tool: data.tool as string, ok: !result?.error && !result?.declined, error: result?.error ?? (result?.declined ? "declined by user" : undefined) },
            ]);
          } else if (ev === "confirm_request") {
            setConfirm({ confirmId: data.confirmId as string, tool: data.tool as string, args: (data.args as Record<string, unknown>) ?? {} });
          } else if (ev === "summary") setSummary(data.summary as string);
          else if (ev === "error") setError(data.message as string);
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") setError(err.message);
    } finally {
      setRunning(false);
      setCurrentStep(-1);
      abortRef.current = null;
    }
  }

  async function cancel() {
    if (taskId) await fetch(`/api/agent/${taskId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }) }).catch(() => {});
    abortRef.current?.abort();
    setRunning(false);
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">🤖 Agent</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            A real task-execution agent: it plans, uses tools (web search, page reading, project files), and reports
            what it actually did. File changes and commands always require your confirmation.
          </p>
        </div>
        <Link href="/" className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm transition-colors hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900">
          ← Back to chat
        </Link>
      </div>

      <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
        <textarea
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="What should the agent do? e.g. 'Research the top 3 free vector databases and write a comparison into comparison.md'"
          rows={3}
          className="w-full resize-y rounded-xl border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            Permissions:
            <select
              value={permission}
              onChange={(e) => setPermission(e.target.value as "readonly" | "ask" | "authorized")}
              className="rounded-lg border border-gray-200 bg-transparent px-2 py-1 dark:border-gray-700"
            >
              <option value="readonly">1 · Read-only</option>
              <option value="ask">2 · Ask before changing</option>
              <option value="authorized">3 · Authorized in workspace</option>
            </select>
          </label>
          {projects.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
              Project workspace:
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="rounded-lg border border-gray-200 bg-transparent px-2 py-1 dark:border-gray-700"
              >
                <option value="">No project (task workspace)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {permission !== "readonly" && (
          <p className="mt-2 text-[11px] text-amber-600 dark:text-amber-400">
            {permission === "ask"
              ? "The agent may propose file changes — every change needs your explicit approval."
              : "The agent may write files and run commands inside the project workspace. Deleting files and running commands still require per-action confirmation. Commands are restricted to a safe allowlist."}
          </p>
        )}
        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={start}
            disabled={running || !goal.trim()}
            className="rounded-xl bg-accent px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            {running ? "Working…" : "Run agent"}
          </button>
          {running && (
            <button onClick={cancel} className="rounded-xl border border-gray-200 px-4 py-2 text-sm transition-colors hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800">
              Cancel
            </button>
          )}
        </div>
        {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      </div>

      {confirm && (
        <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
          <h2 className="text-sm font-semibold text-amber-700 dark:text-amber-300">
            Approval required: {confirm.tool}
          </h2>
          <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-white/60 p-2 text-[11px] dark:bg-black/30">
            {JSON.stringify(confirm.args, null, 2).slice(0, 2000)}
          </pre>
          <div className="mt-2 flex gap-2">
            <button onClick={() => sendConfirm(confirm.confirmId, true)} className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-amber-700">
              Approve
            </button>
            <button onClick={() => sendConfirm(confirm.confirmId, false)} className="rounded-lg border border-amber-400 px-4 py-1.5 text-xs hover:bg-amber-100 dark:hover:bg-amber-900/40">
              Decline
            </button>
          </div>
        </div>
      )}

      {plan.length > 0 && (
        <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
          <h2 className="mb-2 text-sm font-semibold">Execution plan</h2>
          <ol className="space-y-1 text-xs">
            {plan.map((s, i) => (
              <li key={i} className={`flex items-center gap-2 ${i === currentStep ? "font-semibold text-accent" : i < currentStep ? "text-gray-400 line-through" : ""}`}>
                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[9px] dark:bg-gray-800">{i + 1}</span>
                {s.title}
                {s.tool && <span className="rounded bg-gray-100 px-1 text-[9px] text-gray-400 dark:bg-gray-800">{s.tool}</span>}
                {i === currentStep && <span className="text-[9px]">· running</span>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {log.length > 0 && (
        <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
          <h2 className="mb-2 text-sm font-semibold">Execution history</h2>
          <div className="max-h-56 space-y-1 overflow-y-auto font-mono text-[11px] text-gray-500 dark:text-gray-400">
            {log.map((l, i) => (
              <p key={i}>
                {new Date(l.at).toLocaleTimeString()} · {l.event}
                {l.tool ? ` · ${l.tool}` : ""}
                {l.ok === false ? " · ✗" : l.ok === true ? " · ✓" : ""}
                {l.error ? ` (${String(l.error).slice(0, 120)})` : ""}
              </p>
            ))}
          </div>
        </div>
      )}

      {summary && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
          <h2 className="mb-3 text-sm font-semibold">Agent result</h2>
          <div className="markdown-body text-sm">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{summary}</ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  );
}
