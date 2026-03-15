import { render } from 'ink';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { App } from './app.js';
import { loadConfig } from './config.js';
import { attachInteractive, getTmuxVersion, listClients, listSessions, sessionExists } from './tmux.js';

const formatLocalTime = () =>
  new Date().toLocaleString('sv-SE', {
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const logLine = (logFile: string, message: string) => {
  const line = `${formatLocalTime()} ${message}${os.EOL}`;
  fs.appendFileSync(logFile, line);
};

const logTmuxClientTail = (logFile: string, tmuxTmpDir: string) => {
  let files: Array<{ name: string; full: string }> = [];
  try {
    files = fs
      .readdirSync(tmuxTmpDir)
      .filter((name) => name.startsWith('tmux-client-') && name.endsWith('.log'))
      .map((name) => ({ name, full: path.join(tmuxTmpDir, name) }));
  } catch (err) {
    logLine(logFile, `ERROR tmux client log dir ${String(err)}`);
    return;
  }
  if (!files.length) {
    logLine(logFile, 'INFO tmux client log none');
    return;
  }
  let latest = files[0]!;
  let latestTime = fs.statSync(latest.full).mtimeMs;
  for (const file of files.slice(1)) {
    const stat = fs.statSync(file.full);
    if (stat.mtimeMs > latestTime) {
      latest = file;
      latestTime = stat.mtimeMs;
    }
  }
  const content = fs.readFileSync(latest.full, 'utf8');
  const lines = content.split('\n').slice(-200);
  logLine(logFile, `INFO tmux client log ${latest.full}`);
  for (const line of lines) {
    if (line) logLine(logFile, `TMUXLOG ${line}`);
  }
};

const start = (onAttach: (sessionName: string, logFile: string) => Promise<void>) =>
  render(<App onAttach={onAttach} />);

let app = start(async () => {});

const handleAttach = async (sessionName: string, logFile: string) => {
  const stdin = process.stdin;
  const stdout = process.stdout;
  const config = await loadConfig();
  const debugTmuxLogs = config.tmuxDebug ?? false;
  const tmuxTmpDir = config.tmuxTmpDir ?? '/tmp';
  logLine(
    logFile,
    `INFO attach request session=${sessionName} env=${process.env.TMUX ? '1' : '0'} pid=${process.pid} cwd=${process.cwd()}`,
  );
  logLine(
    logFile,
    `INFO tty stdin=${stdin.isTTY ? '1' : '0'} stdout=${stdout.isTTY ? '1' : '0'} raw=${stdin.isTTY && stdin.isRaw ? '1' : '0'} cols=${stdout.columns ?? 'null'} rows=${stdout.rows ?? 'null'}`,
  );
  try {
    const fd0 = fs.readlinkSync('/proc/self/fd/0');
    const fd1 = fs.readlinkSync('/proc/self/fd/1');
    const tty = fs.readlinkSync('/proc/self/tty');
    logLine(logFile, `INFO fds fd0=${fd0} fd1=${fd1} tty=${tty}`);
  } catch (err) {
    logLine(logFile, `ERROR fds ${String(err)}`);
  }
  logLine(logFile, `INFO stdinPaused=${stdin.isPaused() ? '1' : '0'} readable=${stdin.readable ? '1' : '0'}`);
  logLine(
    logFile,
    `INFO env TERM=${process.env.TERM ?? 'null'} SSH_TTY=${process.env.SSH_TTY ?? 'null'} TMUX=${process.env.TMUX ?? 'null'} TMUX_PANE=${process.env.TMUX_PANE ?? 'null'}`,
  );
  try {
    const version = await getTmuxVersion();
    logLine(logFile, `INFO tmux version ${version}`);
  } catch (err) {
    logLine(logFile, `ERROR tmux version ${String(err)}`);
  }
  try {
    const exists = await sessionExists(sessionName);
    logLine(logFile, `INFO session exists=${exists}`);
  } catch (err) {
    logLine(logFile, `ERROR session exists ${String(err)}`);
  }
  try {
    const clients = await listClients();
    logLine(logFile, `INFO clients ${clients || 'none'}`);
  } catch (err) {
    logLine(logFile, `ERROR list clients ${String(err)}`);
  }
  try {
    const sessions = await listSessions();
    logLine(logFile, `INFO sessions ${JSON.stringify(sessions)}`);
  } catch (err) {
    logLine(logFile, `ERROR list sessions ${String(err)}`);
  }
  app.unmount();
  const wasRaw = stdin.isTTY ? stdin.isRaw : false;
  if (stdin.isTTY) stdin.setRawMode(false);
  if (stdout.isTTY) stdout.write('\x1b[?1049l\x1b[?25h');
  if (stdin.isPaused()) {
    stdin.resume();
  }
  logLine(
    logFile,
    `INFO pre-attach raw=${wasRaw ? '1' : '0'} stdinPaused=${stdin.isPaused() ? '1' : '0'}`,
  );
  if (debugTmuxLogs) {
    logLine(logFile, `INFO tmux client logs ${tmuxTmpDir}/tmux-client-*.log`);
  }
  const result = await attachInteractive(sessionName, {
    debug: debugTmuxLogs,
    tmuxTmpDir,
  });
  if (stdout.isTTY) stdout.write('\x1b[?1049h\x1b[?25l');
  if (stdin.isTTY && wasRaw) stdin.setRawMode(true);
  logLine(
    logFile,
    `INFO attach session ${sessionName} code=${result.code ?? 'null'} signal=${result.signal ?? 'null'} stderr=${result.stderr || 'null'} method=${result.method}`,
  );
  if (debugTmuxLogs) {
    logTmuxClientTail(logFile, tmuxTmpDir);
  }
  app = start(handleAttach);
};

app.unmount();
app = start(handleAttach);
