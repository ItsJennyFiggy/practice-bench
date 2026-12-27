import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function parseArgs(argv) {
  let base = null;
  const extraArgs = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--base') {
      base = argv[i + 1];
      if (!base) {
        console.error('Error: --base requires a git ref.');
        process.exit(2);
      }
      i++;
    } else if (arg.startsWith('--base=')) {
      base = arg.slice('--base='.length);
    } else {
      extraArgs.push(arg);
    }
  }

  return { base, extraArgs };
}

function resolveDefaultBase(repoRoot) {
  for (const candidate of ['origin/main', 'main']) {
    const res = spawnSync('git', ['rev-parse', '--verify', candidate], {
      cwd: repoRoot,
      stdio: 'ignore',
    });
    if (res.status === 0) return candidate;
  }
  console.error(
    'Error: could not resolve default base ref (origin/main or main). Pass --base <ref>.',
  );
  process.exit(2);
}

function ensureCargoMutantsInstalled() {
  const res = spawnSync('cargo', ['mutants', '--version'], {
    stdio: 'ignore',
  });
  if (res.status !== 0) {
    console.error(
      'cargo-mutants is not installed. Install it locally with:\n' +
        '  brew install cargo-mutants\n' +
        'or:\n' +
        '  cargo install --locked cargo-mutants',
    );
    process.exit(1);
  }
}

function main() {
  const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  }).trim();

  const { base: requestedBase, extraArgs } = parseArgs(process.argv.slice(2));
  const base = requestedBase ?? resolveDefaultBase(repoRoot);

  ensureCargoMutantsInstalled();

  const dirty = execFileSync(
    'git',
    ['status', '--porcelain', '--', 'src-tauri'],
    { cwd: repoRoot, encoding: 'utf8' },
  ).trim();
  if (dirty.length > 0) {
    console.warn(
      'Warning: uncommitted changes under src-tauri/ are excluded because this helper diffs committed HEAD.',
    );
  }

  let diff;
  try {
    diff = execFileSync(
      'git',
      ['diff', '--relative=src-tauri', `${base}..HEAD`],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
  } catch (err) {
    console.error(
      `Error: failed to diff src-tauri against base ref '${base}'.`,
    );
    if (err.stderr) {
      console.error(String(err.stderr).trim());
    }
    process.exit(2);
  }

  if (diff.trim().length === 0) {
    console.log(`No Rust changes in src-tauri relative to ${base}.`);
    process.exit(0);
  }

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'pb-mutants-'));
  const worktreeDir = path.join(tmpDir, 'worktree');
  const diffPath = path.join(tmpDir, 'pr.diff');
  const outDir = path.join(repoRoot, '.local', 'mutants-out');
  let worktreeAdded = false;

  const cleanup = () => {
    if (worktreeAdded) {
      spawnSync('git', ['worktree', 'remove', '--force', worktreeDir], {
        cwd: repoRoot,
        stdio: 'ignore',
      });
      worktreeAdded = false;
    }
    rmSync(tmpDir, { recursive: true, force: true });
  };

  const handleSignal = (signal) => {
    cleanup();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', handleSignal);
  process.on('SIGTERM', handleSignal);

  try {
    writeFileSync(diffPath, diff, 'utf8');
    execFileSync('git', ['worktree', 'add', '--detach', worktreeDir, 'HEAD'], {
      cwd: repoRoot,
      stdio: 'ignore',
    });
    worktreeAdded = true;

    if (!extraArgs.includes('--list')) {
      mkdirSync(path.dirname(outDir), { recursive: true });
    }

    const cargoArgs = [
      'mutants',
      '-d',
      'src-tauri',
      '--in-place',
      '--in-diff',
      diffPath,
      ...(extraArgs.includes('--list') ? [] : ['-o', outDir]),
      ...extraArgs,
    ];

    const res = spawnSync('cargo', cargoArgs, {
      cwd: worktreeDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        CARGO_TARGET_DIR:
          process.env.CARGO_TARGET_DIR ??
          path.join(repoRoot, 'src-tauri', 'target'),
      },
    });

    process.exitCode = res.status ?? 1;
  } finally {
    process.off('SIGINT', handleSignal);
    process.off('SIGTERM', handleSignal);
    cleanup();
  }
}

main();
