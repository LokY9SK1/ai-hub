"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";

interface ProviderModel {
  id: string;
  modelId: string;
  label: string;
  enabled: boolean;
  strengths: string[];
  costPer1kIn: number;
  costPer1kOut: number;
}

interface ProviderData {
  id: string;
  slug: string;
  name: string;
  enabled: boolean;
  priority: number;
  connected: boolean;
  keyHint: string | null;
  models: ProviderModel[];
  state: {
    tokensIn: number;
    tokensOut: number;
    cost: number;
    requests: number;
    failures: number;
    circuitOpen: boolean;
    cooldownUntil: string | null;
  } | null;
}

export default function ProvidersPage() {
  const [providers, setProviders] = useState<ProviderData[]>([]);
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/providers");
    if (res.ok) setProviders(await res.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function patchProvider(id: string, data: Record<string, unknown>) {
    setSaving(id);
    try {
      await fetch(`/api/providers/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      setSavedFlash(id);
      setTimeout(() => setSavedFlash(null), 1500);
      await load();
    } finally {
      setSaving(null);
    }
  }

  async function toggleModel(modelId: string, enabled: boolean) {
    await fetch(`/api/providers/${modelId}/models`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    await load();
  }

  async function disconnect(id: string) {
    await fetch(`/api/providers/${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-800">
        <Link href="/" className="text-sm font-medium text-gray-500 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100">
          ← Back to chat
        </Link>
        <ThemeToggle />
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-2xl font-semibold">AI Providers</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Connect providers with your own API keys. Keys are encrypted server-side and never exposed
          to the browser. Higher priority makes a provider more likely to be selected.
        </p>

        <div className="mt-6 space-y-4">
          {providers.map((p) => (
            <div
              key={p.id}
              className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      p.connected && p.enabled && !p.state?.circuitOpen
                        ? "bg-emerald-500"
                        : p.state?.circuitOpen
                          ? "bg-red-500"
                          : "bg-gray-300 dark:bg-gray-600"
                    }`}
                  />
                  <div>
                    <h2 className="font-semibold">{p.name}</h2>
                    <p className="text-xs text-gray-400">
                      {p.connected
                        ? `Key ${p.keyHint} saved · ${p.state?.requests ?? 0} requests${
                            p.state?.circuitOpen ? " · cooling down" : ""
                          }`
                        : "Not connected"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {p.connected && (
                    <button
                      onClick={() => disconnect(p.id)}
                      className="rounded-lg px-3 py-1.5 text-xs text-gray-500 transition-colors hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-800"
                    >
                      Disconnect
                    </button>
                  )}
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-500">
                    <input
                      type="checkbox"
                      checked={p.enabled}
                      disabled={!p.connected}
                      onChange={(e) => patchProvider(p.id, { enabled: e.target.checked })}
                      className="h-4 w-4 rounded accent-[#6d5ae0] disabled:opacity-30"
                    />
                    Enabled
                  </label>
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-2">
                  <input
                    type="password"
                    placeholder={p.connected ? "Replace API key…" : "Enter API key…"}
                    value={keyInputs[p.id] ?? ""}
                    onChange={(e) => setKeyInputs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    className="flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none transition-colors focus:border-accent dark:border-gray-700"
                  />
                  <button
                    onClick={() => {
                      const key = (keyInputs[p.id] ?? "").trim();
                      if (!key) return;
                      patchProvider(p.id, { apiKey: key, enabled: true });
                      setKeyInputs((prev) => ({ ...prev, [p.id]: "" }));
                    }}
                    disabled={saving === p.id || !(keyInputs[p.id] ?? "").trim()}
                    className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
                  >
                    {saving === p.id ? "Saving…" : savedFlash === p.id ? "Saved ✓" : "Save key"}
                  </button>
                </div>
                <div className="flex items-center gap-3 sm:w-64">
                  <label className="whitespace-nowrap text-xs text-gray-500">Priority</label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={p.priority}
                    onChange={(e) => patchProvider(p.id, { priority: Number(e.target.value) })}
                    className="flex-1 accent-[#6d5ae0]"
                  />
                  <span className="w-8 text-right text-xs font-medium text-gray-500">{p.priority}</span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {p.models.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => toggleModel(m.id, !m.enabled)}
                    className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                      m.enabled
                        ? "border-accent bg-accent/10 text-accent"
                        : "border-gray-200 text-gray-400 hover:border-gray-300 dark:border-gray-700"
                    }`}
                    title={`${m.modelId} · $${m.costPer1kIn}/1k in, $${m.costPer1kOut}/1k out · strengths: ${m.strengths.join(", ")}`}
                  >
                    {m.label}
                    <span className="ml-1.5 text-[10px] opacity-60">
                      {m.strengths.join(" · ")}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
