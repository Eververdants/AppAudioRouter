import { existsSync, readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  DELAY_MAX_MS,
  LATENCY_TARGET_MS,
  PRIMARY_VOLUME_MAX,
  PRIMARY_VOLUME_MIN,
  SOURCE_LEVEL_MAX,
} from './types';

/**
 * The paired literals of `lib/types.ts`, checked against the Rust side.
 *
 * Each of these five numbers exists twice — once here, once in `src-tauri` —
 * with nothing binding the two halves: no import, no code generation, no shared
 * header. `tsc` never reads Rust and `cargo check` never reads TypeScript, so a
 * drift is invisible to both and shows up late as a value the backend refuses,
 * or a range the UI offers that the engine's buffers are not sized for. AGENTS.md
 * lists them as a red line for exactly that reason.
 *
 * So this file does the binding: it pins each literal to its exact value, and
 * then reads the Rust source text and requires the twin to say the same. Either
 * half changing alone fails here, which is the point — a human no longer has to
 * remember to open two languages and compare.
 */

/** Read one `pub const NAME: TYPE = 400;` (or a private `const`) out of Rust.
 * Anchored to a whole declaration: a twin quoted in a doc comment above the
 * real one is not the constant the pair is bound to. */
function rustConst(file: string, name: string): number {
  const path = `${REPO}/src-tauri/src/${file}`;
  const source = readFileSync(path, 'utf8');
  const found = source.match(
    new RegExp(
      `^[ \\t]*(?:(?:pub(?:\\([^)]*\\))?)\\s+)?const\\s+${name}\\s*:[^=\\n]+=\\s*([0-9_]+)\\s*;`,
      'm',
    ),
  );
  if (found === null || found[1] === undefined) {
    throw new Error(
      `src-tauri/src/${file} no longer declares ${name}: the TypeScript twin in ` +
        `src/lib/types.ts lost its counterpart, and the pair has to be re-established.`,
    );
  }
  return Number(found[1].replace(/_/g, ''));
}

/** Read one numeric literal out of the fake bridge's page-side constants.
 * Playwright injects that file as a script, so the numbers cannot be imported
 * into a test — reading its source is the only way to bind them. */
function bridgeConst(name: string): number {
  const source = readFileSync(`${REPO}/e2e/tauri/constants.ts`, 'utf8');
  const found = source.match(new RegExp(`^\\s*const\\s+${name}\\s*=\\s*([0-9_]+)\\s*;`, 'm'));
  if (found === null || found[1] === undefined) {
    throw new Error(`e2e/tauri/constants.ts no longer declares ${name}`);
  }
  return Number(found[1].replace(/_/g, ''));
}

describe('paired TS↔Rust literals', () => {
  it('are the values the contract says they are', () => {
    expect(SOURCE_LEVEL_MAX).toBe(400);
    expect(PRIMARY_VOLUME_MIN).toBe(5);
    expect(PRIMARY_VOLUME_MAX).toBe(100);
    expect(DELAY_MAX_MS).toBe(10_000);
    expect(LATENCY_TARGET_MS).toBe(60);
  });

  it('still match the Rust constants they are mirrored from', () => {
    // Rust names, as they appear in the file that declares them.
    expect(SOURCE_LEVEL_MAX).toBe(rustConst('config.rs', 'SOURCE_VOLUME_MAX'));
    expect(PRIMARY_VOLUME_MIN).toBe(rustConst('config.rs', 'PRIMARY_VOLUME_MIN_PERCENT'));
    expect(PRIMARY_VOLUME_MAX).toBe(rustConst('config.rs', 'SOURCE_VOLUME_NEUTRAL'));
    expect(DELAY_MAX_MS).toBe(rustConst('config.rs', 'DELAY_MAX_MS'));
    expect(LATENCY_TARGET_MS).toBe(rustConst('audio/duplication.rs', 'LATENCY_TARGET_MS'));
  });

  it('have exactly one home in the frontend', () => {
    // The other half of the same disease: a TS literal copied into a component
    // is a third value nobody is bound to update. `lib/types.ts` is the only
    // place one may be *declared*; consumers import it.
    const names = [
      'SOURCE_LEVEL_MAX',
      'PRIMARY_VOLUME_MIN',
      'PRIMARY_VOLUME_MAX',
      'DELAY_MAX_MS',
      'LATENCY_TARGET_MS',
    ];
    // Files that still carry a local copy and have to be pointed at the
    // contract layer. This list may only ever shrink.
    const knownDuplicates: string[] = [];
    const declarations = sourceFilesUnder('src').flatMap((relative) => {
      if (relative === 'src/lib/types.ts') return [];
      if (knownDuplicates.includes(relative)) return [];
      const text = readFileSync(`${REPO}/${relative}`, 'utf8');
      return names
        .filter((name) => new RegExp(`\\b(?:const|let|var)\\s+${name}\\b\\s*=`).test(text))
        .map((name) => `${relative}: ${name}`);
    });
    expect(declarations).toEqual([]);
  });

  it('bind the fake bridge to the Rust protocol it stands in for', () => {
    // The fake's beat grid and refusal bounds are literals copied out of Rust.
    // Without this pair they drift silently: the suite then certifies a wizard
    // scoring beats no real player ever wrote, which is worse than no suite.
    const pairs: [string, string, string][] = [
      ['TONE_BURST_MS', 'audio/calibration.rs', 'TONE_BURST_MS'],
      ['TONE_REPS_DEFAULT', 'audio/calibration.rs', 'TONE_REPS_DEFAULT'],
      ['TONE_REPS_MAX', 'audio/calibration.rs', 'TONE_REPS_MAX'],
      ['LEAD_MS_DEFAULT', 'audio/calibration.rs', 'LEAD_MS_DEFAULT'],
      ['GAP_MS_DEFAULT', 'audio/calibration.rs', 'GAP_MS_DEFAULT'],
      ['TAIL_MS_DEFAULT', 'audio/calibration.rs', 'TAIL_MS_DEFAULT'],
      ['NO_RUN_TOKEN', 'audio/calibration.rs', 'NO_RUN_TOKEN'],
      ['LEAD_MS_MIN', 'audio/calibration/schedule.rs', 'LEAD_MS_MIN'],
      ['LEAD_MS_MAX', 'audio/calibration/schedule.rs', 'LEAD_MS_MAX'],
      ['GAP_MS_MIN', 'audio/calibration/schedule.rs', 'GAP_MS_MIN'],
      ['GAP_MS_MAX', 'audio/calibration/schedule.rs', 'GAP_MS_MAX'],
      ['TAIL_MS_MIN', 'audio/calibration/schedule.rs', 'TAIL_MS_MIN'],
      ['TAIL_MS_MAX', 'audio/calibration/schedule.rs', 'TAIL_MS_MAX'],
      ['WAIT_BACKSTOP_MS', 'audio/calibration/pump.rs', 'WAIT_BACKSTOP_MS'],
      ['MAX_DEVICE_ID_LEN', 'audio/routing/endpoints.rs', 'MAX_DEVICE_ID_LEN'],
      ['DELAY_MAX_MS', 'config.rs', 'DELAY_MAX_MS'],
      ['PRIMARY_VOLUME_MIN_PERCENT', 'config.rs', 'PRIMARY_VOLUME_MIN_PERCENT'],
      ['SOURCE_VOLUME_NEUTRAL', 'config.rs', 'SOURCE_VOLUME_NEUTRAL'],
      ['SOURCE_VOLUME_MAX', 'config.rs', 'SOURCE_VOLUME_MAX'],
      ['AUDITION_PERIOD_MS', 'audio/calibration/audition.rs', 'PERIOD_MS'],
      ['AUDITION_MAX_DELAY_MS', 'audio/calibration/audition.rs', 'MAX_DELAY_MS'],
    ];
    for (const [bridgeName, file, rustName] of pairs) {
      expect(`${bridgeName}=${bridgeConst(bridgeName)}`).toBe(
        `${bridgeName}=${rustConst(file, rustName)}`,
      );
    }
  });
});

/** The repository root. Vitest runs from it (`pnpm test` at the root, in both
 * CI and the docs), and `import.meta.url` is not a `file:` URL inside the jsdom
 * environment, so the working directory is the honest anchor. */
const REPO = process.cwd().replace(/\\/g, '/').replace(/\/$/, '');
if (!existsSync(`${REPO}/src-tauri/src/config.rs`)) {
  throw new Error(
    `paired-literal test expects to run from the repository root; ${REPO} has no src-tauri.`,
  );
}

/** Every TypeScript / TSX file under `dir`, as repo-relative paths. Test files
 * and ambient declarations are skipped: neither can hold a product literal a
 * consumer would read. */
function sourceFilesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(`${REPO}/${dir}`, { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...sourceFilesUnder(relative));
      continue;
    }
    if (!/\.(?:ts|tsx)$/.test(entry.name) || /\.d\.ts$/.test(entry.name)) continue;
    if (relative.endsWith('.test.ts') || relative.endsWith('.test.tsx')) continue;
    out.push(relative);
  }
  return out;
}
