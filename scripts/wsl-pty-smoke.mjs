import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { routeTerminalSpawn } from '../lib/wsl.js'

const [distro, linuxPath = '/'] = process.argv.slice(2)
if (!distro) {
  console.error('Usage: node scripts/wsl-pty-smoke.mjs <distro> [linux-path]')
  process.exit(2)
}

const profilePackage = process.env.DSH_DESKTOP_PROFILE
  || join(homedir(), '.dsh', 'profiles', 'desktop', 'package.json')
const requireFromProfile = createRequire(profilePackage)
const pty = requireFromProfile('node-pty')
const spec = routeTerminalSpawn({
  cwd: `\\\\wsl.localhost\\${distro}${linuxPath.replaceAll('/', '\\')}`,
  argv: ['D:/Program Files/Git/usr/bin/bash.exe', '--noprofile', '--norc', '-i'],
  env: {
    TERM: 'dumb',
    PS1: 'dsh> ',
    PROMPT_COMMAND: 'printf "\\033]133;D;%s\\007" "$?"',
  },
  rows: 40,
  cols: 160,
}, { hostCwd: process.cwd() })

const terminal = pty.spawn(spec.argv[0], spec.argv.slice(1), {
  name: 'dumb',
  rows: spec.rows,
  cols: spec.cols,
  cwd: spec.cwd,
  env: process.env,
})

let output = ''
let sent = false
terminal.onData((chunk) => {
  output += chunk
  if (!sent && output.includes('dsh> ')) {
    sent = true
    terminal.write('printf "cwd=%s\\n" "$PWD"; exit\r')
  }
})

const result = await new Promise((resolve) => {
  const timer = setTimeout(() => {
    console.error(`PTY smoke test timed out:\n${JSON.stringify(output)}`)
    terminal.kill()
    process.exit(1)
  }, 10000)
  terminal.onExit((event) => {
    clearTimeout(timer)
    resolve(event)
  })
})

if (!output.includes('\u001b]133;D;')) throw new Error(`controlled prompt marker missing:\n${JSON.stringify(output)}`)
if (!output.includes(`cwd=${linuxPath}`)) throw new Error(`WSL cwd is incorrect:\n${JSON.stringify(output)}`)
console.log(JSON.stringify({ result, distro, cwd: linuxPath, promptMarker: true }))
terminal.kill()
process.exit(0)
