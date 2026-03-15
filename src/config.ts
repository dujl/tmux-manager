import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AppConfig, AppState } from './types.js';

export const defaultConfig: AppConfig = {
  multiSelect: true,
  selectedSessions: [],
  refreshInterval: 0.5,
  logFile: '/tmp/tmux_manager.log',
  maxCaptureLines: 200,
  tmuxDebug: false,
  tmuxTmpDir: '/tmp',
};

const configDir = path.join(os.homedir(), '.config', 'tmux_manager');
const configPath = path.join(configDir, 'config.json');

export const getConfigPath = () => configPath;

export const resolveLogPath = (logFile: string) =>
  logFile.startsWith('~') ? path.join(os.homedir(), logFile.slice(1)) : logFile;

export const loadConfig = async (): Promise<AppConfig> => {
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    return { ...defaultConfig, ...parsed };
  } catch {
    return { ...defaultConfig };
  }
};

export const saveConfig = async (state: AppState, config: AppConfig): Promise<void> => {
  const data: AppConfig = {
    ...config,
    selectedSessions: Array.from(state.selectedSessions),
    multiSelect: state.multiSelect,
  };
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(data, null, 2), 'utf8');
};
