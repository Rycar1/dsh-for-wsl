import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import SandboxedFileSystem from '@deepseek-ai/dsh-fs-sandbox'
import { isWslTarget, mapResolveOptions } from './fs.js'
import { mapLegacyWslPath } from './wsl.js'

function uncDelegate(instance) {
  const delegate = Object.create(LocalFileSystem.prototype)
  delegate.config = instance.config
  delegate.internals = { ...instance.internals, platform: 'linux' }
  delegate.locks = new Map()
  return delegate
}

class WslSandboxedFileSystem extends SandboxedFileSystem {
  constructor(ctx, config) {
    super(ctx, config)
    this.wslUncDelegate = uncDelegate(this)
  }

  resolve(path, opts) {
    return super.resolve(mapLegacyWslPath(path), mapResolveOptions(opts))
  }

  mappedPolicy(sandboxPolicy) {
    const policy = sandboxPolicy ?? this.ctx.sandboxPolicy.resolve()
    return { ...policy, workspaceRoot: mapLegacyWslPath(policy.workspaceRoot) }
  }

  async writeText(target, content, expected, signal, sandboxPolicy) {
    const checked = await this.checkedTarget(target, this.mappedPolicy(sandboxPolicy))
    const receiver = isWslTarget(checked) ? this.wslUncDelegate : this
    return LocalFileSystem.prototype.writeText.call(receiver, checked, content, expected, signal)
  }

  async editText(target, edit, expected, signal, sandboxPolicy) {
    const checked = await this.checkedTarget(target, this.mappedPolicy(sandboxPolicy))
    const receiver = isWslTarget(checked) ? this.wslUncDelegate : this
    return LocalFileSystem.prototype.editText.call(receiver, checked, edit, expected, signal)
  }
}

const name = 'fs-wsl-sandbox'

export { WslSandboxedFileSystem, name }
export default WslSandboxedFileSystem
