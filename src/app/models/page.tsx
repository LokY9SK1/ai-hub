"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

interface OllamaModel {
  name: string;
  sizeBytes: number;
  parameterSize: string | null;
  quantization: string | null;
  estimatedRamBytes: number;
}

interface OllamaData {
  connected: boolean;
  error?: string;
  models: OllamaModel[];
  hardware: { totalRamBytes: number; cpuCores: number; cpuModel: string; platform: string };
  recommendations: {
    recommended: Array<{ name: string; estimatedRamBytes: number; reason: string }>;
    skipped: Array<{ name: string; estimatedRamBytes: number; reason: string }>;
  };
  suggestions: Array<{ model: string; sizeBytes: number; note: string }>;
}

interface ProviderRow {
  slug: string;
  name: string;
  custom: boolean;
  paid: boolean;
  tier: string;
  tierNote: string | null;
  verifiedAt: string | null;
  noKeyRequired: boolean;
  accounts: Array<{ connected: boolean; enabled: boolean }>;
  models: Array<{ modelId: string; label: string; enabled: boolean }>;
}

function fmtBytes(n: number): string {
  if (!n) return "—";
  const gb = n / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${(n / 1024 ** 2).toFixed(0)} MB`;
}

export default function ModelsPage() {
  const [ollama, setOllama] = useState<OllamaData | null>(null);
  const [providers, setProviders] = useState<ProviderRow[]>([]);
  const [pullModel, setPullModel] = useState("");
  const [pullStatus, setPullStatus] = useState<string | null>(null);
  const [pullPercent, setPullPercent] = useState<number | null>(null);
  const [pulling, setPulling] = useState(false);
  const [pullError, setPullError] = useState<string | null>(null);
  const pullAbort = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    const [o, p] = await Promise.allSettled([
      fetch("/api/ollama/models").then((r) => r.json()),
      fetch("/api/providers").then((r) => r.json()),
    ]);
    if (o.status === "fulfilled") setOllama(o.value as OllamaData);
    if (p.status === "fulfilled") setProviders(p.value as ProviderRow[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function startPull() {
    const model = pullModel.trim();
    if (!model || pulling) return;
    setPulling(true);
    setPullStatus("Starting…");
    setPullPercent(null);
    setPullError(null);
    const controller = new AbortController();
    pullAbort.current = controller;
    try {
      const res = await fetch("/api/ollama/pull", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new Error(`Pull failed (${res.status})`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
          const raw = buffer.slice(0, sep).trim();
          buffer = buffer.slice(sep + 2);
          if (!raw.startsWith("data:")) continue;
          const payload = raw.slice(5).trim();
          if (payload === "[DONE]") {
            setPullStatus("Download complete ✓");
            setPulling(false);
            load();
            return;
          }
          try {
            const evt = JSON.parse(payload);
            if (evt.status === "error") {
              setPullError(evt.error);
              setPulling(false);
              return;
            }
            setPullStatus(evt.status);
            if (typeof evt.percent === "number") setPullPercent(evt.percent);
          } catch {}
        }
      }
      setPulling(false);
      load();
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") setPullError(err.message);
      setPulling(false);
    }
  }

  function stopPull() {
    pullAbort.current?.abort();
    setPulling(false);
    setPullStatus(null);
    setPullPercent(null);
  }

  const totalModels = providers.reduce((n, p) => n + p.models.length, 0);
  const availableModels = providers
    .filter((p) => p.accounts.some((a) => a.connected && a.enabled))
    .reduce((n, p) => n + p.models.filter((m) => m.enabled).length, 0);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Models</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {providers.length} providers · {totalModels} catalog models · {availableModels} available with your
            connected accounts
          </p>
        </div>
        <Link href="/" className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm transition-colors hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900">
          ← Back to chat
        </Link>
      </div>

      <section className="mb-8 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Ollama (local, free)</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Run models entirely on your machine — no API key, no cost, works offline.
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
              ollama?.connected
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                : "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
            }`}
          >
            {ollama?.connected ? "Connected" : "Not connected"}
          </span>
        </div>

        {ollama && !ollama.connected && (
          <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
            Could not reach Ollama at <code>http://127.0.0.1:11434</code> ({ollama.error}). Install it from{" "}
            <a href="https://ollama.com" target="_blank" rel="noreferrer" className="underline">
              ollama.com
            </a>
            , run <code>ollama serve</code>, then reload this page. In Ollama 0.1.45+ the server runs automatically in
            the menu bar app.
          </p>
        )}

        {ollama?.connected && (
          <>
            {ollama.models.length > 0 && (
              <p className="mb-2 text-[11px] text-gray-400">
                Your hardware: {ollama.hardware.cpuCores} CPUs · {fmtBytes(ollama.hardware.totalRamBytes)} RAM. RAM need
                is an estimate (≈1.2 × model size).
              </p>
            )}
            <div className="space-y-2">
              {ollama.models.map((m) => {
                const rec = ollama.recommendations.recommended.find((r) => r.name === m.name);
                const skip = ollama.recommendations.skipped.find((r) => r.name === m.name);
                return (
                  <div key={m.name} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 px-3 py-2 dark:border-gray-800">
                    <div>
                      <p className="text-sm font-medium">
                        {m.name}
                        {rec && <span className="ml-2 text-[11px] text-emerald-600 dark:text-emerald-400">✓ fits your hardware</span>}
                        {skip && <span className="ml-2 text-[11px] text-amber-600 dark:text-amber-400">⚠ {skip.reason}</span>}
                      </p>
                      <p className="text-[11px] text-gray-400">
                        {fmtBytes(m.sizeBytes)} on disk · ~{fmtBytes(m.estimatedRamBytes)} RAM
                        {m.parameterSize ? ` · ${m.parameterSize}` : ""}
                        {m.quantization ? ` · ${m.quantization}` : ""}
                      </p>
                    </div>
                  </div>
                );
              })}
              {ollama.models.length === 0 && (
                <p className="text-sm text-gray-400">No local models installed yet — pull one below.</p>
              )}
            </div>

            <div className="mt-4 rounded-xl bg-gray-50 p-3 dark:bg-gray-800/50">
              <p className="mb-2 text-xs font-medium">Download a model</p>
              <div className="flex flex-wrap gap-2">
                {ollama.suggestions.map((s) => (
                  <button
                    key={s.model}
                    onClick={() => {
                      setPullModel(s.model);
                      setPullStatus(null);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                      pullModel === s.model
                        ? "border-accent bg-accent/10 text-accent"
                        : "border-gray-200 text-gray-500 hover:bg-white dark:border-gray-700 dark:hover:bg-gray-900"
                    }`}
                    title={`${s.note} · ~${fmtBytes(s.sizeBytes)} download`}
                  >
                    {s.model} <span className="text-[10px] text-gray-400">~{fmtBytes(s.sizeBytes)}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <input
                  value={pullModel}
                  onChange={(e) => setPullModel(e.target.value)}
                  placeholder="e.g. llama3.2:1b"
                  className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
                />
                {pulling ? (
                  <button onClick={stopPull} className="rounded-lg bg-gray-800 px-4 py-2 text-sm text-white dark:bg-gray-200 dark:text-gray-900">
                    Stop
                  </button>
                ) : (
                  <button onClick={startPull} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover">
                    Pull
                  </button>
                )}
              </div>
              {pulling && (
                <div className="mt-2">
                  <div className="h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: pullPercent !== null ? `${pullPercent}%` : "100%" }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-gray-400">
                    {pullStatus}
                    {pullPercent !== null ? ` — ${pullPercent}%` : ""}
                  </p>
                </div>
              )}
              {!pulling && pullStatus && <p className="mt-2 text-[11px] text-emerald-600 dark:text-emerald-400">{pullStatus}</p>}
              {pullError && <p className="mt-2 text-[11px] text-red-500">{pullError}</p>}
            </div>
          </>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-base font-semibold">Provider catalogs</h2>
        <div className="space-y-3">
          {providers.map((p) => {
            const connected = p.accounts.some((a) => a.connected && a.enabled);
            return (
              <div key={p.slug} className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold">{p.name}</p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      p.tier === "free"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                        : p.tier === "trial"
                          ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                          : "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                    }`}
                  >
                    {p.tier === "free" ? "Free" : p.tier === "trial" ? "Trial credits" : "Paid"}
                  </span>
                  {p.noKeyRequired && (
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                      No API key
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      connected
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                        : "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                    }`}
                  >
                    {connected ? `${p.models.filter((m) => m.enabled).length} models available` : "Not connected"}
                  </span>
                  {p.verifiedAt && <span className="text-[10px] text-gray-400">verified {p.verifiedAt}</span>}
                </div>
                {p.tierNote && <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">{p.tierNote}</p>}
                {p.models.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {p.models.map((m) => (
                      <span
                        key={m.modelId}
                        className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                          m.enabled && connected
                            ? "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"
                            : "bg-gray-50 text-gray-300 line-through dark:bg-gray-800/50 dark:text-gray-600"
                        }`}
                        title={m.label}
                      >
                        {m.modelId}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[11px] text-gray-400">
          Connect accounts and manage providers on the{" "}
          <Link href="/providers" className="underline">
            Providers page
          </Link>
          . Model catalogs refresh automatically (at most every 12 hours or on page load).
        </p>
      </section>
    </div>
  );
}
