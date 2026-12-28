import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function createSilentSineWav(
  durationSeconds: number,
  sampleRate = 44_100,
): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = Math.floor(durationSeconds * sampleRate);
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  // Quiet 440 Hz sine wave so audio output stays gentle if speakers are unmuted.
  const amplitude = Math.round(0.05 * 32_767);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(
      Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude,
    );
    buffer.writeInt16LE(sample, 44 + i * 2);
  }

  return buffer;
}

const hadExternalRunDir = Boolean(process.env.PRACTICE_BENCH_E2E_RUN_DIR);
const runDir =
  process.env.PRACTICE_BENCH_E2E_RUN_DIR ??
  mkdtempSync(path.join(os.tmpdir(), 'practice-bench-wdio-'));
process.env.PRACTICE_BENCH_E2E_RUN_DIR = runDir;

const dataDir = path.join(runDir, 'data');
const fixturesDir = path.join(runDir, 'fixtures');
const wavFixturePath = path.join(fixturesDir, 'practice-fixture.wav');

mkdirSync(dataDir, { recursive: true });
mkdirSync(fixturesDir, { recursive: true });
if (!existsSync(wavFixturePath)) {
  writeFileSync(wavFixturePath, createSilentSineWav(4));
}

const binaryName =
  process.platform === 'win32' ? 'practice-bench.exe' : 'practice-bench';
const appBinaryPath =
  process.env.PRACTICE_BENCH_BIN ??
  path.resolve(process.cwd(), 'src-tauri', 'target', 'debug', binaryName);

export const config: WebdriverIO.Config = {
  runner: 'local',
  specs: ['./e2e-tauri/**/*.e2e.ts'],
  maxInstances: 1,
  capabilities: [
    {
      browserName: 'tauri',
      'tauri:options': {
        application: appBinaryPath,
      },
    } as WebdriverIO.Capabilities,
  ],
  logLevel: 'warn',
  waitforTimeout: 15_000,
  connectionRetryTimeout: 120_000,
  connectionRetryCount: 3,
  services: [
    [
      '@wdio/tauri-service',
      {
        driverProvider: 'embedded',
        captureBackendLogs: false,
        captureFrontendLogs: false,
        env: {
          PRACTICE_BENCH_DATA_DIR: dataDir,
        },
      },
    ],
  ],
  framework: 'mocha',
  reporters: ['spec'],
  mochaOpts: {
    ui: 'bdd',
    timeout: 60_000,
  },
  onComplete() {
    if (!hadExternalRunDir) {
      rmSync(runDir, { recursive: true, force: true });
    }
  },
};
