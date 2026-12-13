import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every clock in this codebase names the zone it is in.
 *
 * `new Intl.DateTimeFormat('en-US', { hour: '2-digit' })` does not fail, does
 * not warn, and renders in whatever zone the machine is set to. On a laptop in
 * the carrier's own state it looks right; on Vercel it is UTC. That is a bug
 * that passes every review, every test written against it, and every look at
 * the screen in development — and then quietly tells a dispatcher that a
 * Memphis 08:00 appointment is at 14:00.
 *
 * It had been written four times by the time anybody noticed: the dispatch
 * board's pickup time, the loads list's Pickup column, and the two event times
 * on a load's page. Whatever makes that mistake easy to write is still there,
 * so this is the thing that catches the fifth one.
 *
 * The rule has no exceptions. A formatter that only renders a date still names
 * a zone — `timeZone: 'UTC'` for a plain date string, which several of these
 * legitimately do, because "which day is 2026-12-14T00:00:00Z" is also a
 * question with a wrong answer.
 */
const ROOT = process.cwd();
const SCAN = ['app', 'src'];
const SKIP = new Set(['node_modules', '.next', 'dist', 'build']);
const SOURCE = /\.(tsx?|jsx?)$/;
const NEEDLE = 'new Intl.DateTimeFormat(';

function sourceFiles(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }

  for (const name of entries) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (SOURCE.test(name)) out.push(path);
  }
  return out;
}

/** Each DateTimeFormat call in the file, as its own text. */
function clockCalls(text: string): { call: string; line: number }[] {
  const found: { call: string; line: number }[] = [];
  let at = text.indexOf(NEEDLE);

  while (at !== -1) {
    let depth = 0;
    let end = -1;

    for (let i = at + NEEDLE.length - 1; i < text.length; i += 1) {
      if (text[i] === '(') depth += 1;
      else if (text[i] === ')') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }

    if (end === -1) break;
    found.push({ call: text.slice(at, end + 1), line: text.slice(0, at).split('\n').length });
    at = text.indexOf(NEEDLE, end);
  }

  return found;
}

describe('every clock in the app', () => {
  const files = SCAN.flatMap((dir) => sourceFiles(join(ROOT, dir)));

  it('found source to check', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('names the zone it is formatting in', () => {
    const unzoned: string[] = [];

    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      if (!text.includes(NEEDLE)) continue;

      for (const { call, line } of clockCalls(text)) {
        if (!call.includes('timeZone')) {
          unzoned.push(`${relative(ROOT, file)}:${line}`);
        }
      }
    }

    expect(
      unzoned,
      'These format a time without saying which zone, so they render in the ' +
        "server's — UTC in production. Pass timeZone: the facility's for an " +
        "appointment, the carrier's for something that happened, 'UTC' for a " +
        'plain date.',
    ).toEqual([]);
  });
});
