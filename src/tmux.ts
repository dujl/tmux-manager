import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { SessionInfo } from './types.js';

const execFileAsync = promisify(execFile);

export const runTmux = async (args: string[]): Promise<string> => {
  const { stdout } = await execFileAsync('tmux', args, { encoding: 'utf8' });
  return stdout.trim();
};

export const parseSessions = (output: string): SessionInfo[] => {
  const sessions: SessionInfo[] = [];
  for (const line of output.split('\n')) {
    if (!line) continue;
    const parts = line.split('|');
    if (parts.length !== 5) continue;
    const [name, attached, created, windows, activity] = parts;
    if (!name || !attached || !created || !windows || !activity) continue;
    const attachedNum = Number(attached);
    const createdNum = Number(created);
    const windowsNum = Number(windows);
    const activityNum = Number(activity);
    if ([attachedNum, createdNum, windowsNum, activityNum].some((n) => Number.isNaN(n))) {
      continue;
    }
    sessions.push({
      name,
      attached: attachedNum,
      created: createdNum,
      windows: windowsNum,
      activity: activityNum,
    });
  }
  return sessions;
};

export const listSessions = async (): Promise<SessionInfo[]> => {
  const fmt =
    '#{session_name}|#{session_attached}|#{session_created}|#{session_windows}|#{session_activity}';
  const output = await runTmux(['list-sessions', '-F', fmt]);
  return parseSessions(output);
};

export const getActivePane = async (sessionName: string): Promise<string | null> => {
  const output = await runTmux(['list-panes', '-t', sessionName, '-F', '#{pane_id}|#{pane_active}']);
  for (const line of output.split('\n')) {
    const [paneId, active] = line.split('|');
    if (paneId && active === '1') return paneId;
  }
  return null;
};

export const captureOutput = async (
  sessionName: string,
  maxLines: number,
): Promise<string[]> => {
  const paneId = await getActivePane(sessionName);
  if (!paneId) return [];
  const output = await runTmux(['capture-pane', '-t', paneId, '-p', '-J', '-S', `-${maxLines}`]);
  return output ? output.split('\n') : [];
};

export const detachSession = async (sessionName: string): Promise<void> => {
  await runTmux(['detach-client', '-s', sessionName]);
};

export const killSession = async (sessionName: string): Promise<void> => {
  await runTmux(['kill-session', '-t', sessionName]);
};


export const detachOtherClients = async (sessionName: string): Promise<void> => {
  await runTmux(['detach-client', '-a', '-t', sessionName]);
};

export const getTmuxVersion = async (): Promise<string> => runTmux(['-V']);

export const listClients = async (): Promise<string> =>
  runTmux(['list-clients', '-F', '#{client_tty}|#{client_name}|#{client_session}|#{client_flags}']);

const shellEscape = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

export const openNativePopup = async (
  sessionName: string,
  logFile: string,
): Promise<boolean> => {
  if (!process.env.TMUX) return false;
  const escaped = shellEscape(sessionName);
  const log = shellEscape(logFile);
  const setupEscape = 'tmux set -g @tmux_manager_exit 0';
  const restoreEscape = 'tmux set -g @tmux_manager_exit 1';
  const attachLoop = [
    `tmux has-session -t ${escaped} || exit 0`,
    'while [ "$(tmux show -gv @tmux_manager_exit 0)" = "0" ]; do',
    `  tmux display-message "tmux-manager: attach ${escaped}"`,
    `  tmux attach-session -t ${escaped} || true`,
    `  tmux display-message "tmux-manager: detach reason #\{client_exit_reason\}"`,
    'done',
  ].join(' ');
  const command = [
    'prev=$(tmux show -gv escape-time 2>/dev/null || echo 10)',
    'tmux set -g escape-time 300',
    `tmux set -g @tmux_manager_log ${log}`,
    `tmux pipe-pane -o -t ${escaped}:0 "cat >> ${log}"`,
    setupEscape,
    attachLoop,
    restoreEscape,
    `tmux pipe-pane -t ${escaped}:0`,
    `tmux set -gu @tmux_manager_log`,
    'tmux set -g escape-time "$prev"',
  ].join('; ');
  await runTmux([
    'display-popup',
    '-E',
    '-w',
    '95%',
    '-h',
    '75%',
    'sh',
    '-lc',
    command,
  ]);
  return true;
};

export const attachInteractive = async (
  sessionName: string,
  options?: {
    debug?: boolean;
    tmuxTmpDir?: string;
  },
): Promise<{
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  method: string;
}> => {
  const debug = options?.debug ?? false;
  const tmuxTmpDir = options?.tmuxTmpDir;
  const spawnEnv = tmuxTmpDir
    ? { ...process.env, TMPDIR: tmuxTmpDir, TMUX_TMPDIR: tmuxTmpDir }
    : process.env;
  const spawnCwd = debug && tmuxTmpDir ? tmuxTmpDir : undefined;
  if (debug && tmuxTmpDir && tmuxTmpDir !== '/tmp') {
    if (!fs.existsSync(tmuxTmpDir)) {
      throw new Error(`tmuxTmpDir does not exist: ${tmuxTmpDir}`);
    }
  }
  const tmuxArgs = (target: string) =>
    debug ? ['-vv', 'attach-session', '-t', target] : ['attach-session', '-t', target];
  const run = (
    command: string,
    args: string[],
    stdio: (number | 'pipe' | 'inherit')[],
  ): Promise<{ code: number | null; signal: NodeJS.Signals | null; stderr: string }> =>
    new Promise((resolve, reject) => {
      const child = spawn(command, args, { stdio, env: spawnEnv, cwd: spawnCwd });
      let stderr = '';
      if (stdio[2] === 'pipe' && child.stderr) {
        child.stderr.on('data', (chunk: Buffer) => {
          stderr += chunk.toString();
        });
      }
      child.on('error', (err: unknown) => reject(err));
      child.on('exit', (code: number | null, signal: NodeJS.Signals | null) =>
        resolve({ code, signal, stderr: stderr.trim() }),
      );
    });

  let ttyFd: number | null = null;
  try {
    ttyFd = fs.openSync('/dev/tty', 'r+');
  } catch {
    ttyFd = null;
  }
  if (ttyFd !== null) {
    const result = await run('tmux', tmuxArgs(sessionName), [ttyFd, ttyFd, ttyFd]);
    fs.closeSync(ttyFd);
    if (result.code !== 1) return { ...result, method: 'tty' };
  }
  const direct = await run('tmux', tmuxArgs(sessionName), ['inherit', 'inherit', 'pipe']);
  if (direct.code !== 1) return { ...direct, method: 'inherit' };
  const escaped = shellEscape(sessionName);
  const setupEscape = 'tmux set -g @tmux_manager_exit 0';
  const restoreEscape = 'tmux set -g @tmux_manager_exit 1';
  const flag = debug ? '-vv ' : '';
  const command = `${setupEscape}; tmux ${flag}attach-session -t ${escaped}; ${restoreEscape}`;
  const script = await run(
    'script',
    ['-q', '/dev/null', '-c', `sh -lc ${shellEscape(command)}`],
    ['inherit', 'inherit', 'pipe'],
  );
  return { ...script, method: 'script' };
};

export const getExitFlag = async (): Promise<string> => {
  const value = await runTmux(['show', '-gv', '@tmux_manager_exit', '0']);
  return value.trim();
};

export const sessionExists = async (sessionName: string): Promise<boolean> => {
  try {
    await runTmux(['has-session', '-t', sessionName]);
    return true;
  } catch {
    return false;
  }
};
