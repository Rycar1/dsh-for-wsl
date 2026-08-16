# DSH for WSL

WSL workspace integration for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). It adds WSL-aware workspace selection, native workspace registration, WSL command tools, and automatic shell routing for WSL-backed workspaces.

## Features

- Detect installed WSL distributions and their WSL version.
- Add a `选择工作区` menu with local and WSL workspace options.
- Use DSH's native directory picker for local workspaces.
- Register WSL workspaces in the native DSH workspace store.
- Keep local and WSL workspaces visible together, with clear labels:
  - `本机 · project`
  - `WSL · Ubuntu · project`
- Route Bash/Pwsh commands from a WSL workspace through `wsl.exe`.
- Provide model tools for listing distributions, creating workspaces, and running commands.

## Requirements

- Windows 10/11 with WSL enabled.
- DeepSeek Harness `rc.6` or newer.
- At least one installed WSL distribution.

Check WSL status from PowerShell:

```powershell
wsl.exe --list --verbose
```

## Installation

Install the package into a DSH profile with the normal plugin manager, or install from a local checkout during development:

```powershell
npm install
dsh plugin install .\dsh-wsl-idea
```

The plugin package is self-contained. Its host entry point is `lib/index.js`; the browser client is loaded through the DSH client bundle declared in `package.json`.

## Usage

1. Start DSH and open a conversation.
2. Click `选择工作区`.
3. Choose `本机工作区 · 选择文件夹` to use the native Windows folder picker, or select a detected WSL distribution.
4. Enter a Linux path such as `/home/user/project` or `/mnt/c/Users/name/project`.
5. Click `连接 WSL 工作区`.
6. Switch between local and WSL workspaces from the sidebar.

The plugin exposes these model tools:

- `wsl_list_distros`: list installed distributions.
- `wsl_workspace`: create a WSL directory and optionally initialize Git.
- `wsl_run`: run a command in a selected WSL directory.

When the active workspace uses a `\\wsl.localhost\\<distro>\\...` path, shell commands are translated to the matching WSL distribution automatically.

## Recommended Paths

For the best compatibility with DSH's Windows file browser, use a Windows-mounted path from WSL:

```text
/mnt/c/Users/<name>/workspace/project
```

Pure Linux paths such as `/home/user/project` can run through WSL tools, but Windows file APIs may not be able to inspect their security metadata. In that case the native file panel can report `GetNamedSecurityInfoW failed`.

## Isolated Development Profile

To test without changing an existing DSH installation, use a separate `DSH_HOME` and profile:

```powershell
$env:DSH_HOME = "$env:USERPROFILE\.dsh-wsl-idea-test"
dsh --profile wsl-idea-test --port 43119
```

This keeps plugin state, workspace records, and sessions separate from the `desktop` and `web` profiles.

## Troubleshooting

### No distributions appear

Run `wsl.exe --list --verbose`, confirm that WSL is installed, then restart DSH. The plugin reads the distribution list from the local WSL executable.

### Commands still run on Windows

Confirm that the active workspace is labelled `WSL · ...` and that its path uses `\\wsl.localhost`. Local workspaces intentionally continue to use the Windows shell.

### WSL home directory cannot be browsed

Use a `/mnt/<drive>/...` project path for native file browsing, or use `wsl_run` for Linux-only paths under `/home`.

## License

MIT
