import { describe, expect, it } from 'vitest';
import { planAudioDrop } from './drop-routing';

describe('planAudioDrop', () => {
  it('routes audio files dropped on the library rail to implicit song imports', () => {
    const plan = planAudioDrop(['/music/Nocturne.FLAC', ' /music/Etude.wav '], {
      kind: 'library',
    });

    expect(plan).toEqual({
      kind: 'import-songs',
      paths: ['/music/Nocturne.FLAC', '/music/Etude.wav'],
      ignoredCount: 0,
    });
  });

  it('routes audio files dropped on a song (open stage or rail row) to version additions', () => {
    const plan = planAudioDrop(['/music/piano_stem.mp3', '/music/alt.ogg'], {
      kind: 'song',
      songId: 'song-42',
    });

    expect(plan).toEqual({
      kind: 'add-versions',
      songId: 'song-42',
      paths: ['/music/piano_stem.mp3', '/music/alt.ogg'],
      ignoredCount: 0,
    });
  });

  it('filters unsupported and dotfile entries while preserving supported audio paths', () => {
    expect(
      planAudioDrop(['/music/score.pdf', '/music/.wav', '/music/take.wav'], {
        kind: 'library',
      }),
    ).toEqual({
      kind: 'import-songs',
      paths: ['/music/take.wav'],
      ignoredCount: 2,
    });
  });

  it('returns none when every dropped path is unsupported', () => {
    expect(
      planAudioDrop(['/music/readme.txt', '/music/cover.png'], {
        kind: 'library',
      }),
    ).toEqual({
      kind: 'none',
      ignoredCount: 2,
    });
  });
});
