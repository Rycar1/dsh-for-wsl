import assert from 'node:assert/strict'
import test from 'node:test'
import {
  mapLegacyWslPath,
  normalizeLinuxPath,
  parseDistroList,
  routeShellInvocation,
  routeTerminalSpawn,
  toWslPath,
  toWslUncPath,
  wslWorkspace,
} from '../lib/wsl.js'

test('normalizes absolute Linux paths without changing the target', () => {
  assert.equal(normalizeLinuxPath('/home/kali/../project/.'), '/home/project')
  assert.equal(normalizeLinuxPath('/'), '/')
  assert.throws(() => normalizeLinuxPath('home/kali'), /must be absolute/)
  assert.throws(() => normalizeLinuxPath('/home/\0kali'), /must not contain NUL/)
})

test('converts Windows and Linux paths for WSL', () => {
  assert.equal(toWslPath('D:\\work\\demo'), '/mnt/d/work/demo')
  assert.equal(toWslPath('/home/kali'), '/home/kali')
  assert.equal(toWslUncPath('kali-linux', '/home/kali'), '\\\\wsl.localhost\\kali-linux\\home\\kali')
  assert.equal(toWslUncPath('Ubuntu', '/'), '\\\\wsl.localhost\\Ubuntu\\')
})

test('parses UNC and legacy shadow workspaces', () => {
  assert.deepEqual(wslWorkspace('\\\\wsl.localhost\\kali-linux\\home\\kali'), { distro: 'kali-linux', path: '/home/kali' })
  assert.deepEqual(wslWorkspace('C:\\Users\\Public\\dsh-wsl-workspaces\\Ubuntu\\home\\dev'), { distro: 'Ubuntu', path: '/home/dev' })
  assert.equal(wslWorkspace('D:\\workspace'), undefined)
})

test('maps legacy shadow paths to their real WSL UNC location', () => {
  assert.equal(
    mapLegacyWslPath('C:\\Users\\Public\\dsh-wsl-workspaces\\kali-linux\\home\\kali\\project'),
    '\\\\wsl.localhost\\kali-linux\\home\\kali\\project',
  )
  assert.equal(mapLegacyWslPath('C:\\Users\\Rycar\\project'), 'C:\\Users\\Rycar\\project')
})

test('routes the complete shell command rather than the last argv element', () => {
  const spec = {
    command: 'printf "%s\\n" "$PWD"',
    workdir: '\\\\wsl.localhost\\kali-linux\\home\\kali',
    sandboxPolicy: { mode: 'danger-full-access' },
  }
  const routed = routeShellInvocation(spec, ['pwsh.exe', '-Command', 'encoded preamble'], { hostCwd: 'C:\\host', wslExecutable: 'wsl.exe' })
  assert.equal(routed.spec.workdir, 'C:\\host')
  assert.deepEqual(routed.argv, [
    'wsl.exe', '--distribution', 'kali-linux', '--cd', '/home/kali', '--exec', 'bash', '-lc', spec.command,
  ])
})

test('does not route local workspaces and refuses confined WSL execution', () => {
  const argv = ['pwsh.exe', '-Command', 'Get-Location']
  const local = { command: 'Get-Location', workdir: 'D:\\workspace' }
  assert.deepEqual(routeShellInvocation(local, argv), { spec: local, argv })
  assert.throws(() => routeShellInvocation({ command: 'pwd', workdir: '\\\\wsl.localhost\\Ubuntu\\home', sandboxPolicy: { mode: 'workspace-write' } }, ['bash', '-c', 'pwd']), /danger-full-access/)
})

test('routes persistent terminals and forwards the controlled prompt environment', () => {
  const routed = routeTerminalSpawn({
    cwd: '\\\\wsl.localhost\\kali-linux\\home\\kali',
    argv: ['D:/Program Files/Git/usr/bin/bash.exe', '-i'],
    env: { PS1: 'dsh> ', PROMPT_COMMAND: 'printf marker' },
  }, { hostCwd: 'C:\\host', wslExecutable: 'wsl.exe' })
  assert.equal(routed.cwd, 'C:\\host')
  assert.deepEqual(routed.argv.slice(0, 7), ['wsl.exe', '--distribution', 'kali-linux', '--cd', '/home/kali', '--exec', 'env'])
  assert.ok(routed.argv.includes('PS1=dsh> '))
  assert.ok(routed.argv.includes('PROMPT_COMMAND=printf marker'))
  assert.deepEqual(routed.argv.slice(-4), ['bash', '--noprofile', '--norc', '-i'])
})

test('parses the wsl.exe table and hides Docker internal distributions', () => {
  const output = '  NAME                   STATE           VERSION\r\n* kali-linux             Running         2\r\n  docker-desktop         Running         2\r\n  Ubuntu                 Stopped         2\r\n'
  assert.deepEqual(parseDistroList(output), [
    { name: 'kali-linux', state: 'Running', version: 2 },
    { name: 'Ubuntu', state: 'Stopped', version: 2 },
  ])
})
