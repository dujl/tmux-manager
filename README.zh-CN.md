## tmux_manager

用于监控与管理 tmux 会话的终端界面，提供快速 attach/detach 流程。

### 环境要求
- tmux 2.0+
- Node.js 18+

### 安装
```bash
pnpm install
```

### 运行
```bash
pnpm dev
```

### 构建
```bash
pnpm build
```

### 快捷键
- 导航：↑/↓（移动）
- 选择：Space（选择/取消选择）
- 进入：Enter（进入会话）
- 返回：Ctrl+b d（分离并返回主界面）
- 列表：l（折叠/展开）
- 会话：x（结束），d（分离）
- 退出：q

### 配置
- 配置文件：`~/.config/tmux_manager/config.json`
- 日志文件：`/tmp/tmux_manager.log`
- tmuxDebug：启用 tmux 客户端调试日志（true/false）
- tmuxTmpDir：自定义 tmux 客户端日志目录（默认：/tmp）

示例：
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

### 说明
- 非 tmux 环境进入会话时会临时卸载主界面，分离后自动恢复。
- 如果直接 attach 失败，会使用伪终端方式保持输入稳定。

### 调试
- 调试日志只由配置文件控制。
- 启用 tmuxDebug 时，tmux 客户端日志写入 tmuxTmpDir。
