import contract from '../../shared/playback-dsp-contract.json';
import type { PlaybackDspParams, Track } from './api';
import { clampNumeric } from './format';
import { validBpm } from './loop-contract';

export const MIN_TEMPO_RATIO: number = contract.minTempoRatio;
export const MAX_TEMPO_RATIO: number = contract.maxTempoRatio;
export const DEFAULT_TEMPO_RATIO: number = contract.defaultTempoRatio;
export const MIN_PITCH_SEMITONES: number = contract.minPitchSemitones;
export const MAX_PITCH_SEMITONES: number = contract.maxPitchSemitones;
export const DEFAULT_PITCH_SEMITONES: number = contract.defaultPitchSemitones;
export const MIN_FINE_TUNE_CENTS: number = contract.minFineTuneCents;
export const MAX_FINE_TUNE_CENTS: number = contract.maxFineTuneCents;
export const DEFAULT_FINE_TUNE_CENTS: number = contract.defaultFineTuneCents;

export const MIN_TEMPO_PERCENT = Math.round(MIN_TEMPO_RATIO * 100);
export const MAX_TEMPO_PERCENT = Math.round(MAX_TEMPO_RATIO * 100);
export const DEFAULT_TEMPO_PERCENT = Math.round(DEFAULT_TEMPO_RATIO * 100);
export const TEMPO_STEP_PERCENT = 5;
export const TEMPO_FINE_STEP_PERCENT = 1;
export const FINE_TUNE_STEP_CENTS = 5;
export const FINE_TUNE_FINE_STEP_CENTS = 1;

export const DEFAULT_PLAYBACK_DSP: Readonly<PlaybackDspParams> = {
  tempo_ratio: DEFAULT_TEMPO_RATIO,
  pitch_semitones: DEFAULT_PITCH_SEMITONES,
  fine_tune_cents: DEFAULT_FINE_TUNE_CENTS,
};

export function clampPlaybackDsp(params: PlaybackDspParams): PlaybackDspParams {
  return {
    tempo_ratio: Number(
      clampNumeric(
        params.tempo_ratio,
        MIN_TEMPO_RATIO,
        MAX_TEMPO_RATIO,
      ).toFixed(4),
    ),
    pitch_semitones: Math.round(
      clampNumeric(
        params.pitch_semitones,
        MIN_PITCH_SEMITONES,
        MAX_PITCH_SEMITONES,
      ),
    ),
    fine_tune_cents: Math.round(
      clampNumeric(
        params.fine_tune_cents,
        MIN_FINE_TUNE_CENTS,
        MAX_FINE_TUNE_CENTS,
      ),
    ),
  };
}

export function isDefaultTempoRatio(tempoRatio: number): boolean {
  return Math.abs(tempoRatio - DEFAULT_TEMPO_RATIO) <= 1e-4;
}

export function isDefaultPitch(
  pitchSemitones: number,
  fineTuneCents: number,
): boolean {
  return (
    pitchSemitones === DEFAULT_PITCH_SEMITONES &&
    fineTuneCents === DEFAULT_FINE_TUNE_CENTS
  );
}

export function isDefaultPlaybackDsp(params: PlaybackDspParams): boolean {
  return (
    isDefaultTempoRatio(params.tempo_ratio) &&
    isDefaultPitch(params.pitch_semitones, params.fine_tune_cents)
  );
}

export function resolveTrackDsp(
  track: Pick<
    Track,
    'tempo_ratio' | 'pitch_semitones' | 'fine_tune_cents'
  > | null,
): PlaybackDspParams {
  if (!track) {
    return { ...DEFAULT_PLAYBACK_DSP };
  }
  return clampPlaybackDsp({
    tempo_ratio: track.tempo_ratio ?? DEFAULT_TEMPO_RATIO,
    pitch_semitones: track.pitch_semitones ?? DEFAULT_PITCH_SEMITONES,
    fine_tune_cents: track.fine_tune_cents ?? DEFAULT_FINE_TUNE_CENTS,
  });
}

export function formatTempoLabel(
  tempoRatio: number,
  baseBpm: number | null,
): string {
  const pct = Math.round(
    clampNumeric(tempoRatio, MIN_TEMPO_RATIO, MAX_TEMPO_RATIO) * 100,
  );
  const valid = validBpm(baseBpm);
  if (valid !== null) {
    const derivedBpm = Math.round((valid * pct) / 100);
    return `${pct}% · ${derivedBpm} BPM`;
  }
  return `${pct}%`;
}

export function formatSemitones(pitchSemitones: number): string {
  const rounded = Math.round(
    clampNumeric(pitchSemitones, MIN_PITCH_SEMITONES, MAX_PITCH_SEMITONES),
  );
  return rounded > 0 ? `+${rounded} st` : `${rounded} st`;
}

export function formatCents(fineTuneCents: number): string {
  const rounded = Math.round(
    clampNumeric(fineTuneCents, MIN_FINE_TUNE_CENTS, MAX_FINE_TUNE_CENTS),
  );
  return rounded > 0 ? `+${rounded}¢` : `${rounded}¢`;
}

export function formatPitchLabel(
  pitchSemitones: number,
  fineTuneCents: number,
): string {
  const base = formatSemitones(pitchSemitones);
  const cents = Math.round(
    clampNumeric(fineTuneCents, MIN_FINE_TUNE_CENTS, MAX_FINE_TUNE_CENTS),
  );
  return cents === 0 ? base : `${base} · ${formatCents(cents)}`;
}
