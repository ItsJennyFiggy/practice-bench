import { describe, expect, it } from 'vitest';
import ipcErrorCodes from '../../shared/ipc-error-codes.json';
import { APP_ERROR_CODES, isAppError, toAppError } from './api';

describe('backend error recognition and normalization', () => {
  it('matches every code in the shared Rust IPC error-code contract', () => {
    expect(new Set(ipcErrorCodes).size).toBe(ipcErrorCodes.length);
    expect([...APP_ERROR_CODES].sort()).toEqual([...ipcErrorCodes].sort());

    for (const code of ipcErrorCodes) {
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
