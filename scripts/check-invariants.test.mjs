import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { checkInvariants, formatViolation } from './check-invariants.mjs';

function withTempRepo(files, run) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pb-invariants-'));
  try {
    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = path.join(dir, relPath);
      mkdirSync(path.dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content, 'utf8');
    }
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('checkInvariants', () => {
  it('flags forbidden backdrop-filter in Svelte and CSS', () => {
    withTempRepo(
      {
        'src/lib/Modal.svelte':
          '<style>.m { backdrop-filter: blur(8px); }</style>',
        'src/styles/app.css': '.p { -webkit-backdrop-filter: blur(4px); }',
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.equal(hits.length, 2);
        assert.ok(hits.every((h) => h.rule === 'no-backdrop-filter'));
        assert.match(formatViolation(hits[0]), /tokens\.css/);
      },
    );
  });

  it('flags HTML5 draggable attributes and setAttribute calls while ignoring comments', () => {
    withTempRepo(
      {
        'src/lib/Row.svelte':
          '<!-- avoids draggable -->\n<p title="the draggable attribute">ok</p>\n<div draggable="true"></div>\n<button onclick={() => fn(a > b)} draggable>x</button>',
        'src/lib/drag.ts':
          "// Intentionally avoids HTML5 draggable.\nel.setAttribute('draggable', 'true');",
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.equal(hits.length, 3);
        assert.deepEqual(
          hits.map((h) => [h.file, h.line, h.rule]),
          [
            ['src/lib/drag.ts', 2, 'no-html5-draggable'],
            ['src/lib/Row.svelte', 3, 'no-html5-draggable'],
            ['src/lib/Row.svelte', 4, 'no-html5-draggable'],
          ],
        );
        assert.match(formatViolation(hits[0]), /Pointer Events/);
      },
    );
  });

  it('flags focus:ring-0 across Svelte, CSS, and TypeScript', () => {
    withTempRepo(
      {
        'src/lib/Btn.svelte': '<button class="focus:ring-0">Save</button>',
        'src/styles/btn.css':
          '/* focus:ring-0 */\n.btn { color: inherit; }\n/* ok */ .focus:ring-0 {}',
        'src/lib/btn.ts': "export const cls = 'focus:ring-0';",
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.deepEqual(
          hits.map((h) => [h.file, h.line, h.rule]),
          [
            ['src/lib/Btn.svelte', 1, 'no-focus-ring-zero'],
            ['src/lib/btn.ts', 1, 'no-focus-ring-zero'],
            ['src/styles/btn.css', 3, 'no-focus-ring-zero'],
          ],
        );
        assert.match(formatViolation(hits[0]), /:focus-visible/);
      },
    );
  });

  it('flags pure #000000, #000000ff, and #000 while allowing rgba shadows', () => {
    withTempRepo(
      {
        'src/styles/bad.css':
          '.a { color: #000000; }\n.b { color: #000; }\n.c { box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45); }\n.d { color: #00000f; }\n.e { color: #000000ff; }',
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.deepEqual(
          hits.map((h) => [h.line, h.rule]),
          [
            [1, 'no-pure-black-ink'],
            [2, 'no-pure-black-ink'],
            [5, 'no-pure-black-ink'],
          ],
        );
        assert.match(formatViolation(hits[0]), /tokens\.css/);
      },
    );
  });

  it('flags font sizes below 11px while allowing 11px and larger', () => {
    withTempRepo(
      {
        'src/styles/type.css':
          ':root { --text-tiny-size: 10px; --text-ok-size: 11px; }\n.a { font-size: 10.5px; }\n.b { font-size: 11px; }',
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.deepEqual(
          hits.map((h) => [h.line, h.rule]),
          [
            [1, 'min-font-size-11px'],
            [2, 'min-font-size-11px'],
          ],
        );
        assert.match(formatViolation(hits[0]), /--text-label-sm-size/);
      },
    );
  });

  it('enforces Tauri IPC/dialog boundary outside src/lib/api.ts while allowing webview hook', () => {
    withTempRepo(
      {
        'src/lib/api.ts':
          "import { invoke } from '@tauri-apps/api/core';\nimport { listen } from '@tauri-apps/api/event';\nimport { open } from '@tauri-apps/plugin-dialog';",
        'src/lib/native-file-drop.ts':
          "const { getCurrentWebview } = await import('@tauri-apps/api/webview');",
        'src/lib/bad.ts': "import { invoke } from '@tauri-apps/api/core';",
        'src/lib/bad-dialog.svelte':
          "<script>import { open } from '@tauri-apps/plugin-dialog';</script>",
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.deepEqual(
          hits.map((h) => [h.file, h.line, h.rule]),
          [
            ['src/lib/bad-dialog.svelte', 1, 'tauri-ipc-boundary'],
            ['src/lib/bad.ts', 1, 'tauri-ipc-boundary'],
          ],
        );
        assert.match(formatViolation(hits[0]), /src\/lib\/api\.ts/);
      },
    );
  });

  it('enforces localStorage boundary outside src/lib/theme.ts and tests', () => {
    withTempRepo(
      {
        'src/lib/theme.ts': 'export const s = globalThis.localStorage;',
        'src/lib/theme.test.ts': 'localStorage.clear();',
        'src/test/helper.ts': 'localStorage.clear();',
        'src/lib/stores/bad.ts': 'localStorage.setItem("k", "v");',
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.deepEqual(
          hits.map((h) => [h.file, h.line, h.rule]),
          [['src/lib/stores/bad.ts', 1, 'local-storage-boundary']],
        );
        assert.match(formatViolation(hits[0]), /src\/lib\/theme\.ts/);
      },
    );
  });

  it('enforces Rust audio/midi isolation from tauri and rusqlite while ignoring comments', () => {
    withTempRepo(
      {
        'src-tauri/src/audio/ok.rs':
          '// never use tauri::AppHandle here\npub fn f() {}',
        'src-tauri/src/audio/bad.rs': 'use tauri::Manager;\n',
        'src-tauri/src/midi/bad.rs':
          'fn g() { let _ = rusqlite::Connection::open_in_memory(); }',
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.deepEqual(
          hits.map((h) => [h.file, h.line, h.rule]),
          [
            ['src-tauri/src/audio/bad.rs', 1, 'rust-core-isolation'],
            ['src-tauri/src/midi/bad.rs', 1, 'rust-core-isolation'],
          ],
        );
        assert.match(formatViolation(hits[0]), /src-tauri\/src\/commands\//);
      },
    );
  });

  it('flags Date.now mockReturnValueOnce chains without flagging unrelated mockReturnValueOnce calls', () => {
    withTempRepo(
      {
        'src/lib/ok.test.ts':
          'const t = Date.now();\nsaveMock.mockReturnValueOnce(first);',
        'src/lib/bad.test.ts':
          "vi.spyOn(Date, 'now').mockReturnValueOnce(100).mockReturnValueOnce(200);",
        'src/lib/bad.spec.ts':
          "vi.spyOn(Date, 'now').mockReturnValueOnce(300);",
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.deepEqual(
          hits.map((h) => [h.file, h.line, h.rule]),
          [
            ['src/lib/bad.spec.ts', 1, 'no-date-now-mock-chain'],
            ['src/lib/bad.test.ts', 1, 'no-date-now-mock-chain'],
          ],
        );
        assert.match(formatViolation(hits[0]), /vi\.useFakeTimers/);
      },
    );
  });

  it('flags ctrlKey || metaKey and metaKey || ctrlKey in WheelEvent and onwheel handlers while allowing KeyboardEvent handlers', () => {
    withTempRepo(
      {
        'src/lib/keyboard-shortcuts.ts':
          'export function handleKey(event: KeyboardEvent) {\n  if (event.metaKey || event.ctrlKey) return true;\n  return false;\n}',
        'src/lib/overload-ok.ts':
          'export interface Handlers { onWheel(event: WheelEvent): void; }\nexport function handleKey(event: KeyboardEvent) {\n  if (event.ctrlKey || event.metaKey) return true;\n  return false;\n}\nexport function onWheel(event: WheelEvent): void;\nexport function onOtherKey(event: KeyboardEvent) {\n  if (event.metaKey || event.ctrlKey) return true;\n  return false;\n}',
        'src/lib/wheel-ok.ts':
          'export function handleWheel(event: WheelEvent) {\n  // Avoid event.ctrlKey || event.metaKey here.\n  if (event.ctrlKey && !event.metaKey) return "pinch";\n  return "other";\n}',
        'src/lib/wheel-bad.ts':
          'export function handleWheel(event: WheelEvent): void {\n  if (event.ctrlKey || event.metaKey) zoom();\n}\nexport const inline = (e: WheelEvent) => e.metaKey || e.ctrlKey;\nexport function withPrefix(id: string, event: WheelEvent): void {\n  if (event.ctrlKey || event.shiftKey || event.metaKey) zoom(id);\n}\nel.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) zoom(); });',
        'src/lib/Wheel.svelte':
          '<script lang="ts">\n  function onStageWheel(event: WheelEvent): void {\n    const mod = event.metaKey || event.ctrlKey;\n    if (mod) zoom();\n  }\n</script>\n<div onwheel={(e) => { if (e.ctrlKey || e.metaKey) zoom(); }}></div>\n<div onwheel={(e) => e.ctrlKey || e.metaKey}></div>\n',
        'src/lib/wheel-helper.test.ts':
          'export function testWheel(event: WheelEvent) { return event.ctrlKey || event.metaKey; }',
      },
      (dir) => {
        const hits = checkInvariants(dir);
        assert.deepEqual(
          hits.map((h) => [h.file, h.line, h.rule]),
          [
            ['src/lib/wheel-bad.ts', 2, 'no-wheel-ctrl-meta-conflation'],
            ['src/lib/wheel-bad.ts', 4, 'no-wheel-ctrl-meta-conflation'],
            ['src/lib/wheel-bad.ts', 6, 'no-wheel-ctrl-meta-conflation'],
            ['src/lib/wheel-bad.ts', 8, 'no-wheel-ctrl-meta-conflation'],
            ['src/lib/Wheel.svelte', 3, 'no-wheel-ctrl-meta-conflation'],
            ['src/lib/Wheel.svelte', 7, 'no-wheel-ctrl-meta-conflation'],
            ['src/lib/Wheel.svelte', 8, 'no-wheel-ctrl-meta-conflation'],
          ],
        );
        assert.match(formatViolation(hits[0]), /resolveWaveformWheelAction/);
      },
    );
  });
});
