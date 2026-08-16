window.__ModuleLoader__.load({
  id: 'dsh-wsl-idea',
  factory: (require) => {
    const React = require('react')
    const jsx = require('react/jsx-runtime')

    const inputStyle = { minHeight: 32, padding: '0 9px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l1)', background: 'var(--dsw-alias-bg-base)', color: 'inherit', outline: 'none' }
    const buttonStyle = { minHeight: 32, padding: '0 12px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l1)', background: 'var(--dsw-alias-bg-base)', color: 'inherit', cursor: 'pointer' }
    const primaryButtonStyle = { ...buttonStyle, background: 'var(--dsw-alias-interactive-bg-brand)', color: 'white', borderColor: 'transparent' }

    function toWorkspacePath(distro, linuxPath) {
      const clean = String(linuxPath || '/').replace(/^\/+/, '').replace(/\//g, '\\')
      const root = String(window.__DSH_WSL_WORKSPACE_ROOT__ || 'C:\\Users\\Public\\dsh-wsl-workspaces')
      return `${root}\\${distro}\\${clean || 'root'}`
    }

    function WslPicker({ workspaces }) {
      const [open, setOpen] = React.useState(false)
      const [distros, setDistros] = React.useState([])
      const [distro, setDistro] = React.useState('Ubuntu')
      const [linuxPath, setLinuxPath] = React.useState('/home')
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState('')
      const snapshot = React.useSyncExternalStore(workspaces.list.subscribe, workspaces.list.getSnapshot, workspaces.list.getSnapshot)
      const refresh = async () => {
        try {
          const response = await fetch('/plugins/dsh-wsl-idea/distros')
          const list = await response.json()
          setDistros(Array.isArray(list) ? list : [])
          if (list?.[0]?.name) setDistro(list[0].name)
        } catch { setMessage('无法读取 WSL 发行版') }
      }
      React.useEffect(() => { if (open) refresh() }, [open])
      const pickLocal = async () => {
        setBusy(true); setMessage('')
        try {
          document.querySelector('button[aria-label="选择工作区"]')?.click()
          setOpen(false)
        } catch (error) { setMessage(error.message || '本机工作区创建失败') } finally { setBusy(false) }
      }
      const pickWsl = async () => {
        setBusy(true); setMessage('')
        try {
          const response = await fetch(`/plugins/dsh-wsl-idea/prepare?distro=${encodeURIComponent(distro)}&path=${encodeURIComponent(linuxPath)}`)
          if (!response.ok) throw new Error('无法准备 WSL 工作区')
          const prepared = await response.json()
          const path = prepared.workspacePath || toWorkspacePath(distro, linuxPath)
          const workspace = await workspaces.create({ path })
          await workspaces.startSession(workspace.workspaceId)
          setOpen(false)
        } catch (error) { setMessage(error.message || 'WSL 工作区创建失败') } finally { setBusy(false) }
      }
      return jsx.jsxs('div', { style: { position: 'relative', display: 'inline-flex', margin: '0 6px' }, children: [
        jsx.jsx('button', { type: 'button', onClick: () => setOpen(v => !v), style: buttonStyle, title: '选择本机或 WSL 工作区', children: '选择工作区 ▾' }),
        open && jsx.jsxs('div', { style: { position: 'absolute', zIndex: 50, top: 38, right: 0, width: 310, padding: 10, border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8, background: 'var(--dsw-alias-bg-elevated)', boxShadow: '0 8px 24px #0003' }, children: [
          jsx.jsx('div', { style: { fontWeight: 600, marginBottom: 8 }, children: '工作区类型' }),
          jsx.jsx('button', { type: 'button', disabled: busy, onClick: pickLocal, style: { ...buttonStyle, width: '100%', textAlign: 'left', marginBottom: 8 }, children: '本机工作区 · 选择文件夹' }),
          jsx.jsx('div', { style: { fontWeight: 600, margin: '4px 0 6px' }, children: 'WSL 工作区' }),
          jsx.jsx('select', { value: distro, onChange: e => setDistro(e.target.value), style: { ...inputStyle, width: '100%', boxSizing: 'border-box', marginBottom: 6 }, children: (distros.length ? distros : [{ name: distro }]).map(item => jsx.jsx('option', { value: item.name, children: `${item.name}${item.version ? ` · WSL${item.version}` : ''}` }, item.name)) }),
          jsx.jsx('input', { value: linuxPath, onChange: e => setLinuxPath(e.target.value), placeholder: '/home/user/project', style: { ...inputStyle, width: '100%', boxSizing: 'border-box', marginBottom: 7 } }),
          jsx.jsx('button', { type: 'button', disabled: busy, onClick: pickWsl, style: { ...primaryButtonStyle, width: '100%' }, children: busy ? '连接中…' : '连接 WSL 工作区' }),
          message && jsx.jsx('div', { style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 12, marginTop: 7 }, children: message }),
          snapshot.items.length > 0 && jsx.jsx('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 11, marginTop: 8 }, children: `当前已注册 ${snapshot.items.length} 个工作区，本机与 WSL 可自由切换` })
        ] })
      ] })
    }

    function WslSidebarEntry({ workspaces }) {
      const snapshot = React.useSyncExternalStore(workspaces.list.subscribe, workspaces.list.getSnapshot, workspaces.list.getSnapshot)
      const wsl = snapshot.items.filter(item => /(?:^\\\\wsl\.|[\\/]dsh-wsl-workspaces[\\/])/i.test(String(item.path || '')))
      const renamed = React.useRef(new Set())
      React.useEffect(() => {
        for (const item of snapshot.items) {
          const path = String(item.path || '')
          const isWsl = /(?:^\\\\wsl\.|[\\/]dsh-wsl-workspaces[\\/])/i.test(path)
          if (renamed.current.has(item.workspaceId)) continue
          const current = String(item.title || '')
          const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
          const leaf = parts.at(-1) || current || '工作区'
          const marker = parts.findIndex(part => part.toLowerCase() === 'dsh-wsl-workspaces')
          const distro = isWsl ? (marker >= 0 ? parts[marker + 1] : parts[1]) || 'WSL' : ''
          const next = isWsl ? `WSL · ${distro} · ${leaf}` : `本机 · ${leaf}`
          if (current !== next) {
            renamed.current.add(item.workspaceId)
            workspaces.rename(item.workspaceId, next).catch(() => renamed.current.delete(item.workspaceId))
          } else renamed.current.add(item.workspaceId)
        }
      }, [snapshot.items])
      if (!wsl.length) return null
      return jsx.jsxs('div', { style: { width: '100%', padding: '8px', boxSizing: 'border-box' }, children: [
        jsx.jsx('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, padding: '3px 4px 5px' }, children: 'WSL 工作区' }),
        wsl.map(item => jsx.jsx('button', { type: 'button', onClick: () => workspaces.startSession(item.workspaceId), title: item.path, style: { display: 'block', width: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left', ...buttonStyle, marginBottom: 4 }, children: String(item.title || '').startsWith('WSL ·') ? item.title : `WSL · ${item.title || item.path}` }, item.workspaceId))
      ] })
    }

    function apply(ctx) {
      const workspaces = ctx.workspaces
      ctx.slots.inject('conversation.hero.workspace', () => ctx.slots.register({ name: 'conversation.hero.workspace', id: 'dsh-wsl-idea-picker', priority: -10 }, props => jsx.jsx(WslPicker, { ...props, workspaces })))
      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({ name: 'sidebar.footer.action', id: 'dsh-wsl-idea-sidebar', order: 10 }, () => jsx.jsx(WslSidebarEntry, { workspaces })))
    }
    return { apply, inject: ['slots', 'workspaces'] }
  }
})
