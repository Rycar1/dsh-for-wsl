import { defineTool } from '@deepseek-ai/dsh-tools'
import { mkdirSync } from 'node:fs'

const name = 'dsh-wsl-idea'
const inject = ['tools', 'webServer', 'shell']
const WSL = 'C:/Windows/System32/wsl.exe'
const WSL_PATCHED = Symbol.for('dsh-wsl-idea.shell-patched')

function toWslPath(value) {
  const text = String(value || '').replace(/\\/g, '/')
  const drive = /^([A-Za-z]):\/(.*)$/.exec(text)
  return drive ? `/mnt/${drive[1].toLowerCase()}/${drive[2]}` : text
}

function wslWorkspace(value) {
  const text = String(value || '').replace(/\\/g, '/')
  const shadow = /\/dsh-wsl-workspaces\/([^/]+)(\/.*)?$/i.exec(text)
  if (shadow) return { distro: shadow[1], path: shadow[2] === '/root' ? '/' : shadow[2] || '/' }
  const match = /^\/\/wsl(?:\.localhost|\$)\/([^/]+)(\/.*)?$/i.exec(text)
  if (!match) return undefined
  return { distro: match[1], path: match[2] || '/' }
}

function patchShell(shell) {
  if (!shell || shell[WSL_PATCHED] || typeof shell.runArgv !== 'function') return
  const originalRunArgv = shell.runArgv.bind(shell)
  const originalStartArgv = typeof shell.startArgv === 'function' ? shell.startArgv.bind(shell) : undefined
  const route = (spec, argv) => {
    const workspace = wslWorkspace(spec?.workdir)
    if (!workspace || !Array.isArray(argv) || argv.length < 1) return { spec, argv }
    const command = argv[argv.length - 1] === undefined ? '' : String(argv[argv.length - 1])
    return {
      spec: { ...spec, workdir: process.cwd() },
      argv: [WSL, '-d', workspace.distro, '--cd', workspace.path, '--', 'bash', '-lc', command],
    }
  }
  shell.runArgv = (spec, argv) => {
    const routed = route(spec, argv)
    return originalRunArgv(routed.spec, routed.argv)
  }
  if (originalStartArgv) shell.startArgv = (spec, argv) => {
    const routed = route(spec, argv)
    return originalStartArgv(routed.spec, routed.argv)
  }
  shell[WSL_PATCHED] = true
}

function sessionCwd(exec) {
  return exec?.agent?.session?.header?.cwd || process.cwd()
}

async function run(ctx, exec, argv, timeoutMs = 120000) {
  const subprocess = ctx.get('subprocess')
  if (subprocess === undefined) throw new Error(`${name}: subprocess service unavailable`)
  const handle = subprocess.spawn({
    argv,
    cwd: sessionCwd(exec),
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

function apply(ctx) {
  const disposers = []
  mkdirSync('C:/Users/Public/dsh-wsl-workspaces', { recursive: true })
  patchShell(ctx.shell)
  disposers.push(ctx.webServer.register({
    kind: 'exact',
    path: '/plugins/dsh-wsl-idea/prepare',
    handler: async (req, res) => {
      if (req.method !== 'GET') { res.writeHead(405); res.end(); return }
      try {
        const request = new URL(req.url, 'http://localhost')
        const distro = String(request.searchParams.get('distro') || '').trim()
        const linuxPath = String(request.searchParams.get('path') || '/').replace(/\\/g, '/')
        if (!/^[A-Za-z0-9._-]+$/.test(distro)) throw new Error('invalid WSL distribution')
        const parts = linuxPath.split('/').filter(part => part && part !== '.' && part !== '..')
        const workspacePath = ['C:', 'Users', 'Public', 'dsh-wsl-workspaces', distro, ...(parts.length ? parts : ['root'])].join('/')
        mkdirSync(workspacePath, { recursive: true })
        const created = await run(ctx, {}, [WSL, '-d', distro, '--', 'mkdir', '-p', '--', linuxPath])
        if (created.exitCode !== 0) throw new Error(created.stderr || 'failed to create WSL directory')
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ workspacePath: workspacePath.replace(/\//g, '\\') }))
      } catch (error) {
        res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: error.message }))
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
        const text = `${result.stdout}\n${result.stderr}`.replace(/\0/g, '').replace(/\r/g, '')
        const items = text.split('\n').map(line => {
          const match = /^\s*[>*]?\s*(\S.*?)\s+(Running|Stopped)\s+([12])\s*$/.exec(line)
          return match ? { name: match[1].trim(), state: match[2], version: Number(match[3]) } : null
        }).filter(Boolean)
        const body = JSON.stringify(items)
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(body)
      } catch (error) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: error.message })) }
    },
  }))
  disposers.push(tool(ctx, 'wsl_list_distros', 'List installed WSL distributions and their state.', {},
    async (_args, exec) => run(ctx, exec, [WSL, '--list', '--verbose'])))

  disposers.push(tool(ctx, 'wsl_workspace', 'Create or inspect a WSL-backed coding workspace. The Windows path is mapped to /mnt/<drive> and the directory is created when missing.', {
    path: { type: 'string', description: 'Windows workspace path, for example D:\\work\\demo.', required: true },
    distro: { type: 'string', description: 'WSL distribution name, default Ubuntu.' },
    initializeGit: { type: 'boolean', description: 'Initialize a Git repository when missing.' },
  }, async (args, exec) => {
    const distro = args.distro || 'Ubuntu'
    const path = toWslPath(args.path)
    const init = args.initializeGit === false ? '' : 'if [ ! -d .git ]; then git init; fi; '
    const command = `mkdir -p -- ${JSON.stringify(path)} && cd -- ${JSON.stringify(path)} && ${init}printf 'workspace=%s\\n' "$PWD"`
    return run(ctx, exec, [WSL, '-d', distro, '--', 'bash', '-lc', command])
  }))

  disposers.push(tool(ctx, 'wsl_run', 'Run a coding or build command inside a selected WSL workspace.', {
    command: { type: 'string', description: 'Command to run in WSL.', required: true },
    path: { type: 'string', description: 'Windows workspace path.', required: true },
    distro: { type: 'string', description: 'WSL distribution name, default Ubuntu.' },
    timeoutMs: { type: 'number', description: 'Timeout in milliseconds.' },
  }, async (args, exec) => {
    const distro = args.distro || 'Ubuntu'
    const path = toWslPath(args.path)
    const command = `cd -- ${JSON.stringify(path)} && ${args.command}`
    return run(ctx, exec, [WSL, '-d', distro, '--cd', path, '--', 'bash', '-lc', command], args.timeoutMs || 120000)
  }))
  return () => disposers.forEach((dispose) => dispose())
}

export { name, inject, apply }
export default { name, inject, apply }
