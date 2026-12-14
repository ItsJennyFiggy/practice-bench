export const SUPPORTED_AUDIO_EXTENSIONS = [
  '.flac',
  '.mp3',
  '.wav',
  '.ogg',
] as const;

/**
 * `library`: empty state or empty rail space (each file becomes a new song).
 * `song`: the open song on the stage or a hovered song row in the rail.
 */
export type DropTarget = { kind: 'library' } | { kind: 'song'; songId: string };

export type DropPlan =
  | { kind: 'import-songs'; paths: string[]; ignoredCount: number }
  | {
      kind: 'add-versions';
      songId: string;
      paths: string[];
      ignoredCount: number;
    }
  | { kind: 'none'; ignoredCount: number };

export function isSupportedAudioPath(path: string): boolean {
  const trimmed = path.trim().toLowerCase();
  const sepIdx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= sepIdx + 1) {
    return false;
  }
  const ext = trimmed.slice(dotIdx);
  return (SUPPORTED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);
}

export function planAudioDrop(
  paths: readonly string[],
  target: DropTarget,
): DropPlan {
  const valid = paths.map((path) => path.trim()).filter(isSupportedAudioPath);
  const ignoredCount = paths.length - valid.length;
  if (valid.length === 0) {
    return { kind: 'none', ignoredCount };
  }
  if (target.kind === 'song') {
    return {
      kind: 'add-versions',
      songId: target.songId,
      paths: valid,
      ignoredCount,
    };
  }
  return {
    kind: 'import-songs',
    paths: valid,
    ignoredCount,
  };
}
