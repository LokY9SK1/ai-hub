"use client";

import { useEffect, useRef, useState } from "react";

export interface ModelOption {
  key: string;
  providerName: string;
  label: string;
  modelId: string;
  providerSlug: string;
}

export type Mode = "fast" | "max";

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function Composer({
  value,
  onChange,
  onSend,
  disabled,
  streaming,
  onStop,
  models,
  mode,
  onModeChange,
  selectedModel,
  onModelSelect,
  onFileContent,
  status,
  webSearch,
  onWebSearchChange,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  disabled: boolean;
  streaming: boolean;
  onStop: () => void;
  models: ModelOption[];
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  selectedModel: string;
  onModelSelect: (key: string) => void;
  onFileContent: (name: string, content: string) => void;
  status: string | null;
  webSearch: boolean;
  onWebSearchChange: (on: boolean) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<{ stop: () => void } | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setVoiceSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);

  function toggleMic() {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (e) => {
      const text = Array.from(e.results)
        .map((r) => r[0].transcript)
        .join(" ")
        .trim();
      if (text) onChange((value ? value + " " : "") + text);
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
    };
    rec.onerror = () => {
      setListening(false);
      recRef.current = null;
    };
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!disabled) onSend();
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 512 * 1024) {
      alert("File too large (max 512 KB text).");
      return;
    }
    const text = await file.text();
    onFileContent(file.name, text);
  }

  return (
    <div className="border-t border-gray-200 bg-white/80 px-4 py-3 backdrop-blur dark:border-gray-800 dark:bg-gray-950/80">
      <div className="mx-auto max-w-3xl">
        {status && (
          <p className="mb-2 flex items-center gap-2 text-xs text-indigo-500 dark:text-indigo-400">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-indigo-400" />
            {status}
          </p>
        )}

        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-gray-200 p-0.5 dark:border-gray-700">
            <button
              onClick={() => onModeChange("fast")}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                mode === "fast"
                  ? "bg-accent text-white"
                  : "text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
              }`}
            >
              ⚡ Fast
            </button>
            <button
              onClick={() => onModeChange("max")}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                mode === "max"
                  ? "bg-indigo-600 text-white"
                  : "text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
              }`}
            >
              🎯 Max Accuracy
            </button>
          </div>

          <select
            value={selectedModel}
            onChange={(e) => onModelSelect(e.target.value)}
            className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-600 outline-none transition-colors focus:border-accent dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
          >
            <option value="">Model override: Auto</option>
            {models.map((m) => (
              <option key={m.key} value={m.key}>
                {m.providerName} · {m.label}
              </option>
            ))}
          </select>

          <input ref={fileRef} type="file" accept=".txt,.md,.json,.csv,.ts,.tsx,.js,.py,.html,.css" onChange={handleFile} className="hidden" />
          <button
            onClick={() => fileRef.current?.click()}
            className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs text-gray-500 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-900"
            title="Attach a text file (max 512 KB)"
          >
            📎 Attach
          </button>

          <button
            onClick={() => onWebSearchChange(!webSearch)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              webSearch
                ? "border-accent bg-accent/10 text-accent"
                : "border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-900"
            }`}
            title="Search the web for supporting sources before answering (requires a free Tavily or Brave key in Settings)"
          >
            🔎 Web search {webSearch ? "on" : "off"}
          </button>

          {voiceSupported && (
            <button
              onClick={toggleMic}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                listening
                  ? "border-red-300 bg-red-50 text-red-600 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
                  : "border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-900"
              }`}
              title={listening ? "Stop voice input" : "Voice input (browser speech recognition)"}
            >
              {listening ? "● Listening…" : "🎙 Voice"}
            </button>
          )}

          <button
            onClick={() => {
              const q = value.trim();
              window.location.href = q ? `/research?question=${encodeURIComponent(q)}` : "/research";
            }}
            className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-900"
            title="Open Research mode with this text"
          >
            🔎 Research
          </button>
          <button
            onClick={() => {
              const q = value.trim();
              window.location.href = q ? `/research?question=${encodeURIComponent(q)}&mode=superdeep` : "/research?mode=superdeep";
            }}
            className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-900"
            title="Open SUPERDEEP research with this text"
          >
            🧠 Superdeep
          </button>
          <button
            onClick={() => {
              const q = value.trim();
              window.location.href = q ? `/agent?goal=${encodeURIComponent(q)}` : "/agent";
            }}
            className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-900"
            title="Open the Agent with this task"
          >
            🤖 Agent
          </button>

          {mode === "max" && (
            <span className="hidden text-[11px] text-gray-400 sm:inline">
              Multiple models · independent judge · live verification · synthesis
            </span>
          )}
        </div>

        <div className="flex items-end gap-2 rounded-2xl border border-gray-200 bg-white p-2 shadow-sm focus-within:border-accent dark:border-gray-700 dark:bg-gray-900">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Send a message… (Shift+Enter for newline)"
            rows={1}
            className="max-h-[200px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-gray-400"
          />
          {streaming ? (
            <button
              onClick={onStop}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-gray-800 text-white transition-colors hover:bg-gray-700 dark:bg-gray-200 dark:text-gray-900"
              aria-label="Stop generating"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
            </button>
          ) : (
            <button
              onClick={onSend}
              disabled={disabled}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Send message"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m22 2-7 20-4-9-9-4Z" />
                <path d="M22 2 11 13" />
              </svg>
            </button>
          )}
        </div>
        <p className="mt-1.5 text-center text-[11px] text-gray-400">
          AI Hub routes your request to the best available account. Answers can make mistakes — use Max Accuracy for
          important questions.
        </p>
      </div>
    </div>
  );
}
