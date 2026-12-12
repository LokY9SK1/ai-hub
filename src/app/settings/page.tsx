"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";

interface SettingsData {
  search: { provider: string | null; connected: boolean };
  zeroCost: boolean;
  providerScope: "auto" | "anonymous" | "mine";
  maxParticipants: number;
}

export default function SettingsPage() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [searchProvider, setSearchProvider] = useState("tavily");
  const [searchKey, setSearchKey] = useState("");
  const [maxParticipants, setMaxParticipants] = useState("4");
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/settings");
      if (res.ok) {
        const d: SettingsData = await res.json();
        setData(d);
        setMaxParticipants(String(d.maxParticipants));
        if (d.search.provider) setSearchProvider(d.search.provider);
      }
    } catch {}
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function flash(msg: string) {
    setSaved(msg);
    setError(null);
    setTimeout(() => setSaved(null), 2500);
  }

  async function setScope(value: "auto" | "anonymous" | "mine") {
    setData((prev) => (prev ? { ...prev, providerScope: value } : prev));
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "setProviderScope", value }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Failed to update provider access mode.");
      load();
    } else {
      flash(
        value === "anonymous"
          ? "Anonymous mode: only keyless providers (Ollama) will answer."
          : value === "mine"
            ? "My connected providers: only accounts with your API keys will answer."
            : "Automatic mode: all eligible providers together, with fallback."
      );
    }
  }

  async function setZeroCost(on: boolean) {
    setData((prev) => (prev ? { ...prev, zeroCost: on } : prev));
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "setZeroCost", value: on }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Failed to update Zero Cost mode.");
      load();
    } else {
      flash(on ? "Zero Cost mode enabled — paid providers are blocked." : "Zero Cost mode disabled — paid providers allowed.");
    }
  }

  async function saveSearch() {
    if (!searchKey.trim()) {
      setError("Enter an API key first.");
      return;
    }
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "setSearch", provider: searchProvider, apiKey: searchKey.trim() }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Failed to save the search key.");
      return;
    }
    setSearchKey("");
    flash("Web search connected. The key is encrypted at rest.");
    load();
  }

  async function clearSearch() {
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clearSearch" }),
    }).catch(() => {});
    flash("Web search disconnected.");
    load();
  }

  async function saveMaxParticipants() {
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "setMaxParticipants", value: Number(maxParticipants) }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Max participants must be a positive number.");
      return;
    }
    flash("Maximum Accuracy participant limit updated.");
    load();
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Settings</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">Cost controls, web search and appearance.</p>
        </div>
        <Link href="/" className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm transition-colors hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900">
          ← Back to chat
        </Link>
      </div>

      {saved && (
        <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{saved}</p>
      )}
      {error && (
        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>
      )}

      <section className="mb-5 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="text-base font-semibold">Provider access</h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Choose which providers answer your requests. Registration is never required — Anonymous mode works with no
          account and no API keys.
        </p>
        <div className="mt-3 space-y-2">
          {[
            {
              value: "anonymous" as const,
              title: "Anonymous mode",
              desc: "Only keyless providers (Ollama local models) and anonymous search. No API keys, no accounts, no cost.",
            },
            {
              value: "mine" as const,
              title: "My connected providers",
              desc: "Only accounts with your own API keys. You control priorities, models and quotas.",
            },
            {
              value: "auto" as const,
              title: "Automatic (recommended)",
              desc: "Best available combination: local/keyless providers and your connected accounts together, with automatic fallback.",
            },
          ].map((opt) => (
            <button
              key={opt.value}
              onClick={() => setScope(opt.value)}
              disabled={!data}
              className={`w-full rounded-xl border p-3 text-left transition-colors disabled:opacity-50 ${
                data?.providerScope === opt.value
                  ? "border-accent bg-accent/5"
                  : "border-gray-200 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
              }`}
            >
              <p className="flex items-center gap-2 text-sm font-medium">
                <span
                  className={`inline-block h-3 w-3 rounded-full border-2 ${
                    data?.providerScope === opt.value ? "border-accent bg-accent" : "border-gray-300 dark:border-gray-600"
                  }`}
                />
                {opt.title}
              </p>
              <p className="mt-1 pl-5 text-xs text-gray-500 dark:text-gray-400">{opt.desc}</p>
            </button>
          ))}
        </div>
      </section>

      <section className="mb-5 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Zero Cost mode</h2>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              When enabled (recommended), all paid providers are blocked — every request goes to genuinely free
              providers (Ollama, free tiers) or stops. Manual selection of a paid model is also rejected, and no
              fallback can ever route to a paid API.
            </p>
          </div>
          <button
            onClick={() => setZeroCost(!data?.zeroCost)}
            disabled={!data}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
              data?.zeroCost ? "bg-emerald-500" : "bg-gray-300 dark:bg-gray-700"
            }`}
            aria-label="Toggle Zero Cost mode"
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                data?.zeroCost ? "left-[22px]" : "left-0.5"
              }`}
            />
          </button>
        </div>
        {data && (
          <p className="mt-2 text-[11px] font-medium text-gray-400">
            Currently: {data.zeroCost ? "ON — free providers only" : "OFF — paid providers may be used"}
          </p>
        )}
      </section>

      <section className="mb-5 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="text-base font-semibold">Web search for fact verification</h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Used by the Web search toggle and by Max Accuracy Mode to verify factual claims. Both Tavily and Brave Search
          offer genuinely free API tiers. The key is encrypted before storage and never exposed to the frontend.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            value={searchProvider}
            onChange={(e) => setSearchProvider(e.target.value)}
            className="rounded-lg border border-gray-200 bg-transparent px-2.5 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
          >
            <option value="tavily">Tavily (free tier)</option>
            <option value="brave">Brave Search (free tier)</option>
          </select>
          <input
            type="password"
            value={searchKey}
            onChange={(e) => setSearchKey(e.target.value)}
            placeholder={data?.search.connected ? "Key saved — enter a new one to replace" : "API key"}
            className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
          />
          <button onClick={saveSearch} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover">
            Save
          </button>
          {data?.search.connected && (
            <button onClick={clearSearch} className="rounded-lg border border-gray-200 px-3 py-2 text-sm transition-colors hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800">
              Disconnect
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-gray-400">
          Free keys:{" "}
          <a href="https://tavily.com" target="_blank" rel="noreferrer" className="underline">
            tavily.com
          </a>{" "}
          ·{" "}
          <a href="https://brave.com/search/api/" target="_blank" rel="noreferrer" className="underline">
            brave.com/search/api
          </a>
          {data?.search.connected
            ? " — Status: connected"
            : " — Status: not connected. Without a key, web search and claim verification automatically use anonymous Wikipedia search (official public API, no key, no cost)."}
        </p>
      </section>

      <section className="mb-5 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="text-base font-semibold">Maximum Accuracy participants</h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Upper bound on how many models answer in parallel in Max Accuracy Mode. All connected free models are eligible
          up to this limit.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <input
            type="number"
            min={1}
            value={maxParticipants}
            onChange={(e) => setMaxParticipants(e.target.value)}
            className="w-24 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
          />
          <button onClick={saveMaxParticipants} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover">
            Save
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Appearance</h2>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Switch between light and dark theme.</p>
          </div>
          <ThemeToggle />
        </div>
      </section>
    </div>
  );
}
