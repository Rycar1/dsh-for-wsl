import { defineTool } from '@deepseek-ai/dsh-tools'
import { stat } from 'node:fs/promises'
import {
  WSL,
  normalizeLinuxPath,
  parseDistroList,
  routeShellInvocation,
  routeTerminalSpawn,
  toWslPath,
  toWslUncPath,
  validateDistroName,
} from './wsl.js'

const name = 'dsh-wsl-idea'
const inject = ['tools', 'webServer', 'shell', 'subprocess']
const SHELL_PATCHED = Symbol.for('dsh-wsl-idea.shell-patched')
const TERMINAL_PATCHED = Symbol.for('dsh-wsl-idea.terminal-patched')

function patchShell(shell) {
  if (!shell || shell[SHELL_PATCHED] || typeof shell.runArgv !== 'function') return () => {}
  const originalRunArgv = shell.runArgv.bind(shell)
  const originalStartArgv = typeof shell.startArgv === 'function' ? shell.startArgv.bind(shell) : undefined
  const runArgv = (spec, argv) => {
    const routed = routeShellInvocation(spec, argv)
    return originalRunArgv(routed.spec, routed.argv)
  }
  const startArgv = originalStartArgv && ((spec, argv) => {
    const routed = routeShellInvocation(spec, argv)
    return originalStartArgv(routed.spec, routed.argv)
  })
  shell.runArgv = runArgv
  if (startArgv) shell.startArgv = startArgv
  shell[SHELL_PATCHED] = { runArgv, startArgv }
  return () => {
    if (shell.runArgv === runArgv) shell.runArgv = originalRunArgv
    if (startArgv && shell.startArgv === startArgv) shell.startArgv = originalStartArgv
    if (shell[SHELL_PATCHED]?.runArgv === runArgv) delete shell[SHELL_PATCHED]
  }
}

function patchTerminal(subprocess) {
  if (!subprocess || subprocess[TERMINAL_PATCHED] || typeof subprocess.spawnTerminal !== 'function') return () => {}
  const original = subprocess.spawnTerminal.bind(subprocess)
  const spawnTerminal = (spec) => original(routeTerminalSpawn(spec))
  subprocess.spawnTerminal = spawnTerminal
  subprocess[TERMINAL_PATCHED] = { spawnTerminal }
  return () => {
    if (subprocess.spawnTerminal === spawnTerminal) subprocess.spawnTerminal = original
    if (subprocess[TERMINAL_PATCHED]?.spawnTerminal === spawnTerminal) delete subprocess[TERMINAL_PATCHED]
  }
}

function sessionCwd(exec) {
  return exec?.agent?.session?.header?.cwd || process.cwd()
}

async function run(ctx, exec, argv, timeoutMs = 120000) {
  const handle = ctx.subprocess.spawn({
    argv,
    cwd: argv[0] === WSL ? process.cwd() : sessionCwd(exec),
    stdio: {
      stdin: 'ignore',
      stdout: { maxBytes: 262144 },
      stderr: { maxBytes: 262144 },
    },
    graceMs: 3000,
    signal: exec?.signal,
  })
  let timer
  let timedOut = false
  if (timeoutMs > 0) timer = setTimeout(() => { timedOut = true; void handle.terminate() }, timeoutMs)
  const outcome = await handle.done
  if (timer !== undefined) clearTimeout(timer)
  const stdout = handle.collected.stdout?.readFrom(0).text || ''
  const stderr = handle.collected.stderr?.readFrom(0).text || ''
  return { exitCode: outcome.exitCode ?? -1, stdout, stderr, timedOut }
}

function render(value) {
  const status = value.timedOut ? '[timed out]' : `[exit code: ${value.exitCode}]`
  return [{ type: 'text', text: `${value.stdout}${value.stderr}${status}` }]
}

function tool(ctx, toolName, description, parameters, execute) {
  return ctx.tools.register(defineTool({
    name: toolName,
    description,
    parameters,
    output: { schema: { type: 'object', additionalProperties: true }, render },
    async execute(args, exec) { return execute(args, exec) },
  }))
}

function json(res, status, value, head = false) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(head ? undefined : body)
}

function apply(ctx) {
  const disposers = [patchShell(ctx.shell), patchTerminal(ctx.subprocess)]
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/plugins/dsh-wsl-idea/prepare',
    handler: async (req, res) => {
      if (req.method !== 'GET') { res.writeHead(405); res.end(); return }
      try {
        const request = new URL(req.url, 'http://localhost')
        const distro = validateDistroName(request.searchParams.get('distro'))
        const linuxPath = normalizeLinuxPath(request.searchParams.get('path') || '/')
        const created = await run(ctx, {}, [WSL, '--distribution', distro, '--exec', 'mkdir', '-p', '--', linuxPath])
        if (created.exitCode !== 0) throw new Error(created.stderr || 'failed to create WSL directory')
        const workspacePath = toWslUncPath(distro, linuxPath)
        if (!(await stat(workspacePath)).isDirectory()) throw new Error('WSL directory is not accessible from Windows')
        json(res, 200, { workspacePath, distro, linuxPath })
      } catch (error) {
        json(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }))
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/plugins/dsh-wsl-idea/distros',
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return }
      try {
        const result = await run(ctx, {}, [WSL, '--list', '--verbose'])
        json(res, 200, parseDistroList(`${result.stdout}\n${result.stderr}`), req.method === 'HEAD')
      } catch (error) {
        json(res, 500, { error: error instanceof Error ? error.message : String(error) }, req.method === 'HEAD')
      }
    },
  }))
  disposers.push(tool(ctx, 'wsl_list_distros', 'List installed WSL distributions and their state.', {},
    async (_args, exec) => run(ctx, exec, [WSL, '--list', '--verbose'])))

  disposers.push(tool(ctx, 'wsl_workspace', 'Create or inspect a coding workspace inside a WSL distribution.', {
    path: { type: 'string', description: 'Linux path or Windows path to map through /mnt.', required: true },
    distro: { type: 'string', description: 'WSL distribution name, default Ubuntu.' },
    initializeGit: { type: 'boolean', description: 'Initialize a Git repository when missing.' },
  }, async (args, exec) => {
    const distro = validateDistroName(args.distro || 'Ubuntu')
    const path = toWslPath(args.path)
    const init = args.initializeGit === false ? '' : 'if [ ! -d .git ]; then git init; fi; '
    const command = `mkdir -p -- ${JSON.stringify(path)} && cd -- ${JSON.stringify(path)} && ${init}printf 'workspace=%s\\n' "$PWD"`
    return run(ctx, exec, [WSL, '--distribution', distro, '--exec', 'bash', '-lc', command])
  }))

  disposers.push(tool(ctx, 'wsl_run', 'Run a coding or build command inside a WSL workspace.', {
    command: { type: 'string', description: 'Command to run in WSL.', required: true },
    path: { type: 'string', description: 'Linux path or Windows path.', required: true },
    distro: { type: 'string', description: 'WSL distribution name, default Ubuntu.' },
    timeoutMs: { type: 'number', description: 'Timeout in milliseconds.' },
  }, async (args, exec) => {
    const distro = validateDistroName(args.distro || 'Ubuntu')
    const path = toWslPath(args.path)
    return run(ctx, exec, [WSL, '--distribution', distro, '--cd', path, '--exec', 'bash', '-lc', args.command], args.timeoutMs || 120000)
  }))
  return () => disposers.reverse().forEach((dispose) => dispose())
}

export { apply, inject, name, patchShell, patchTerminal }
export default { apply, inject, name }
