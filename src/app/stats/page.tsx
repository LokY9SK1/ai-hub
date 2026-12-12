"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";

interface AccountStats {
  name: string;
  enabled: boolean;
  connected: boolean;
  tokensIn: number;
  tokensOut: number;
  cost: number;
  requests: number;
  failures: number;
  rateLimits: number;
  circuitOpen: boolean;
  cooldownUntil: string | null;
  lastError: string | null;
  lastRateInfo: { remainingRequests?: number; remainingTokens?: number; limitRequests?: number; limitTokens?: number } | null;
}

interface StatsData {
  total: { tokensIn: number; tokensOut: number; cost: number; requests: number; failures: number; rateLimits: number };
  providers: Array<{
    name: string;
    slug: string;
    custom: boolean;
    modelCount: number;
    accounts: AccountStats[];
  }>;
  recentEvents: Array<{
    at: string;
    account: string;
    modelId: string;
    tokensIn: number;
    tokensOut: number;
    cost: number;
    success: boolean;
    status: number | null;
    error: string | null;
  }>;
}

function fmt(n: number) {
  return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

export default function StatsPage() {
  const [data, setData] = useState<StatsData | null>(null);
  const [zeroCost, setZeroCost] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => {});
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setZeroCost(Boolean(d.zeroCost)))
      .catch(() => {});
  }, []);

  const cards = data
    ? [
        { label: "Requests", value: fmt(data.total.requests) },
        { label: "Tokens in / out", value: `${fmt(data.total.tokensIn)} / ${fmt(data.total.tokensOut)}` },
        { label: "Estimated cost", value: `$${data.total.cost.toFixed(4)}` },
        { label: "Failures / rate-limits", value: `${data.total.failures} / ${data.total.rateLimits}` },
      ]
    : [];

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-800">
        <Link href="/" className="text-sm font-medium text-gray-500 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100">
          ← Back to chat
        </Link>
        <ThemeToggle />
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-2xl font-semibold">Usage &amp; Statistics</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Token consumption and estimated spend, tracked from actual API usage. Costs are AI Hub estimates based on
          catalog pricing (custom/free-tier models default to $0 until pricing is configured) — never fabricated
          provider reports. Quota numbers marked “provider-reported” come from provider rate-limit response headers and
          are only shown when a provider actually exposes them.
        </p>

        {zeroCost !== null && (
          <p
            className={`mt-3 rounded-lg px-3 py-2 text-xs font-medium ${
              zeroCost
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
            }`}
          >
            {zeroCost
              ? "Zero Cost mode is ON — only genuinely free providers are used; paid APIs are blocked."
              : "Zero Cost mode is OFF — paid providers may be used. You can re-enable it in Settings."}
          </p>
        )}

        {!data ? (
          <p className="mt-8 text-sm text-gray-400">Loading…</p>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {cards.map((c) => (
                <div key={c.label} className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
                  <p className="text-xs text-gray-400">{c.label}</p>
                  <p className="mt-1 text-xl font-semibold">{c.value}</p>
                </div>
              ))}
            </div>

            <h2 className="mt-8 text-lg font-semibold">Accounts by provider</h2>
            <div className="mt-3 space-y-3">
              {data.providers.map((p) => (
                <div key={p.slug} className="overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-800">
                  <div className="flex items-center justify-between bg-gray-50 px-4 py-2.5 text-sm font-medium dark:bg-gray-900">
                    <span>{p.name}</span>
                    <span className="text-xs text-gray-400">{p.modelCount} model(s) enabled</span>
                  </div>
                  <table className="w-full text-sm">
                    <thead className="text-left text-[11px] uppercase tracking-wider text-gray-400">
                      <tr>
                        <th className="px-4 py-2">Account</th>
                        <th className="px-4 py-2">Status</th>
                        <th className="px-4 py-2 text-right">Requests</th>
                        <th className="px-4 py-2 text-right">Tokens</th>
                        <th className="px-4 py-2 text-right">Est. cost</th>
                        <th className="px-4 py-2 text-right">Fail / RL</th>
                        <th className="px-4 py-2 text-right">Provider-reported quota</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white text-xs dark:divide-gray-800 dark:bg-gray-950">
                      {p.accounts.length === 0 && (
                        <tr>
                          <td colSpan={7} className="px-4 py-3 text-gray-400">
                            No accounts connected
                          </td>
                        </tr>
                      )}
                      {p.accounts.map((a, i) => (
                        <tr key={i}>
                          <td className="px-4 py-2.5 font-medium">{a.name}</td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                a.circuitOpen
                                  ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                                  : a.connected && a.enabled
                                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                                    : "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                              }`}
                            >
                              {a.circuitOpen ? "Cooling down" : a.connected && a.enabled ? "Available" : "Disabled"}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right">{fmt(a.requests)}</td>
                          <td className="px-4 py-2.5 text-right">{fmt(a.tokensIn + a.tokensOut)}</td>
                          <td className="px-4 py-2.5 text-right">${a.cost.toFixed(4)}</td>
                          <td className={`px-4 py-2.5 text-right ${a.failures + a.rateLimits > 0 ? "text-amber-600 dark:text-amber-400" : ""}`}>
                            {a.failures} / {a.rateLimits}
                          </td>
                          <td className="px-4 py-2.5 text-right text-gray-400">
                            {a.lastRateInfo?.remainingRequests !== undefined
                              ? `${a.lastRateInfo.remainingRequests} req${
                                  a.lastRateInfo.remainingTokens !== undefined ? ` · ${a.lastRateInfo.remainingTokens} tok` : ""
                                }`
                              : "not exposed"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>

            <h2 className="mt-8 text-lg font-semibold">Recent request history (30 days)</h2>
            <div className="mt-3 overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-800">
              <table className="w-full text-xs">
                <thead className="bg-gray-50 text-left uppercase tracking-wider text-gray-400 dark:bg-gray-900">
                  <tr>
                    <th className="px-4 py-2">When</th>
                    <th className="px-4 py-2">Account</th>
                    <th className="px-4 py-2">Model</th>
                    <th className="px-4 py-2 text-right">Tokens</th>
                    <th className="px-4 py-2 text-right">Est. cost</th>
                    <th className="px-4 py-2">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-800 dark:bg-gray-950">
                  {data.recentEvents.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-3 text-gray-400">
                        No requests yet
                      </td>
                    </tr>
                  )}
                  {data.recentEvents.map((e, i) => (
                    <tr key={i}>
                      <td className="px-4 py-2 text-gray-500">{new Date(e.at).toLocaleString()}</td>
                      <td className="px-4 py-2 font-medium">{e.account}</td>
                      <td className="px-4 py-2 text-gray-500">{e.modelId}</td>
                      <td className="px-4 py-2 text-right">{fmt(e.tokensIn + e.tokensOut)}</td>
                      <td className="px-4 py-2 text-right">${e.cost.toFixed(5)}</td>
                      <td className="px-4 py-2">
                        {e.success ? (
                          <span className="text-emerald-600 dark:text-emerald-400">Success</span>
                        ) : (
                          <span className="text-red-600 dark:text-red-400" title={e.error ?? ""}>
                            Failed{e.status ? ` (${e.status})` : ""}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
