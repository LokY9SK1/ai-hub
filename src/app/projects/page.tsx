"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface Project {
  id: string;
  name: string;
  description: string | null;
  chatCount: number;
  updatedAt: string;
}

interface ProjectFile {
  path: string;
  size: number;
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<Project | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [newFile, setNewFile] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch("/api/projects");
      if (res.ok) setProjects((await res.json()).projects ?? []);
    } catch {}
  }, []);

  const loadFiles = useCallback(async (projectId: string) => {
    try {
      const res = await fetch(`/api/projects/${projectId}/files`);
      if (res.ok) setFiles((await res.json()).files ?? []);
    } catch {}
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (selected) loadFiles(selected.id);
    else {
      setFiles([]);
      setOpenFile(null);
    }
  }, [selected, loadFiles]);

  async function create() {
    setError(null);
    if (!name.trim()) return;
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description: description.trim() || undefined }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Failed to create the project.");
      return;
    }
    setName("");
    setDescription("");
    loadProjects();
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this project? Conversations are kept but unlinked; project files on disk remain.")) return;
    await fetch(`/api/projects/${id}`, { method: "DELETE" }).catch(() => {});
    if (selected?.id === id) setSelected(null);
    loadProjects();
  }

  async function saveFile() {
    if (!selected || !newFile.trim()) return;
    setError(null);
    const res = await fetch(`/api/projects/${selected.id}/files`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: newFile.trim(), content: fileContent }),
    }).catch(() => null);
    if (!res?.ok) {
      const d = await res?.json().catch(() => null);
      setError(d?.error ?? "Failed to save the file.");
      return;
    }
    setNewFile("");
    setFileContent("");
    setOpenFile(null);
    loadFiles(selected.id);
  }

  async function viewFile(path: string) {
    if (!selected) return;
    const res = await fetch(`/api/projects/${selected.id}/files?file=${encodeURIComponent(path)}`).catch(() => null);
    if (!res?.ok) return;
    const d = await res.json();
    setOpenFile(path);
    setNewFile(path);
    setFileContent(d.content ?? "");
  }

  async function deleteFile(path: string) {
    if (!selected) return;
    await fetch(`/api/projects/${selected.id}/files?file=${encodeURIComponent(path)}`, { method: "DELETE" }).catch(() => {});
    if (openFile === path) {
      setOpenFile(null);
      setNewFile("");
      setFileContent("");
    }
    loadFiles(selected.id);
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">📁 Projects</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Organize conversations, research and agent work. Each project has its own file workspace used by agents.
          </p>
        </div>
        <Link href="/" className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm transition-colors hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900">
          ← Back to chat
        </Link>
      </div>

      <div className="mb-6 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
        <h2 className="mb-3 text-sm font-semibold">New project</h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project name"
            className="flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            className="flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
          />
          <button onClick={create} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover">
            Create
          </button>
        </div>
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h2 className="mb-2 text-sm font-semibold">Your projects</h2>
          <div className="space-y-2">
            {projects.length === 0 && <p className="text-sm text-gray-400">No projects yet.</p>}
            {projects.map((p) => (
              <div
                key={p.id}
                className={`rounded-xl border p-3 transition-colors ${
                  selected?.id === p.id
                    ? "border-accent bg-accent/5"
                    : "border-gray-200 bg-white hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:hover:bg-gray-800"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button onClick={() => setSelected(selected?.id === p.id ? null : p)} className="min-w-0 flex-1 text-left">
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    {p.description && <p className="truncate text-xs text-gray-500 dark:text-gray-400">{p.description}</p>}
                    <p className="mt-0.5 text-[10px] text-gray-400">
                      {p.chatCount} linked conversation{p.chatCount === 1 ? "" : "s"} · updated {new Date(p.updatedAt).toLocaleDateString()}
                    </p>
                  </button>
                  <button onClick={() => remove(p.id)} className="shrink-0 rounded px-1.5 py-0.5 text-xs text-red-500 hover:bg-gray-100 dark:hover:bg-gray-800">
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 className="mb-2 text-sm font-semibold">
            {selected ? `Files — ${selected.name}` : "Project files"}
          </h2>
          {!selected ? (
            <p className="text-sm text-gray-400">Select a project to manage its files.</p>
          ) : (
            <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
              <div className="mb-3 space-y-1">
                {files.length === 0 && <p className="text-xs text-gray-400">No files yet — create one below or let an agent do it.</p>}
                {files.map((f) => (
                  <div key={f.path} className="flex items-center justify-between text-xs">
                    <button onClick={() => viewFile(f.path)} className={`truncate underline-offset-2 hover:underline ${openFile === f.path ? "font-semibold text-accent" : ""}`}>
                      {f.path} <span className="text-gray-400">({f.size} B)</span>
                    </button>
                    <button onClick={() => deleteFile(f.path)} className="ml-2 shrink-0 text-red-400 hover:text-red-600">
                      ✕
                    </button>
                  </div>
                ))}
              </div>
              <input
                value={newFile}
                onChange={(e) => setNewFile(e.target.value)}
                placeholder="File path, e.g. notes.md or src/app.py"
                className="mb-2 w-full rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-gray-700"
              />
              <textarea
                value={fileContent}
                onChange={(e) => setFileContent(e.target.value)}
                placeholder="File content"
                rows={6}
                className="mb-2 w-full resize-y rounded-lg border border-gray-200 bg-transparent px-3 py-2 font-mono text-xs outline-none focus:border-accent dark:border-gray-700"
              />
              <button onClick={saveFile} disabled={!newFile.trim()} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50">
                {openFile ? "Save file" : "Create file"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
