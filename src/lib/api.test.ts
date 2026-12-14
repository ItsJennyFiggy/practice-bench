import { describe, expect, it } from 'vitest';
import { isAppError, toAppError } from './api';

describe('IPC error guard and normalization', () => {
  it('recognizes every Rust AppError wire code across library, audio, and MIDI domains', () => {
    const backendErrorCodes = [
      'db',
      'io',
      'invalid_input',
      'not_found',
      'invalid_export',
      'last_track_guard',
      'fingerprint_mismatch',
      'audio_decode',
      'unsupported_track',
      'audio_output',
      'midi_init',
      'midi_connect',
      'midi_port_not_found',
      'internal',
    ];

    for (const code of backendErrorCodes) {
      expect(isAppError({ code, message: 'backend detail' })).toBe(true);
    }
  });

  it('rejects primitives, arrays, unknown error codes, and malformed fields', () => {
    expect(isAppError(null)).toBe(false);
    expect(isAppError([])).toBe(false);
    expect(isAppError('plain string')).toBe(false);
    expect(isAppError({ code: 'unknown_code', message: 'nope' })).toBe(false);
    expect(isAppError({ code: 123, message: 'nope' })).toBe(false);
    expect(isAppError({ code: 'not_found', message: 42 })).toBe(false);
    expect(isAppError({ code: 'db' })).toBe(false);
  });

  it('preserves valid structured backend errors when normalizing', () => {
    const err = {
      code: 'fingerprint_mismatch' as const,
      message: 'expected abc, got def',
    };

    expect(toAppError(err)).toBe(err);
  });

  it('normalizes Error instances, strings, and opaque rejections into internal errors', () => {
    expect(toAppError(new Error('disk full'))).toEqual({
      code: 'internal',
      message: 'disk full',
    });
    expect(toAppError(new Error('   '))).toEqual({
      code: 'internal',
      message: 'Unexpected error',
    });
    expect(toAppError('ipc channel closed')).toEqual({
      code: 'internal',
      message: 'ipc channel closed',
    });
    expect(toAppError('   ')).toEqual({
      code: 'internal',
      message: 'Unexpected error',
    });
    expect(toAppError(undefined)).toEqual({
      code: 'internal',
      message: 'Unexpected error',
    });
  });
});
