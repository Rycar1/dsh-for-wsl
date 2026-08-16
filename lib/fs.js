import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import { isWslUncPath, mapLegacyWslPath, wslWorkspace } from './wsl.js'

function isWslTarget(target) {
  return isWslUncPath(target?.targetKey)
    || isWslUncPath(target?.displayPath)
    || Boolean(wslWorkspace(target?.targetKey))
    || Boolean(wslWorkspace(target?.displayPath))
}

function mapResolveOptions(opts) {
  if (!opts?.cwd) return opts
  return { ...opts, cwd: mapLegacyWslPath(opts.cwd) }
}

function uncDelegate(instance) {
  const delegate = Object.create(LocalFileSystem.prototype)
  delegate.config = instance.config
  delegate.internals = { ...instance.internals, platform: 'linux' }
  delegate.locks = new Map()
  return delegate
}

class WslLocalFileSystem extends LocalFileSystem {
  constructor(ctx, config) {
    super(ctx, config)
    this.wslUncDelegate = uncDelegate(this)
  }

  resolve(path, opts) {
    return super.resolve(mapLegacyWslPath(path), mapResolveOptions(opts))
  }

  writeText(target, content, expected, signal) {
    if (!isWslTarget(target)) return super.writeText(target, content, expected, signal)
    return LocalFileSystem.prototype.writeText.call(this.wslUncDelegate, target, content, expected, signal)
  }

  editText(target, edit, expected, signal) {
    if (!isWslTarget(target)) return super.editText(target, edit, expected, signal)
    return LocalFileSystem.prototype.editText.call(this.wslUncDelegate, target, edit, expected, signal)
  }
}

const name = 'fs-wsl-local'

export { WslLocalFileSystem, isWslTarget, mapResolveOptions, name }
export default WslLocalFileSystem
