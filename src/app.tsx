import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { AppState, SessionInfo } from './types.js';
import {
  captureOutput,
  detachSession,
  killSession,
  listSessions,
  getExitFlag,
  openNativePopup,
  sessionExists,
} from './tmux.js';
import { loadConfig, resolveLogPath, saveConfig } from './config.js';
import fs from 'node:fs';
import os from 'node:os';

const formatTime = (ts: number) => {
  if (!ts) return '-';
  return new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19);
};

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

const useLogger = (logFile: string) => {
  const logPath = resolveLogPath(logFile);
  const stream = fs.createWriteStream(logPath, { flags: 'a' });
  const log = (level: string, message: string) => {
    const line = `${formatLocalTime()} ${level} ${message}${os.EOL}`;
    stream.write(line);
  };
  return { log };
};

type Cell = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const buildGrid = (width: number, height: number, rows: number, cols: number): Cell[] => {
  const cellWidth = Math.max(20, Math.floor(width / cols));
  const cellHeight = Math.max(6, Math.floor(height / rows));
  const cells: Cell[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const w = c === cols - 1 ? width - cellWidth * c : cellWidth;
      const h = r === rows - 1 ? height - cellHeight * r : cellHeight;
      cells.push({ x: c * cellWidth, y: r * cellHeight, width: w, height: h });
    }
  }
  return cells;
};

const palette: string[] = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

const sessionStatusLabel = (attached: number) => (attached > 0 ? 'Active' : 'Idle');

const formatSessionLine = (session: SessionInfo, isActive: boolean, picked: boolean) =>
  `${isActive ? '>' : ' '} ${picked ? 'x' : ' '} ${sessionStatusLabel(session.attached)} ${session.name}`;

const colorFromName = (name: string): string => {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  const idx = Math.abs(hash) % palette.length;
  return palette[idx] ?? 'gray';
};

type ShortcutItem = {
  key: string;
  label: string;
};

const SHORTCUTS: ShortcutItem[] = [
  { key: 'Up/Down', label: 'Move' },
  { key: 'Space', label: 'Select' },
  { key: 'Enter', label: 'Attach' },
  { key: 'L', label: 'List' },
  { key: 'M', label: 'Multi' },
  { key: 'X', label: 'Kill' },
  { key: 'D', label: 'Detach' },
  { key: 'Q', label: 'Quit' },
];

const StatusBar = ({
  session,
  error,
  isCompact,
}: {
  session?: SessionInfo;
  error: string;
  isCompact: boolean;
}) => {
  const statusLine = session
    ? `Session: ${session.name} | State: ${sessionStatusLabel(session.attached)} | Last: ${formatTime(session.activity)} | Windows: ${session.windows}`
    : 'Session: none';
  return (
    <Box flexDirection={isCompact ? 'column' : 'row'}>
      <Box
        borderStyle="round"
        borderColor="cyan"
        paddingX={1}
        paddingY={0}
        marginRight={isCompact ? 0 : 2}
      >
        <Text color="black" backgroundColor="blue" wrap="truncate">
          {` ${statusLine} `}
        </Text>
        {error ? (
          <Text color="white" backgroundColor="red" wrap="truncate">
            {` ${error} `}
          </Text>
        ) : null}
      </Box>
      <Box
        borderStyle="round"
        borderColor="gray"
        paddingX={1}
        paddingY={0}
        marginTop={isCompact ? 1 : 0}
        flexWrap="wrap"
        columnGap={1}
        rowGap={0}
      >
        {SHORTCUTS.map((item) => (
          <Text key={item.key} color="black" backgroundColor="gray" wrap="truncate">
            {` ${item.key}=${item.label} `}
          </Text>
        ))}
      </Box>
    </Box>
  );
};

const SessionList = ({
  sessions,
  selectedIndex,
  selectedSessions,
  width,
}: {
  sessions: SessionInfo[];
  selectedIndex: number;
  selectedSessions: Set<string>;
  width: number;
}) => {
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="gray" paddingX={1} width={width}>
      <Text color="cyan" wrap="truncate">
        Sessions
      </Text>
      {sessions.map((s, idx) => {
        const isActive = idx === selectedIndex;
        const picked = selectedSessions.has(s.name);
        const line = formatSessionLine(s, isActive, picked);
        return (
          <Text key={s.name} color={isActive ? 'cyan' : 'white'} wrap="truncate">
            {line}
          </Text>
        );
      })}
    </Box>
  );
};

const CellView = ({
  session,
  output,
  width,
  height,
  borderColor,
}: {
  session: SessionInfo;
  output: string[];
  width: number;
  height: number;
  borderColor: string;
}) => {
  const header = `${session.name} ${session.attached > 0 ? 'Active' : 'Idle'} ${session.windows}w`;
  const maxLines = Math.max(1, height - 4);
  const lines = output.slice(-maxLines);
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={borderColor}
      paddingX={1}
      width={width}
      height={height}
    >
      <Text color={borderColor}>{header}</Text>
      {lines.map((line, i) => (
        <Text key={`${session.name}-${i}`}>{line.slice(0, width - 4)}</Text>
      ))}
    </Box>
  );
};

const MainSessionView = ({
  session,
  output,
  width,
  height,
}: {
  session?: SessionInfo;
  output: string[];
  width: number;
  height: number;
}) => {
  const title = session
    ? `${session.name} ${session.attached > 0 ? 'Active' : 'Idle'} ${session.windows}w`
    : 'No session selected';
  const maxLines = Math.max(1, height - 4);
  const lines = output.slice(-maxLines);
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="cyan"
      paddingX={1}
      width={width}
      height={height}
    >
      <Text color="cyan">{title}</Text>
      {lines.length === 0 && <Text color="gray">No output</Text>}
      {lines.map((line, i) => (
        <Text key={`main-${i}`}>{line.slice(0, width - 4)}</Text>
      ))}
    </Box>
  );
};

const getLayout = (columns: number, rows: number) => {
  const listWidth = Math.max(26, Math.floor(columns * 0.28));
  const rightWidth = Math.max(40, columns - listWidth);
  const reservedRows = 6;
  const mainHeight = Math.max(8, Math.floor((rows - reservedRows) * 0.6));
  const smallHeight = Math.max(6, rows - reservedRows - mainHeight);
  const smallCols = Math.max(1, Math.floor(rightWidth / 32));
  const smallRows = Math.max(1, Math.floor(smallHeight / 7));
  return { listWidth, rightWidth, mainHeight, smallHeight, smallCols, smallRows };
};

export const App = ({
  onAttach,
}: {
  onAttach?: (sessionName: string, logFile: string) => Promise<void>;
}) => {
  const { exit } = useApp();
  const columns = process.stdout.columns ?? 120;
  const rows = process.stdout.rows ?? 40;
  const [state, setState] = useState<AppState>({
    sessions: [],
    selectedIndex: 0,
    selectedSessions: new Set<string>(),
    multiSelect: true,
    message: 'Ready',
    lastError: '',
  });
  const [outputs, setOutputs] = useState<Record<string, string[]>>({});
  const [configLoaded, setConfigLoaded] = useState(false);
  const [logFile, setLogFile] = useState('/tmp/tmux_manager.log');
  const [refreshInterval, setRefreshInterval] = useState(0.5);
  const [maxCaptureLines, setMaxCaptureLines] = useState(200);
  const logger = useMemo(() => useLogger(logFile), [logFile]);
  const [listCollapsed, setListCollapsed] = useState(false);
  const [uiEpoch, setUiEpoch] = useState(0);
  const [inTmux, setInTmux] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const lastSelectionTsRef = useRef(0);
  const lastSelectedIndexRef = useRef(0);
  const exitTimerRef = useRef<NodeJS.Timeout | null>(null);
  const outputCacheRef = useRef<Record<string, string[]>>({});
  const outputSigRef = useRef<Record<string, string>>({});

  const resetUi = () => {
    process.stdout.write('\x1b[2J\x1b[H');
    setOutputs({});
    setUiEpoch((prev) => prev + 1);
    setState((prev) => ({ ...prev, message: '' }));
  };

  useEffect(() => {
    let mounted = true;
    loadConfig().then((config) => {
      if (!mounted) return;
      setLogFile(config.logFile);
      setRefreshInterval(config.refreshInterval);
      setMaxCaptureLines(config.maxCaptureLines);
      setState((prev) => ({
        ...prev,
        selectedSessions: new Set(config.selectedSessions),
        multiSelect: config.multiSelect,
      }));
      setConfigLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!configLoaded) return;
    const refreshMs = Math.max(200, Math.floor(refreshInterval * 1000));
    let active = true;
    const interval = setInterval(async () => {
      if (inTmux) return;
      try {
        const start = Date.now();
        const sessions = await listSessions();
        if (!active) return;
        const duration = Date.now() - start;
        if (duration > 200) {
          logger.log('WARN', `listSessions slow ${duration}ms`);
        }
        setState((prev) => {
          const prevSelected = prev.sessions[prev.selectedIndex]?.name;
          sessions.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
          const sessionNames = new Set(sessions.map((s) => s.name));
          const selectedSessions = new Set(
            Array.from(prev.selectedSessions).filter((name) => sessionNames.has(name)),
          );
          const selectedIndex = prevSelected
            ? Math.max(0, sessions.findIndex((s) => s.name === prevSelected))
            : Math.min(prev.selectedIndex, Math.max(0, sessions.length - 1));
          for (const key of Object.keys(outputCacheRef.current)) {
            if (!sessionNames.has(key)) {
              delete outputCacheRef.current[key];
              delete outputSigRef.current[key];
            }
          }
          return { ...prev, sessions, selectedSessions, selectedIndex, lastError: '' };
        });
      } catch (err) {
        if (!active) return;
        logger.log('ERROR', `listSessions failed: ${String(err)}`);
        setState((prev) => ({ ...prev, lastError: 'tmux unavailable or no sessions' }));
      }
    }, refreshMs);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [configLoaded, inTmux, refreshInterval]);

  useEffect(() => {
    if (!state.sessions.length) return;
    if (inTmux) return;
    const refreshMs = Math.max(200, Math.floor(refreshInterval * 1000));
    let active = true;
    const refresh = async () => {
      const { smallRows, rightWidth } = getLayout(columns, rows);
      const effectiveRightWidth = listCollapsed ? columns : rightWidth;
      const effectiveSmallCols = Math.max(1, Math.floor(effectiveRightWidth / 32));
      const capacity = effectiveSmallCols * smallRows;
      const activeSession = state.sessions[state.selectedIndex];
      const selectedForSmall = state.multiSelect
        ? state.sessions.filter((s) => state.selectedSessions.has(s.name))
        : [];
      const others = activeSession
        ? selectedForSmall.filter((s) => s.name !== activeSession.name)
        : selectedForSmall;
      const visible = [...(activeSession ? [activeSession] : []), ...others.slice(0, capacity)];
      const next: Record<string, string[]> = {};
      let changed = false;
      for (const session of visible) {
        const start = Date.now();
        const lines = await captureOutput(session.name, maxCaptureLines);
        const sig = lines.join('\n');
        const cachedSig = outputSigRef.current[session.name];
        if (cachedSig !== sig) {
          outputSigRef.current[session.name] = sig;
          outputCacheRef.current[session.name] = lines;
          changed = true;
        }
        next[session.name] = outputCacheRef.current[session.name] ?? lines;
        const duration = Date.now() - start;
        if (duration > 200) {
          logger.log('WARN', `captureOutput slow ${session.name} ${duration}ms`);
        }
      }
      if (!active) return;
      if (changed || Object.keys(outputs).length !== Object.keys(next).length) {
        setOutputs(next);
      }
    };
    refresh();
    const timer = setInterval(refresh, refreshMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [
    state.sessions,
    state.selectedSessions,
    state.selectedIndex,
    state.multiSelect,
    inTmux,
    listCollapsed,
    columns,
    rows,
    refreshInterval,
    maxCaptureLines,
  ]);

  useEffect(() => {
    if (lastSelectedIndexRef.current !== state.selectedIndex) {
      lastSelectedIndexRef.current = state.selectedIndex;
      const current = state.sessions[state.selectedIndex];
      if (current) {
        logger.log('INFO', `select session ${current.name}`);
      }
    }
  }, [state.selectedIndex, state.sessions, logger]);

  useInput(async (input, key) => {
    if (inTmux) return;
    if (key.escape) {
      if (!confirmExit) {
        setConfirmExit(true);
        setState((prev) => ({ ...prev, message: 'Press ESC again to quit' }));
        if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
        exitTimerRef.current = setTimeout(() => {
          setConfirmExit(false);
          setState((prev) => ({ ...prev, message: '' }));
        }, 1500);
        logger.log('INFO', 'esc pressed');
        return;
      }
      const config = await loadConfig();
      await saveConfig(state, config);
      logger.log('INFO', 'exit confirmed');
      exit();
      return;
    }
    if (key.return) {
      const current = state.sessions[state.selectedIndex];
      if (current) {
        try {
          setInTmux(true);
          logger.log('INFO', `enter tmux ${current.name} env=${process.env.TMUX ? '1' : '0'}`);
          if (!process.env.TMUX && onAttach) {
            await onAttach(current.name, resolveLogPath(logFile));
            return;
          }
          if (process.env.TMUX) {
            while (true) {
              const opened = await openNativePopup(current.name, resolveLogPath(logFile));
              logger.log('INFO', `popup opened=${opened}`);
              if (!opened) break;
              const exitFlag = await getExitFlag();
              const exists = await sessionExists(current.name);
              logger.log('INFO', `popup closed exitFlag=${exitFlag} exists=${exists}`);
              if (exitFlag === '1' || !exists) break;
            }
          }
          setInTmux(false);
          resetUi();
        } catch {
          setInTmux(false);
          setState((prev) => ({ ...prev, lastError: 'Failed to open tmux popup' }));
        }
      }
      return;
    }
    if (input === 'l') {
      setListCollapsed((prev) => !prev);
      return;
    }
    const now = Date.now();
    const shouldThrottle = now - lastSelectionTsRef.current < 120;
    if (shouldThrottle && (key.upArrow || key.downArrow || input === ' ')) {
      logger.log('WARN', 'input throttled');
      return;
    }
    if (key.upArrow || key.downArrow || input === ' ') {
      lastSelectionTsRef.current = now;
    }
    if (key.upArrow) {
      setState((prev) => ({
        ...prev,
        selectedIndex: Math.max(0, prev.selectedIndex - 1),
      }));
    } else if (key.downArrow) {
      setState((prev) => ({
        ...prev,
        selectedIndex: Math.min(prev.sessions.length - 1, prev.selectedIndex + 1),
      }));
    } else if (input === ' ') {
      setState((prev) => {
        if (!prev.sessions.length) return prev;
        const current = prev.sessions[prev.selectedIndex];
        if (!current) return prev;
        const name = current.name;
        const selectedSessions = new Set(prev.selectedSessions);
        if (selectedSessions.has(name)) selectedSessions.delete(name);
        else selectedSessions.add(name);
        return { ...prev, selectedSessions };
      });
    } else if (input === 'm') {
      setState((prev) => ({ ...prev, multiSelect: !prev.multiSelect }));
    } else if (input === 'x') {
      const current = state.sessions[state.selectedIndex];
      if (current) {
        const name = current.name;
        await killSession(name);
        logger.log('INFO', `kill session ${name}`);
      }
    } else if (input === 'd') {
      const current = state.sessions[state.selectedIndex];
      if (current) {
        const name = current.name;
        await detachSession(name);
        logger.log('INFO', `detach session ${name}`);
      }
    } else if (input === 'q') {
      const config = await loadConfig();
      await saveConfig(state, config);
      exit();
    }
  }, { isActive: !inTmux });

  const baseLayout = getLayout(columns, rows);
  const listWidth = listCollapsed ? 0 : baseLayout.listWidth;
  const rightWidth = listCollapsed ? columns : baseLayout.rightWidth;
  const mainHeight = baseLayout.mainHeight;
  const smallHeight = baseLayout.smallHeight;
  const smallCols = Math.max(1, Math.floor(rightWidth / 32));
  const smallRows = Math.max(1, Math.floor(smallHeight / 7));
  const cells = useMemo(
    () => buildGrid(rightWidth, smallHeight, smallRows, smallCols),
    [rightWidth, smallHeight, smallRows, smallCols],
  );
  const currentSession = state.sessions[state.selectedIndex];
  const selectedForSmall = state.multiSelect
    ? state.sessions.filter((s) => state.selectedSessions.has(s.name))
    : [];
  const otherSessions = currentSession
    ? selectedForSmall.filter((s) => s.name !== currentSession.name)
    : selectedForSmall;
  const smallSessions = otherSessions.slice(0, smallCols * smallRows);

  const statusSession = currentSession;

  if (inTmux) {
    return (
      <Box flexDirection="column" key={uiEpoch}>
        <MainSessionView
          session={currentSession}
          output={currentSession ? outputs[currentSession.name] || [] : []}
          width={columns}
          height={rows - 3}
        />
        <StatusBar session={statusSession} error={state.lastError} isCompact={columns < 120} />
      </Box>
    );
  }

  return (
    <Box flexDirection="column" key={uiEpoch}>
      <Box>
        {!listCollapsed && (
          <SessionList
            sessions={state.sessions}
            selectedIndex={state.selectedIndex}
            selectedSessions={state.selectedSessions}
            width={listWidth}
          />
        )}
        <Box flexDirection="column" width={rightWidth}>
          <MainSessionView
            session={currentSession}
            output={currentSession ? outputs[currentSession.name] || [] : []}
            width={rightWidth}
            height={mainHeight}
          />
          <Box flexWrap="wrap" width={rightWidth} height={smallHeight}>
            {smallSessions.map((session, idx) => {
              const cell = cells[idx];
              if (!cell) return null;
              const output = outputs[session.name] || [];
              const borderColor = colorFromName(session.name);
              return (
                <Box key={session.name} width={cell.width} height={cell.height}>
                  <CellView
                    session={session}
                    output={output}
                    width={cell.width}
                    height={cell.height}
                    borderColor={borderColor}
                  />
                </Box>
              );
            })}
          </Box>
        </Box>
      </Box>
      <StatusBar session={statusSession} error={state.lastError} isCompact={columns < 120} />
    </Box>
  );
};
