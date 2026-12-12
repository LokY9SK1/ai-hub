import { spawn } from 'child_process'
import path from 'path'
import { promises as fs } from 'fs'

/**
 * Command execution sandbox for the Agent tool. Pure parsing + a process
 * runner; no shell is ever invoked, so shell injection is structurally
 * impossible. Kept free of app imports so it can be unit-tested in isolation.
 */

const SHELL_METACHARS = /[;|&><`$(){}[\]!*?~#\\\n\r]/

export function tokenizeCommand(command: string): string[] {
  if (SHELL_METACHARS.test(command)) {
    throw new Error('Command contains shell metacharacters, which are not permitted')
  }
  const tokens: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(command))) {
    tokens.push(m[1] ?? m[2] ?? m[3])
  }
  if (tokens.length === 0) throw new Error('Empty command')
  return tokens
}

/**
 * argv-based allowlist. Each rule matches the program plus allowed argument
 * shapes. `cat`/`node`/`python3` file arguments must resolve inside the
 * workspace; path escapes are rejected before anything is spawned.
 */
export function resolveAllowedCommand(workspace: string, tokens: string[]): { cmd: string; args: string[] } {
  const [prog, ...rest] = tokens
  const arg = rest[0] ?? ''
  if (prog === 'npm' && rest[0] === 'test' && rest.length === 1) return { cmd: 'npm', args: ['test'] }
  if (prog === 'npm' && rest[0] === 'run' && ['lint', 'build'].includes(rest[1] ?? '') && rest.length === 2) {
    return { cmd: 'npm', args: ['run', rest[1]] }
  }
  if (prog === 'ls' && rest.length === 0) return { cmd: 'ls', args: [] }
  if (prog === 'ls' && rest.length === 1 && !arg.startsWith('-')) {
    return { cmd: 'ls', args: [resolveInside(workspace, arg)] }
  }
  if (prog === 'cat' && rest.length === 1 && !arg.startsWith('-')) {
    return { cmd: 'cat', args: [resolveInside(workspace, arg)] }
  }
  if ((prog === 'node' || prog === 'python3') && rest.length === 1 && !arg.startsWith('-')) {
    return { cmd: prog, args: [resolveInside(workspace, arg)] }
  }
  throw new Error(
    'Command not allowed. Permitted: npm test, npm run lint, npm run build, ls, cat <workspace file>, node <workspace script>, python3 <workspace script>'
  )
}

export function resolveInside(workspace: string, relative: string): string {
  const target = path.resolve(workspace, relative)
  if (target !== workspace && !target.startsWith(workspace + path.sep)) {
    throw new Error('Path escapes the workspace')
  }
  return target
}

/**
 * Workspace path containment for agent file tools. Resolves `..` segments
 * and rejects anything outside the workspace root.
 */
export function safeWorkspacePath(workspace: string, relative: string): string {
  return resolveInside(workspace, relative)
}

/**
 * Symlink-traversal protection: if the target exists, its real path (after
 * resolving any symlinks, including symlinked parent directories) must still
 * be inside the real workspace. Missing targets pass; the caller's own
 * containment check on the lexical path applies.
 */
export async function assertRealPathInside(workspace: string, target: string): Promise<void> {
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

export async function listFilesRecursive(root: string, dir = '', depth = 0): Promise<string[]> {
  if (depth > 5) return []
  const entries = await fs.readdir(path.join(root, dir), { withFileTypes: true })
  const files: string[] = []
  for (const e of entries) {
    if (e.name.startsWith('.')) continue
    if (e.isSymbolicLink()) continue
    const rel = dir ? path.join(dir, e.name) : e.name
    if (e.isDirectory()) files.push(...(await listFilesRecursive(root, rel, depth + 1)))
    else files.push(rel)
  }
  return files
}

export async function runCommand(
  workspace: string,
  command: string,
  signal?: AbortSignal
): Promise<{ stdout: string; stderr: string; code: number | null }> {
  const { cmd, args } = resolveAllowedCommand(workspace, tokenizeCommand(command.trim().slice(0, 300)))
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: workspace,
      shell: false,
      timeout: 60_000,
      env: { ...process.env, AIHUB_SANDBOX: '1' },
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      child.kill('SIGTERM')
      setTimeout(() => {
        if (!child.killed) child.kill('SIGKILL')
      }, 2000)
      reject(new Error('Command cancelled'))
    }
    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    child.stdout?.on('data', (d) => (stdout = (stdout + d).slice(-8000)))
    child.stderr?.on('data', (d) => (stderr = (stderr + d).slice(-4000)))
    child.on('error', (err) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      reject(err)
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      resolve({ stdout, stderr, code })
    })
  })
}
