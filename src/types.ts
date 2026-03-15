export type SessionInfo = {
  name: string;
  attached: number;
  created: number;
  windows: number;
  activity: number;
};

export type AppConfig = {
  multiSelect: boolean;
  selectedSessions: string[];
  refreshInterval: number;
  logFile: string;
  maxCaptureLines: number;
  tmuxDebug: boolean;
  tmuxTmpDir?: string;
};

export type AppState = {
  sessions: SessionInfo[];
  selectedIndex: number;
  selectedSessions: Set<string>;
  multiSelect: boolean;
  message: string;
  lastError: string;
};
