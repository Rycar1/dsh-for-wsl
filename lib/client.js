window.__ModuleLoader__.load({
  id: 'dsh-wsl-idea',
  factory: (require) => {
    const React = require('react')
    const jsx = require('react/jsx-runtime')

    const inputStyle = {
      boxSizing: 'border-box',
      width: '100%',
      minHeight: 36,
      padding: '0 10px',
      borderRadius: 6,
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'var(--dsw-alias-bg-base)',
      color: 'inherit',
      outline: 'none',
    }
    const buttonStyle = {
      minHeight: 36,
      padding: '0 12px',
      borderRadius: 6,
      border: '1px solid var(--dsw-alias-border-l1)',
      background: 'var(--dsw-alias-bg-base)',
      color: 'inherit',
      cursor: 'pointer',
    }
    const primaryButtonStyle = {
      ...buttonStyle,
      background: 'var(--dsw-alias-interactive-bg-brand)',
      color: 'white',
      borderColor: 'transparent',
    }
    const subtleTextStyle = {
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: 12,
      lineHeight: '18px',
    }

    function errorText(error) {
      return error instanceof Error ? error.message : String(error)
    }

    function WslDirectoryFlow(props) {
      const {
        open,
        busy,
        onPicked,
        onCancel,
        listDirectory,
        createDirectory,
      } = props
      const [mode, setMode] = React.useState('source')
      const [distros, setDistros] = React.useState([])
      const [distro, setDistro] = React.useState('')
      const [linuxPath, setLinuxPath] = React.useState('/home')
      const [loadingDistros, setLoadingDistros] = React.useState(false)
      const [actionBusy, setActionBusy] = React.useState(false)
      const [message, setMessage] = React.useState('')
      const [listing, setListing] = React.useState(null)
      const [wslListing, setWslListing] = React.useState(null)
      const [pathDraft, setPathDraft] = React.useState('')
      const [wslPathDraft, setWslPathDraft] = React.useState('/')
      const [localLoading, setLocalLoading] = React.useState(false)
      const [wslLoading, setWslLoading] = React.useState(false)
      const [showHidden, setShowHidden] = React.useState(false)
      const [newFolderOpen, setNewFolderOpen] = React.useState(false)
      const [newFolderName, setNewFolderName] = React.useState('')
      const browseAbort = React.useRef(null)
      const inert = Boolean(busy || actionBusy)

      const loadDirectory = React.useCallback(async (path) => {
        browseAbort.current?.abort()
        const controller = new AbortController()
        browseAbort.current = controller
        setLocalLoading(true)
        setMessage('')
        try {
          const next = await listDirectory(path || undefined, controller.signal)
          if (controller.signal.aborted) return
          setListing(next)
          setPathDraft(next.path)
        } catch (error) {
          if (!controller.signal.aborted) setMessage(errorText(error))
        } finally {
          if (!controller.signal.aborted) setLocalLoading(false)
        }
      }, [listDirectory])

      const normalizeWslLinuxPath = (value) => {
        const text = String(value || '/').replace(/\\/g, '/')
        return text.startsWith('/') ? text : `/${text}`
      }
      const wslUncPath = (selectedDistro, path) => {
        const linuxPath = normalizeWslLinuxPath(path)
        const suffix = linuxPath === '/' ? '\\' : linuxPath.replaceAll('/', '\\')
        return `\\\\wsl.localhost\\${selectedDistro}${suffix}`
      }
      const wslLinuxPathFromUnc = (value, selectedDistro) => {
        const normalized = String(value || '').replace(/\\/g, '/')
        const prefixes = [`//wsl.localhost/${selectedDistro}`, `//wsl$/${selectedDistro}`]
        const prefix = prefixes.find((candidate) => normalized.toLowerCase().startsWith(candidate.toLowerCase()))
        return prefix === undefined ? normalized : normalized.slice(prefix.length) || '/'
      }
      const loadWslDirectory = React.useCallback(async (path, selectedDistro = distro) => {
        if (!selectedDistro) return
        browseAbort.current?.abort()
        const controller = new AbortController()
        browseAbort.current = controller
        setWslLoading(true)
        setMessage('')
        try {
          const linuxPath = normalizeWslLinuxPath(path)
          const next = await listDirectory(wslUncPath(selectedDistro, linuxPath), controller.signal)
          if (controller.signal.aborted) return
          setWslListing(next)
          setWslPathDraft(linuxPath)
          setLinuxPath(linuxPath)
        } catch (error) {
          if (!controller.signal.aborted) setMessage(errorText(error))
        } finally {
          if (!controller.signal.aborted) setWslLoading(false)
        }
      }, [distro, listDirectory])

      React.useEffect(() => {
        if (!open) {
          browseAbort.current?.abort()
          return
        }
        let alive = true
        setMode('source')
        setMessage('')
        setListing(null)
        setWslListing(null)
        setPathDraft('')
        setWslPathDraft('/')
        setShowHidden(false)
        setNewFolderOpen(false)
        setLoadingDistros(true)
        fetch('/plugins/dsh-wsl-idea/distros')
          .then(async (response) => {
            const value = await response.json()
            if (!response.ok) throw new Error(value?.error || '无法读取 WSL 发行版')
            return value
          })
          .then((items) => {
            if (!alive) return
            const list = Array.isArray(items) ? items : []
            setDistros(list)
            setDistro((current) => list.some((item) => item.name === current) ? current : list[0]?.name || '')
          })
          .catch((error) => { if (alive) setMessage(errorText(error)) })
          .finally(() => { if (alive) setLoadingDistros(false) })
        return () => {
          alive = false
          browseAbort.current?.abort()
        }
      }, [open])

      React.useEffect(() => {
        if (!open) return
        const keydown = (event) => {
          if (event.key !== 'Escape' || inert) return
          if (newFolderOpen) {
            setNewFolderOpen(false)
          } else if (mode === 'local' || mode === 'wsl') {
            setMode('source')
          } else {
            onCancel()
          }
        }
        window.addEventListener('keydown', keydown)
        return () => window.removeEventListener('keydown', keydown)
      }, [open, inert, mode, newFolderOpen, onCancel])

      if (!open) return null

      const openLocal = () => {
        setMode('local')
        setMessage('')
        setListing(null)
        void loadDirectory()
      }
      const openWslBrowser = (selectedDistro = distro) => {
        if (!selectedDistro) { setMessage('没有可用的 WSL 发行版'); return }
        setDistro(selectedDistro)
        setMode('wsl')
        setMessage('')
        setWslListing(null)
        setWslPathDraft('/')
        void loadWslDirectory('/', selectedDistro)
      }
      const pickWsl = async () => {
        if (!distro) { setMessage('没有可用的 WSL 发行版'); return }
        setActionBusy(true)
        setMessage('')
        try {
          const response = await fetch(`/plugins/dsh-wsl-idea/prepare?distro=${encodeURIComponent(distro)}&path=${encodeURIComponent(linuxPath)}`)
          const prepared = await response.json()
          if (!response.ok) throw new Error(prepared?.error || '无法准备 WSL 工作区')
          onPicked(prepared.workspacePath)
        } catch (error) {
          setMessage(errorText(error))
        } finally {
          setActionBusy(false)
        }
      }
      const submitPath = (event) => {
        event.preventDefault()
        if (pathDraft.trim()) void loadDirectory(pathDraft.trim())
      }
      const submitWslPath = (event) => {
        event.preventDefault()
        if (wslPathDraft.trim()) void loadWslDirectory(wslPathDraft.trim())
      }
      const createFolder = async (event) => {
        event.preventDefault()
        if (!listing || !newFolderName.trim()) return
        setActionBusy(true)
        setMessage('')
        try {
          const path = await createDirectory(listing.path, newFolderName.trim())
          setNewFolderOpen(false)
          setNewFolderName('')
          await loadDirectory(path)
        } catch (error) {
          setMessage(errorText(error))
        } finally {
          setActionBusy(false)
        }
      }
      const entries = listing?.entries?.filter((entry) => showHidden || !entry.hidden) || []
      const parent = listing?.crumbs?.at(-2)
      const wslEntries = wslListing?.entries?.filter((entry) => showHidden || !entry.hidden) || []
      const wslParent = wslPathDraft === '/' ? null : wslPathDraft.slice(0, wslPathDraft.lastIndexOf('/')) || '/'
      const wslCrumbs = ['/']
      let wslCrumbPath = ''
      for (const part of wslPathDraft.split('/').filter(Boolean)) {
        wslCrumbPath += `/${part}`
        wslCrumbs.push(wslCrumbPath)
      }

      return jsx.jsx('div', {
        role: 'presentation',
        onMouseDown: (event) => { if (event.target === event.currentTarget && !inert) onCancel() },
        style: {
          position: 'fixed',
          zIndex: 1000,
          inset: 0,
          display: 'grid',
          placeItems: 'center',
          padding: 16,
          background: '#0007',
        },
        children: jsx.jsxs('section', {
          role: 'dialog',
          'aria-modal': true,
          'aria-labelledby': 'dsh-wsl-picker-title',
          style: {
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            width: 'min(600px, 100%)',
            maxHeight: 'min(640px, calc(100vh - 32px))',
            overflow: 'hidden',
            border: '1px solid var(--dsw-alias-border-l1)',
            borderRadius: 8,
            background: 'var(--dsw-alias-bg-elevated)',
            boxShadow: '0 18px 48px #0006',
          },
          children: [
            jsx.jsxs('header', { style: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 52, padding: '0 16px', borderBottom: '1px solid var(--dsw-alias-border-l1)' }, children: [
              mode !== 'source' && jsx.jsx('button', { type: 'button', disabled: inert, onClick: () => setMode('source'), title: '返回工作区类型', 'aria-label': '返回工作区类型', style: { ...buttonStyle, width: 32, minHeight: 32, padding: 0, fontSize: 18 }, children: '‹' }),
              jsx.jsx('h2', { id: 'dsh-wsl-picker-title', style: { flex: 1, margin: 0, fontSize: 15, lineHeight: '22px' }, children: mode === 'local' ? '选择本机工作区' : mode === 'wsl' ? `浏览 WSL-${distro} 文件夹` : '添加工作区' }),
              jsx.jsx('button', { type: 'button', disabled: inert, onClick: onCancel, title: '关闭', 'aria-label': '关闭', style: { ...buttonStyle, width: 32, minHeight: 32, padding: 0, fontSize: 16 }, children: 'X' }),
            ] }),
            mode === 'source' && jsx.jsxs('div', { style: { padding: 16, overflowY: 'auto' }, children: [
              jsx.jsx('div', { style: { marginBottom: 7, ...subtleTextStyle }, children: '本机工作区' }),
              jsx.jsxs('button', { type: 'button', disabled: inert, onClick: openLocal, style: { ...buttonStyle, display: 'flex', alignItems: 'center', width: '100%', textAlign: 'left', marginBottom: 18 }, children: [
                jsx.jsx('span', { style: { flex: 1, fontWeight: 500 }, children: '浏览 Windows 文件夹' }),
                jsx.jsx('span', { style: subtleTextStyle, children: '本机' }),
              ] }),
              jsx.jsx('div', { style: { marginBottom: 7, ...subtleTextStyle }, children: 'WSL 工作区' }),
              loadingDistros && jsx.jsx('div', { role: 'status', style: { padding: '10px 0', ...subtleTextStyle }, children: '正在读取 WSL 发行版…' }),
              !loadingDistros && distros.length === 0 && jsx.jsx('div', { style: { padding: '10px 0', ...subtleTextStyle }, children: '没有检测到 WSL 发行版' }),
              distros.length > 0 && jsx.jsx('div', { role: 'radiogroup', 'aria-label': 'WSL 发行版', style: { display: 'grid', gap: 6, marginBottom: 12 }, children:
                distros.map((item) => jsx.jsxs('button', {
                  key: item.name,
                  type: 'button',
                  role: 'radio',
                  'aria-checked': distro === item.name,
                  disabled: inert,
                  onClick: () => openWslBrowser(item.name),
                  style: {
                    ...buttonStyle,
                    display: 'flex',
                    alignItems: 'center',
                    width: '100%',
                    textAlign: 'left',
                    borderColor: distro === item.name ? 'var(--dsw-alias-interactive-border-brand)' : 'var(--dsw-alias-border-l1)',
                    background: distro === item.name ? 'var(--dsw-alias-interactive-bg-selected)' : 'var(--dsw-alias-bg-base)',
                  },
                  children: [
                    jsx.jsx('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 }, children: item.name }),
                    jsx.jsx('span', { style: subtleTextStyle, children: `WSL${item.version} · ${item.state}` }),
                  ],
                }))
              }),
              distros.length > 0 && jsx.jsxs(React.Fragment, { children: [
                jsx.jsx('label', { htmlFor: 'dsh-wsl-linux-path', style: { display: 'block', marginBottom: 6, ...subtleTextStyle }, children: 'Linux 路径' }),
                jsx.jsx('input', { id: 'dsh-wsl-linux-path', value: linuxPath, disabled: inert, onChange: (event) => setLinuxPath(event.target.value), placeholder: '/home/user/project', style: { ...inputStyle, marginBottom: 10 } }),
                jsx.jsx('button', { type: 'button', disabled: inert || !distro || !linuxPath.trim(), onClick: pickWsl, style: { ...primaryButtonStyle, width: '100%' }, children: actionBusy ? '正在连接…' : `连接 ${distro}` }),
              ] }),
              message && jsx.jsx('div', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 12, marginTop: 9, lineHeight: '18px' }, children: message }),
            ] }),
            mode === 'local' && jsx.jsxs(React.Fragment, { children: [
              jsx.jsxs('form', { onSubmit: submitPath, style: { display: 'flex', gap: 8, padding: '12px 16px', borderBottom: '1px solid var(--dsw-alias-border-l1)' }, children: [
                jsx.jsx('input', { 'aria-label': '本机文件夹路径', value: pathDraft, disabled: inert, onChange: (event) => setPathDraft(event.target.value), style: inputStyle }),
                jsx.jsx('button', { type: 'submit', disabled: inert || !pathDraft.trim(), style: buttonStyle, children: '转到' }),
              ] }),
              listing && jsx.jsx('nav', { 'aria-label': '路径', style: { display: 'flex', gap: 4, padding: '8px 16px', overflowX: 'auto', borderBottom: '1px solid var(--dsw-alias-border-l1)' }, children:
                listing.crumbs.map((crumb, index) => jsx.jsxs(React.Fragment, { children: [
                  index > 0 && jsx.jsx('span', { style: subtleTextStyle, children: '>' }),
                  jsx.jsx('button', { type: 'button', disabled: inert, onClick: () => void loadDirectory(crumb.path), style: { border: 0, padding: '2px 4px', color: 'inherit', background: 'transparent', cursor: 'pointer', whiteSpace: 'nowrap', fontSize: 12 }, children: crumb.path === listing.home ? '主目录' : crumb.name }),
                ] }, crumb.path))
              }),
              jsx.jsxs('div', { style: { flex: '1 1 auto', minHeight: 180, padding: 12, overflowY: 'auto' }, children: [
                localLoading && jsx.jsx('div', { role: 'status', style: { padding: 8, ...subtleTextStyle }, children: '正在读取文件夹…' }),
                !localLoading && parent && jsx.jsx('button', { type: 'button', disabled: inert, onClick: () => void loadDirectory(parent.path), style: { ...buttonStyle, width: '100%', marginBottom: 4, textAlign: 'left' }, children: '..' }),
                !localLoading && entries.map((entry) => jsx.jsx('button', { type: 'button', disabled: inert, onClick: () => void loadDirectory(entry.path), title: entry.path, style: { ...buttonStyle, display: 'block', width: '100%', marginBottom: 4, overflow: 'hidden', textAlign: 'left', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, children: entry.name }, entry.path)),
                !localLoading && listing && entries.length === 0 && jsx.jsx('div', { style: { padding: 8, ...subtleTextStyle }, children: '此文件夹中没有子文件夹' }),
                message && jsx.jsx('div', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 12, padding: 8, lineHeight: '18px' }, children: message }),
              ] }),
              newFolderOpen && jsx.jsxs('form', { onSubmit: createFolder, style: { display: 'flex', gap: 8, padding: '10px 16px', borderTop: '1px solid var(--dsw-alias-border-l1)' }, children: [
                jsx.jsx('input', { autoFocus: true, 'aria-label': '新文件夹名称', value: newFolderName, disabled: inert, onChange: (event) => setNewFolderName(event.target.value), placeholder: '新文件夹名称', style: inputStyle }),
                jsx.jsx('button', { type: 'submit', disabled: inert || !newFolderName.trim(), style: primaryButtonStyle, children: '创建' }),
                jsx.jsx('button', { type: 'button', disabled: inert, onClick: () => setNewFolderOpen(false), style: buttonStyle, children: '取消' }),
              ] }),
              jsx.jsxs('footer', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '12px 16px', borderTop: '1px solid var(--dsw-alias-border-l1)' }, children: [
                jsx.jsx('button', { type: 'button', disabled: inert || !listing, onClick: () => { setNewFolderName(''); setNewFolderOpen(true) }, style: buttonStyle, children: '新建文件夹' }),
                jsx.jsx('button', { type: 'button', 'aria-pressed': showHidden, disabled: inert, onClick: () => setShowHidden((value) => !value), style: { ...buttonStyle, borderColor: showHidden ? 'var(--dsw-alias-interactive-border-brand)' : 'var(--dsw-alias-border-l1)' }, children: '显示隐藏文件' }),
                jsx.jsx('span', { style: { flex: 1 } }),
                jsx.jsx('button', { type: 'button', disabled: inert, onClick: onCancel, style: buttonStyle, children: '取消' }),
                jsx.jsx('button', { type: 'button', disabled: inert || !listing || localLoading, onClick: () => onPicked(listing.path), style: primaryButtonStyle, children: busy ? '正在添加…' : '选择当前文件夹' }),
              ] }),
            ] }),
            mode === 'wsl' && jsx.jsxs(React.Fragment, { children: [
              jsx.jsxs('form', { onSubmit: submitWslPath, style: { display: 'flex', gap: 8, padding: '12px 16px', borderBottom: '1px solid var(--dsw-alias-border-l1)' }, children: [
                jsx.jsx('input', { 'aria-label': 'WSL Linux 文件夹路径', value: wslPathDraft, disabled: inert, onChange: (event) => setWslPathDraft(event.target.value), style: inputStyle }),
                jsx.jsx('button', { type: 'submit', disabled: inert || !wslPathDraft.trim(), style: buttonStyle, children: '转到' }),
              ] }),
              jsx.jsx('nav', { 'aria-label': 'WSL 路径', style: { display: 'flex', gap: 4, padding: '8px 16px', overflowX: 'auto', borderBottom: '1px solid var(--dsw-alias-border-l1)' }, children:
                wslCrumbs.map((crumb) => jsx.jsxs(React.Fragment, { children: [
                  crumb !== '/' && jsx.jsx('span', { style: subtleTextStyle, children: '>' }),
                  jsx.jsx('button', { type: 'button', disabled: inert, onClick: () => void loadWslDirectory(crumb), style: { border: 0, padding: '2px 4px', color: 'inherit', background: 'transparent', cursor: 'pointer', whiteSpace: 'nowrap', fontSize: 12 }, children: crumb === '/' ? '/' : crumb.split('/').at(-1) }, crumb),
                ] }, crumb))
              }),
              jsx.jsxs('div', { style: { flex: '1 1 auto', minHeight: 240, padding: 12, overflowY: 'auto' }, children: [
                wslLoading && jsx.jsx('div', { role: 'status', style: { padding: 8, ...subtleTextStyle }, children: '正在读取 WSL 文件夹…' }),
                !wslLoading && wslParent && jsx.jsx('button', { type: 'button', disabled: inert, onClick: () => void loadWslDirectory(wslParent), style: { ...buttonStyle, width: '100%', marginBottom: 4, textAlign: 'left' }, children: '..' }),
                !wslLoading && wslEntries.map((entry) => jsx.jsx('button', { type: 'button', disabled: inert, onClick: () => void loadWslDirectory(wslLinuxPathFromUnc(entry.path, distro)), title: entry.name, style: { ...buttonStyle, display: 'block', width: '100%', marginBottom: 4, overflow: 'hidden', textAlign: 'left', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, children: `目录 · ${entry.name}` }, entry.path)),
                !wslLoading && wslListing && wslEntries.length === 0 && jsx.jsx('div', { style: { padding: 8, ...subtleTextStyle }, children: '此文件夹中没有子文件夹' }),
                message && jsx.jsx('div', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 12, padding: 8, lineHeight: '18px' }, children: message }),
              ] }),
              jsx.jsxs('footer', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '12px 16px', borderTop: '1px solid var(--dsw-alias-border-l1)' }, children: [
                jsx.jsx('button', { type: 'button', 'aria-pressed': showHidden, disabled: inert, onClick: () => setShowHidden((value) => !value), style: { ...buttonStyle, borderColor: showHidden ? 'var(--dsw-alias-interactive-border-brand)' : 'var(--dsw-alias-border-l1)' }, children: '显示隐藏文件夹' }),
                jsx.jsx('span', { style: { flex: 1 } }),
                jsx.jsx('button', { type: 'button', disabled: inert, onClick: onCancel, style: buttonStyle, children: '取消' }),
                jsx.jsx('button', { type: 'button', disabled: inert || !wslListing || wslLoading, onClick: pickWsl, style: primaryButtonStyle, children: busy ? '正在添加…' : `选择 ${wslPathDraft}` }),
              ] }),
            ] }),
          ],
        }),
      })
    }

    function wslTitle(path, current) {
      const normalized = String(path || '').replace(/\\/g, '/')
      const parts = normalized.split('/').filter(Boolean)
      const shadow = parts.findIndex((part) => part.toLowerCase() === 'dsh-wsl-workspaces')
      const isUnc = /^\/\/wsl(?:\.localhost|\$)\//i.test(normalized)
      if (shadow < 0 && !isUnc) return null
      const distro = shadow >= 0 ? parts[shadow + 1] : parts[1]
      const linuxParts = shadow >= 0 ? parts.slice(shadow + 2) : parts.slice(2)
      const linuxPath = linuxParts.length > 0 ? `/${linuxParts.join('/')}` : '/'
      const legacySuffix = shadow >= 0 ? ' · 旧路径' : ''
      const next = `WSL-${distro || 'WSL'} · ${linuxPath}${legacySuffix}`
      return current === next ? current : next
    }

    function apply(ctx) {
      const listDirectory = (path, signal) => ctx.workspaces.listDirectory(path, signal)
      const createDirectory = (path, name) => ctx.workspaces.createDirectory(path, name)
      const injected = () => ({ listDirectory, createDirectory })

      ctx.slots.inject('conversation.hero.workspace.directoryFlow', () =>
        ctx.slots.inject('sidebar.workspaces.directoryFlow', function* () {
          yield ctx.slots.register({
            name: 'conversation.hero.workspace.directoryFlow',
            priority: -100,
            inject: injected,
          }, WslDirectoryFlow)
          yield ctx.slots.register({
            name: 'sidebar.workspaces.directoryFlow',
            priority: -100,
            inject: injected,
          }, WslDirectoryFlow)
        }))

      ctx.effect(() => {
        const pending = new Set()
        const normalize = () => {
          const items = ctx.workspaces.list.getSnapshot().items || []
          for (const item of items) {
            const title = wslTitle(item.path, item.title)
            if (!title || title === item.title || pending.has(item.workspaceId)) continue
            pending.add(item.workspaceId)
            ctx.workspaces.rename(item.workspaceId, title).finally(() => pending.delete(item.workspaceId))
          }
        }
        normalize()
        return ctx.workspaces.list.subscribe(normalize)
      }, 'dsh-wsl-idea: label WSL workspaces')
    }

    return { apply, inject: ['slots', 'workspaces'] }
  },
})
