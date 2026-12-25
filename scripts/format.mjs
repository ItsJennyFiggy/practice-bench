import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { createRequire } from 'node:module';

const mode = process.argv[2];
if (process.argv.length !== 3 || (mode !== '--check' && mode !== '--write')) {
  console.error('Usage: node scripts/format.mjs <--check|--write>');
  process.exit(2);
}

const require = createRequire(import.meta.url);
const prettierBin = require.resolve('prettier/bin/prettier.cjs');

/**
 * Collect git-tracked and untracked non-ignored files so local developer
 * excludes (.git/info/exclude and global core.excludesfile) never break
 * formatting checks without leaking private filenames into public config.
 */
function listCandidateFiles() {
  let raw;
  try {
    raw = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
  } catch {
    console.error(
      'Warning: git ls-files unavailable; falling back to Prettier default scan (local git excludes not applied).',
    );
    return ['.'];
  }
  return [
    ...new Set(
      raw
        .split('\0')
        .filter(
          (file) =>
            file.length > 0 &&
            lstatSync(file, { throwIfNoEntry: false })?.isFile(),
        ),
    ),
  ];
}

const files = listCandidateFiles();
if (files.length === 0) {
  process.exit(0);
}

const CHUNK_SIZE = 200;
let failed = false;

for (let i = 0; i < files.length; i += CHUNK_SIZE) {
  const chunk = files.slice(i, i + CHUNK_SIZE);
  try {
    execFileSync(
      process.execPath,
      [prettierBin, mode, '--ignore-unknown', '--', ...chunk],
      {
        stdio: 'inherit',
      },
    );
  } catch {
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}
