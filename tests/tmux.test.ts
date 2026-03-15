import { describe, expect, it } from 'vitest';
import { parseSessions } from '../src/tmux.js';

describe('parseSessions', () => {
  it('parses tmux session output', () => {
    const output =
      'dev|1|1700000000|3|1700000300\nops|0|1700000100|2|1700000400\n';
    const sessions = parseSessions(output);
    expect(sessions).toHaveLength(2);
    const first = sessions[0]!;
    const second = sessions[1]!;
    expect(first.name).toBe('dev');
    expect(first.attached).toBe(1);
    expect(second.name).toBe('ops');
  });

  it('skips invalid lines', () => {
    const output = 'bad|line\nok|1|2|3|4\n';
    const sessions = parseSessions(output);
    expect(sessions).toHaveLength(1);
  });
});
