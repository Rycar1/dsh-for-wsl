import { posix } from 'node:path'

const WSL = 'C:/Windows/System32/wsl.exe'
const DISTRO_PATTERN = /^[A-Za-z0-9._-]+$/

function validateDistroName(value) {
  const distro = String(value || '').trim()
  if (!DISTRO_PATTERN.test(distro)) throw new Error('invalid WSL distribution')
  return distro
}

function normalizeLinuxPath(value) {
  const raw = String(value ?? '/').trim().replace(/\\/g, '/')
  if (raw.includes('\0')) throw new Error('WSL path must not contain NUL')
  if (!raw.startsWith('/')) throw new Error('WSL path must be absolute')
  return posix.normalize(raw)
}

function toWslPath(value) {
  const text = String(value || '').replace(/\\/g, '/')
  const drive = /^([A-Za-z]):\/(.*)$/.exec(text)
  return normalizeLinuxPath(drive ? `/mnt/${drive[1].toLowerCase()}/${drive[2]}` : text)
}

function toWslUncPath(distroValue, linuxPathValue) {
  const distro = validateDistroName(distroValue)
  const linuxPath = normalizeLinuxPath(linuxPathValue)
  const suffix = linuxPath === '/' ? '\\' : linuxPath.replaceAll('/', '\\')
  return `\\\\wsl.localhost\\${distro}${suffix}`
}

function legacyWslWorkspace(value) {
  const text = String(value || '').replace(/\\/g, '/')
  const shadow = /\/dsh-wsl-workspaces\/([^/]+)(\/.*)?$/i.exec(text)
  if (!shadow) return undefined
  try {
    return { distro: validateDistroName(shadow[1]), path: normalizeLinuxPath(shadow[2] || '/') }
  } catch {
    return undefined
  }
}

function mapLegacyWslPath(value) {
  const workspace = legacyWslWorkspace(value)
  return workspace ? toWslUncPath(workspace.distro, workspace.path) : value
}

function wslWorkspace(value) {
  const text = String(value || '').replace(/\\/g, '/')
  const unc = /^\/\/wsl(?:\.localhost|\$)\/([^/]+)(\/.*)?$/i.exec(text)
  if (unc) {
    try {
      return { distro: validateDistroName(unc[1]), path: normalizeLinuxPath(unc[2] || '/') }
    } catch {
      return undefined
    }
  }

  // Compatibility with workspaces created by dsh-wsl-idea < 0.2.0.
  return legacyWslWorkspace(text)
}

function isWslUncPath(value) {
  return /^[/\\]{2}wsl(?:\.localhost|\$)[/\\]/i.test(String(value || ''))
}

function assertFullAccess(spec) {
  const mode = spec?.sandboxPolicy?.mode
  if (mode !== undefined && mode !== 'danger-full-access') {
    throw new Error(`WSL workspaces require danger-full-access, received ${mode}`)
  }
}

function routeShellInvocation(spec, argv, options = {}) {
  const workspace = wslWorkspace(spec?.workdir)
  if (!workspace) return { spec, argv }
  assertFullAccess(spec)
  const command = String(spec?.command ?? '')
  return {
    spec: { ...spec, workdir: options.hostCwd ?? process.cwd() },
    argv: [
      options.wslExecutable ?? WSL,
      '--distribution', workspace.distro,
      '--cd', workspace.path,
      '--exec', 'bash', '-lc', command,
    ],
  }
}

function routeTerminalSpawn(spec, options = {}) {
  const workspace = wslWorkspace(spec?.cwd)
  if (!workspace) return spec
  const environment = Object.entries(spec.env || {})
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`)
  return {
    ...spec,
    cwd: options.hostCwd ?? process.cwd(),
    argv: [
      options.wslExecutable ?? WSL,
      '--distribution', workspace.distro,
      '--cd', workspace.path,
      '--exec', 'env', ...environment,
      'bash', '--noprofile', '--norc', '-i',
    ],
  }
}

function parseDistroList(value) {
  return String(value || '')
    .replace(/\0/g, '')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => {
      const match = /^\s*[>*]?\s*(\S.*?)\s+(Running|Stopped)\s+([12])\s*$/.exec(line)
      return match ? { name: match[1].trim(), state: match[2], version: Number(match[3]) } : null
    })
    .filter((item) => item && !/^docker-desktop(?:-data)?$/i.test(item.name))
}

export {
  WSL,
  isWslUncPath,
  legacyWslWorkspace,
  mapLegacyWslPath,
  normalizeLinuxPath,
  parseDistroList,
  routeShellInvocation,
  routeTerminalSpawn,
  toWslPath,
  toWslUncPath,
  validateDistroName,
  wslWorkspace,
}
