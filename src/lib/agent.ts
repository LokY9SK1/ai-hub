import { promises as fs } from 'fs'
import path from 'path'
import { db } from '@/lib/db'
import { completeOnce, selectCandidates } from '@/lib/orchestrator'
import type { ChatMessage } from '@/lib/providers/types'
import { parseJsonSafe } from '@/lib/providers/types'
import { fetchPage, multiSearch } from '@/lib/research'
import { runCommand } from '@/lib/agent-commands'

export type AgentPermission = 'readonly' | 'ask' | 'authorized'

export interface AgentEvent {
  type: 'task' | 'plan' | 'step' | 'tool' | 'tool_result' | 'confirm_request' | 'summary' | 'done' | 'error'
  taskId?: string
  plan?: Array<{ title: string; tool?: string; args?: Record<string, unknown> }>
  step?: { index: number; title: string }
  tool?: string
  args?: Record<string, unknown>
  result?: unknown
  confirmId?: string
  summary?: string
  message?: string
}

function safeWorkspacePath(workspace: string, relative: string): string {
  const target = path.resolve(workspace, relative)
  if (target !== workspace && !target.startsWith(workspace + path.sep)) {
    throw new Error('Path escapes the workspace')
  }
  return target
}

async function assertRealPathInside(workspace: string, target: string): Promise<void> {
  try {
    const real = await fs.realpath(target)
    const realWorkspace = await fs.realpath(workspace)
    if (real !== realWorkspace && !real.startsWith(realWorkspace + path.sep)) {
      throw new Error('Path escapes the workspace via a symbolic link')
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('escapes the workspace')) throw err
  }
}

async function listFilesRecursive(root: string, dir = '', depth = 0): Promise<string[]> {
  if (depth > 5) return []
  const entries = await fs.readdir(path.join(root, dir), { withFileTypes: true })
  const files: string[] = []
  for (const e of entries) {
    if (e.name.startsWith('.')) continue
    const rel = dir ? path.join(dir, e.name) : e.name
    if (e.isDirectory()) files.push(...(await listFilesRecursive(root, rel, depth + 1)))
    else files.push(rel)
  }
  return files
}


interface ToolContext {
  workspace: string
  permission: AgentPermission
  signal?: AbortSignal
  requestConfirm: (tool: string, args: Record<string, unknown>) => Promise<boolean>
  collected: { searches: number; pages: number; filesRead: number; filesWritten: number; commandsRun: number }
}

async function executeTool(
  tool: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<unknown> {
  const str = (key: string) => (typeof args[key] === 'string' ? (args[key] as string) : '')

  switch (tool) {
    case 'search_web': {
      const query = str('query').slice(0, 250)
      if (!query) throw new Error('query is required')
      const outcome = await multiSearch([query], { signal: ctx.signal, perQueryDelayMs: 0 })
      ctx.collected.searches++
      return outcome.results.slice(0, 6).map((r) => ({ title: r.title, url: r.url, snippet: r.snippet.slice(0, 300) }))
    }
    case 'read_page': {
      const page = await fetchPage(str('url').slice(0, 500), ctx.signal)
      ctx.collected.pages++
      return { title: page.title, url: page.url, publishedDate: page.publishedDate, text: page.text.slice(0, 6000) }
    }
    case 'list_files': {
      const rel = str('path') || '.'
      const files = await listFilesRecursive(ctx.workspace, rel === '.' ? '' : rel)
      return files.slice(0, 200)
    }
    case 'read_file': {
      const target = safeWorkspacePath(ctx.workspace, str('path'))
      const stat = await fs.stat(target)
      if (stat.size > 5_000_000) throw new Error('File too large to read (max 5 MB)')
      await assertRealPathInside(ctx.workspace, target)
      const content = await fs.readFile(target, 'utf8')
      ctx.collected.filesRead++
      return content.slice(0, 30_000)
    }
    case 'write_file': {
      if (ctx.permission === 'readonly') throw new Error('write_file requires at least "ask" permission')
      const target = safeWorkspacePath(ctx.workspace, str('path'))
      const content = typeof args.content === 'string' ? args.content : ''
      if (content.length > 200_000) throw new Error('content too large (max 200 KB)')
      const approved = ctx.permission === 'authorized' ? true : await ctx.requestConfirm('write_file', args)
      if (!approved) throw new Error('The user declined this file change.')
      await fs.mkdir(path.dirname(target), { recursive: true })
      await assertRealPathInside(ctx.workspace, target)
      await fs.writeFile(target, content, 'utf8')
      ctx.collected.filesWritten++
      return { written: str('path'), bytes: Buffer.byteLength(content) }
    }
    case 'delete_file': {
      if (ctx.permission !== 'authorized') throw new Error('delete_file requires "authorized" permission')
      const target = safeWorkspacePath(ctx.workspace, str('path'))
      await assertRealPathInside(ctx.workspace, target)
      const stat = await fs.stat(target)
      if (stat.isDirectory()) throw new Error('Refusing to delete a directory; only files can be deleted')
      const approved = await ctx.requestConfirm('delete_file', args)
      if (!approved) throw new Error('The user declined this deletion.')
      await fs.unlink(target)
      return { deleted: str('path') }
    }
    case 'run_command': {
      if (ctx.permission !== 'authorized') throw new Error('run_command requires "authorized" permission')
      const command = str('command').slice(0, 300)
      const approved = await ctx.requestConfirm('run_command', args)
      if (!approved) throw new Error('The user declined this command.')
      const result = await runCommand(ctx.workspace, command, ctx.signal)
      ctx.collected.commandsRun++
      return result
    }
    default:
      throw new Error(`Unknown tool: ${tool}`)
  }
}

const DESTRUCTIVE_TOOLS = new Set(['delete_file', 'run_command'])

async function askLLM(messages: ChatMessage[], scope: string | undefined, signal?: AbortSignal, onStatus?: (t: string) => void): Promise<string> {
  const candidates = await selectCandidates({ taskType: 'reasoning', complexity: 4, limit: 3, scope: (scope as 'auto' | 'anonymous' | 'mine' | undefined) ?? 'auto' })
  if (candidates.length === 0) throw new Error('No AI model is available for the agent. Connect an account or start Ollama.')
  const completion = await completeOnce(messages, candidates, signal, onStatus)
  return completion.text
}

function fallbackPlan(goal: string): Array<{ title: string; tool?: string; args?: Record<string, unknown> }> {
  return [
    { title: 'Research the task online', tool: 'search_web', args: { query: goal.slice(0, 200) } },
    { title: 'Summarize findings and propose next steps', tool: 'summarize' },
  ]
}

export async function* runAgent(
  goal: string,
  opts: { permission: AgentPermission; workspace: string; projectId?: string | null; scope?: string; signal?: AbortSignal }
): AsyncGenerator<AgentEvent> {
  const task = await db.agentTask.create({
    data: {
      goal,
      status: 'running',
      permission: opts.permission,
      projectId: opts.projectId ?? null,
      workspace: path.relative(process.cwd(), opts.workspace),
    },
  })
  yield { type: 'task', taskId: task.id }

  const log: Array<Record<string, unknown>> = []
  const collected = { searches: 0, pages: 0, filesRead: 0, filesWritten: 0, commandsRun: 0 }
  const logPush = (entry: Record<string, unknown>) => {
    log.push({ at: new Date().toISOString(), ...entry })
  }

  try {
    await fs.mkdir(opts.workspace, { recursive: true })

    let plan: Array<{ title: string; tool?: string; args?: Record<string, unknown> }>
    try {
      const text = await askLLM(
        [
          {
            role: 'user',
            content:
              `You are an autonomous task agent. Create an execution plan for this goal as ONLY JSON, no markdown:\n` +
              `{"steps":[{"title":"...","tool":"search_web|read_page|list_files|read_file|write_file|run_command|summarize","args":{}}]}\n` +
              `Available tools: search_web {query}, read_page {url}, list_files {path}, read_file {path}` +
              (opts.permission === 'readonly' ? '' : `, write_file {path, content}`) +
              (opts.permission === 'authorized' ? `, run_command {command}, delete_file {path}` : '') +
              `. Use "summarize" as the final step. Keep it under 8 steps.\nGoal: ${goal}`,
          },
        ],
        opts.scope,
        opts.signal
      )
      const parsed = parseJsonSafe<{ steps?: Array<{ title?: string; tool?: string; args?: Record<string, unknown> }> }>(text)
      plan =
        parsed?.steps && Array.isArray(parsed.steps) && parsed.steps.length > 0
          ? parsed.steps
              .filter((s) => typeof s.title === 'string')
              .slice(0, 8)
              .map((s) => ({
                title: s.title!.slice(0, 200),
                ...(s.tool && typeof s.tool === 'string' ? { tool: s.tool } : {}),
                ...(s.args && typeof s.args === 'object' ? { args: s.args } : {}),
              }))
          : fallbackPlan(goal)
    } catch (err) {
      if (opts.signal?.aborted) throw err
      plan = fallbackPlan(goal)
    }

    await db.agentTask.update({ where: { id: task.id }, data: { plan: JSON.stringify(plan) } })
    yield { type: 'plan', taskId: task.id, plan }
    logPush({ event: 'plan', steps: plan.map((s) => s.title) })

    const context: string[] = []
    let summary = ''

    for (let i = 0; i < plan.length; i++) {
      if (opts.signal?.aborted) throw new Error('Task cancelled')
      const step = plan[i]
      yield { type: 'step', taskId: task.id, step: { index: i, title: step.title } }
      logPush({ event: 'step_start', index: i, title: step.title })

      if (!step.tool || step.tool === 'summarize') {
        const ctxSummary = context.join('\n\n').slice(0, 12_000)
        const files = await listFilesRecursive(opts.workspace).catch(() => [])
        summary = await askLLM(
          [
            {
              role: 'user',
              content:
                `You are an autonomous agent. Goal: "${goal}".\n\nExecution log:\n${plan.map((s, n) => `${n + 1}. ${s.title}`).join('\n')}\n\n` +
                `Collected information:\n${ctxSummary || '(nothing collected)'}\n\nFiles in workspace: ${files.slice(0, 50).join(', ') || '(empty)'}\n\n` +
                `Write the final result: what was done, key findings, files created or changed (if any), and what remains. Be concrete and factual; do not invent work that was not performed.`,
            },
          ],
          opts.scope,
          opts.signal
        )
        logPush({ event: 'summary' })
        continue
      }

      const args = (step.args && typeof step.args === 'object' ? step.args : {}) as Record<string, unknown>
      if (DESTRUCTIVE_TOOLS.has(step.tool) || (step.tool === 'write_file' && opts.permission !== 'authorized')) {
        const confirmId = `${task.id}:${i}`
        yield { type: 'confirm_request', taskId: task.id, confirmId, tool: step.tool, args }
        const approved = await new Promise<boolean>((resolve) => {
          pendingConfirmations.set(confirmId, resolve)
          const cleanup = () => pendingConfirmations.delete(confirmId)
          opts.signal?.addEventListener('abort', () => {
            cleanup()
            resolve(false)
          }, { once: true })
          setTimeout(() => {
            if (pendingConfirmations.has(confirmId)) {
              cleanup()
              resolve(false)
            }
          }, 10 * 60_000)
        })
        if (!approved) {
          logPush({ event: 'declined', tool: step.tool })
          yield { type: 'tool_result', taskId: task.id, tool: step.tool, result: { declined: true } }
          continue
        }
      }

      try {
        const result = await executeTool(
          step.tool,
          args,
          {
            workspace: opts.workspace,
            permission: opts.permission,
            signal: opts.signal,
            collected,
            requestConfirm: async () => {
              // already confirmed by the pre-step gate above; secondary confirmations are not needed
              return opts.permission === 'authorized'
            },
          }
        )
        context.push(`Step "${step.title}" (${step.tool}) result:\n${JSON.stringify(result).slice(0, 4000)}`)
        yield { type: 'tool_result', taskId: task.id, tool: step.tool, result }
        logPush({ event: 'tool_result', tool: step.tool, ok: true })
      } catch (err) {
        const message = err instanceof Error ? err.message : 'tool failed'
        context.push(`Step "${step.title}" (${step.tool}) FAILED: ${message}`)
        yield { type: 'tool_result', taskId: task.id, tool: step.tool, result: { error: message } }
        logPush({ event: 'tool_result', tool: step.tool, ok: false, error: message.slice(0, 200) })
      }
    }

    if (!summary) {
      summary = `Task steps executed: ${plan.map((s) => s.title).join('; ')}. Searches: ${collected.searches}, pages read: ${collected.pages}, files written: ${collected.filesWritten}, commands run: ${collected.commandsRun}.`
    }

    await db.agentTask.update({
      where: { id: task.id },
      data: { status: 'done', log: JSON.stringify(log), result: summary },
    })
    yield { type: 'summary', taskId: task.id, summary }
    yield { type: 'done', taskId: task.id }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    const cancelled = opts.signal?.aborted || message === 'Task cancelled'
    await db.agentTask.update({
      where: { id: task.id },
      data: { status: cancelled ? 'cancelled' : 'error', log: JSON.stringify(log), error: message.slice(0, 500) },
    })
    yield { type: 'error', taskId: task.id, message: cancelled ? 'Task cancelled.' : message }
  }
}

const pendingConfirmations = new Map<string, (approved: boolean) => void>()

export function resolveConfirmation(confirmId: string, approved: boolean): boolean {
  const resolver = pendingConfirmations.get(confirmId)
  if (!resolver) return false
  pendingConfirmations.delete(confirmId)
  resolver(approved)
  return true
}
