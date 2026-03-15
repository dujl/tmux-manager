## tmux_manager

Terminal UI for monitoring and managing tmux sessions with fast attach/detach workflows.

### Requirements
- tmux 2.0+
- Node.js 18+

### Install
```bash
pnpm install
```

### Run
```bash
pnpm dev
```

### Build
```bash
pnpm build
```

### Key Bindings
- Navigation: Up/Down (move)
- Selection: Space (select/unselect)
- Attach: Enter (open session)
- Detach: Ctrl+b d (return to UI)
- List: l (collapse/expand)
- Session: x (kill), d (detach)
- Quit: q

### Config
- Config file: `~/.config/tmux_manager/config.json`
- Log file: `/tmp/tmux_manager.log`
- tmuxDebug: enable tmux client debug logs (true/false)
- tmuxTmpDir: custom tmux client log directory (default: /tmp)

Example:
```json
{
  "multiSelect": true,
  "refreshInterval": 0.5,
  "logFile": "/tmp/tmux_manager.log",
  "maxCaptureLines": 200,
  "tmuxDebug": false,
  "tmuxTmpDir": "/tmp"
}
```

### Notes
- Outside tmux, the UI temporarily unmounts to attach the session, then re-renders on detach.
- If direct attach fails, a pseudo-terminal fallback is used to keep tmux input stable.

### Debug
- Debug log settings are controlled by config values only.
- tmux client logs are written under tmuxTmpDir when tmuxDebug is enabled.
