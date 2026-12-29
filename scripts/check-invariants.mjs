import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Strip comments while keeping line numbers identical by replacing removed
 * characters with spaces (preserving `\n`). Does not lex JS regex literals.
 */
function blankOut(text) {
  return text.replace(/[^\n]/g, ' ');
}

function stripScriptOrRustComments(source, { rust = false } = {}) {
  let out = '';
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === '/' && next === '/') {
      const start = i;
      i += 2;
      while (i < len && source[i] !== '\n') i++;
      out += blankOut(source.slice(start, i));
      continue;
    }

    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i++;
      if (i < len) i += 2;
      out += blankOut(source.slice(start, i));
      continue;
    }

    if (ch === '"' || (!rust && (ch === "'" || ch === '`'))) {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const sc = source[i];
        out += sc;
        i++;
        if (sc === '\\' && i < len) {
          out += source[i];
          i++;
          continue;
        }
        if (sc === quote) break;
      }
      continue;
    }

    if (rust && ch === "'") {
      // Skip char literals like '\'' or 'a' without confusing lifetimes like 'a:
      if (source[i + 1] === '\\' && source[i + 3] === "'") {
        out += source.slice(i, i + 4);
        i += 4;
        continue;
      }
      if (source[i + 1] && source[i + 2] === "'") {
        out += source.slice(i, i + 3);
        i += 3;
        continue;
      }
    }

    out += ch;
    i++;
  }

  return out;
}

function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, blankOut);
}

function stripSvelteComments(source) {
  let out = source.replace(/<!--[\s\S]*?-->/g, blankOut);
  out = out.replace(
    /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (_m, open, body, close) =>
      open + stripScriptOrRustComments(body, { rust: false }) + close,
  );
  out = out.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_m, open, body, close) => open + stripCssComments(body) + close,
  );
  return out;
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function stripTagsContent(svelteSource, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>[\\s\\S]*?<\\/${tagName}>`, 'gi');
  return svelteSource.replace(re, blankOut);
}

function findHtmlDraggableAttributes(templateOnly) {
  const hits = [];
  let i = 0;
  const len = templateOnly.length;

  while (i < len) {
    if (
      templateOnly[i] !== '<' ||
      !/[a-zA-Z]/.test(templateOnly[i + 1] ?? '')
    ) {
      i++;
      continue;
    }

    const tagStart = i;
    i++;
    let braceDepth = 0;
    let quote = null;
    while (i < len) {
      const ch = templateOnly[i];
      if (quote) {
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === quote) quote = null;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      if (ch === '{') {
        braceDepth++;
        i++;
        continue;
      }
      if (ch === '}' && braceDepth > 0) {
        braceDepth--;
        i++;
        continue;
      }
      if (ch === '>' && braceDepth === 0) {
        i++;
        break;
      }
      i++;
    }

    const tag = templateOnly.slice(tagStart, i);
    const attrZone = tag.replace(/(["'])(?:\\.|(?!\1)[\s\S])*\1/g, blankOut);
    const attrMatch = attrZone.match(/[\s/]draggable(?:\s*=|\s|\/?>)/);
    if (attrMatch) {
      hits.push(tagStart + (attrMatch.index ?? 0));
    }
  }

  return hits;
}

function findMatchingBraceEnd(text, openBraceIndex) {
  let depth = 1;
  let i = openBraceIndex + 1;
  const len = text.length;

  while (i < len) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      i++;
      while (i < len) {
        if (text[i] === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (text[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return i + 1;
      }
    }
    i++;
  }

  return len;
}

function findArrowExpressionEnd(text, startIndex) {
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let i = startIndex;
  const len = text.length;

  while (i < len) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      i++;
      while (i < len) {
        if (text[i] === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (text[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '(') {
      parenDepth++;
    } else if (ch === ')') {
      if (parenDepth === 0) return i;
      parenDepth--;
    } else if (ch === '[') {
      bracketDepth++;
    } else if (ch === ']') {
      if (bracketDepth === 0) return i;
      bracketDepth--;
    } else if (ch === '{') {
      braceDepth++;
    } else if (ch === '}') {
      if (braceDepth === 0) return i;
      braceDepth--;
    } else if (
      parenDepth === 0 &&
      bracketDepth === 0 &&
      braceDepth === 0 &&
      (ch === ';' || ch === ',')
    ) {
      return i;
    }
    i++;
  }

  return len;
}

function findWheelCtrlMetaConflations(code) {
  const ranges = [];
  const bracedPatterns = [
    /\bfunction\b[^{};]*\([^)]*:[^)]*\bWheelEvent\b[^)]*\)\s*(?::[^{}=;]+)?\{/g,
    /\([^)]*:[^)]*\bWheelEvent\b[^)]*\)\s*(?::[^{}=;]+)?=>\s*\{/g,
    /\b[A-Za-z_$][\w$]*\s*\([^)]*:[^)]*\bWheelEvent\b[^)]*\)\s*(?::[^{}=;]+)?\{/g,
    /\b(?:onwheel\s*=\s*\{?|addEventListener\s*\(\s*['"]wheel['"]\s*,\s*)(?:function\b[^{};]*\{|\([^)]*\)\s*(?::[^{}=;]+)?=>\s*\{|[A-Za-z_$][\w$]*\s*=>\s*\{)/g,
  ];

  for (const pattern of bracedPatterns) {
    let match;
    while ((match = pattern.exec(code)) !== null) {
      const openBrace = match.index + match[0].length - 1;
      ranges.push([openBrace, findMatchingBraceEnd(code, openBrace)]);
    }
  }

  const exprPatterns = [
    /\([^)]*:[^)]*\bWheelEvent\b[^)]*\)\s*(?::[^{}=;]+)?=>\s*(?!\{)/g,
    /\b(?:onwheel\s*=\s*\{?|addEventListener\s*\(\s*['"]wheel['"]\s*,\s*)(?:\([^)]*\)\s*(?::[^{}=;]+)?|[A-Za-z_$][\w$]*)\s*=>\s*(?!\{)/g,
  ];

  for (const pattern of exprPatterns) {
    let match;
    while ((match = pattern.exec(code)) !== null) {
      const start = match.index + match[0].length;
      ranges.push([start, findArrowExpressionEnd(code, start)]);
    }
  }

  // Split handler bodies on statement and lower-precedence boundaries so
  // chained `ctrlKey || shiftKey || metaKey` expressions are caught while
  // separate `if` checks and `&&` guards stay clean.
  const boundaryRe =
    /&&|[;{}?,:]|(?<![=!<>])=(?![=>])|\b(?:if|else|return|throw|const|let|var|case|break|continue)\b/g;
  const hitIndices = new Set();

  for (const [start, end] of ranges) {
    const body = code.slice(start, end);
    boundaryRe.lastIndex = 0;
    let chunkStart = 0;
    let boundary;
    const checkChunk = (chunk, offset) => {
      if (!chunk.includes('||')) return;
      const ctrlMatch = /\bctrlKey\b/.exec(chunk);
      const metaMatch = /\bmetaKey\b/.exec(chunk);
      if (ctrlMatch && metaMatch) {
        hitIndices.add(
          start + offset + Math.min(ctrlMatch.index, metaMatch.index),
        );
      }
    };
    while ((boundary = boundaryRe.exec(body)) !== null) {
      checkChunk(body.slice(chunkStart, boundary.index), chunkStart);
      chunkStart = boundary.index + boundary[0].length;
    }
    checkChunk(body.slice(chunkStart), chunkStart);
  }

  return [...hitIndices].sort((a, b) => a - b);
}

function walkFiles(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }

  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry);
    const stats = statSync(full, { throwIfNoEntry: false });
    if (!stats) continue;
    if (stats.isDirectory()) {
      files.push(...walkFiles(full));
    } else if (stats.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

function addRegexViolations(
  violations,
  relPath,
  text,
  regex,
  rule,
  message,
  replacement,
) {
  const globalRe = new RegExp(
    regex.source,
    regex.flags.includes('g') ? regex.flags : `${regex.flags}g`,
  );
  let match;
  while ((match = globalRe.exec(text)) !== null) {
    violations.push({
      file: relPath,
      line: lineNumberAt(text, match.index),
      rule,
      message,
      replacement,
    });
  }
}

export function checkInvariants(rootDir) {
  const violations = [];
  const srcFiles = walkFiles(path.join(rootDir, 'src'));
  const rustFiles = [
    ...walkFiles(path.join(rootDir, 'src-tauri', 'src', 'audio')),
    ...walkFiles(path.join(rootDir, 'src-tauri', 'src', 'midi')),
  ];

  for (const fullPath of srcFiles) {
    const rel = toPosixRel(rootDir, fullPath);
    const isSvelte = rel.endsWith('.svelte');
    const isCss = rel.endsWith('.css');
    const isTs = rel.endsWith('.ts');
    const isTest =
      rel.endsWith('.test.ts') ||
      rel.endsWith('.spec.ts') ||
      rel.startsWith('src/test/');

    if (!isSvelte && !isCss && !isTs) continue;

    const raw = readFileSync(fullPath, 'utf8');
    const code = isSvelte
      ? stripSvelteComments(raw)
      : isCss
        ? stripCssComments(raw)
        : stripScriptOrRustComments(raw, { rust: false });

    if (isSvelte || isCss) {
      addRegexViolations(
        violations,
        rel,
        code,
        /(?:^|[^a-zA-Z0-9_-])(?:-webkit-)?backdrop-filter\s*:/,
        'no-backdrop-filter',
        'CSS backdrop-filter is forbidden in studio chrome',
        'use opaque surface tokens from src/styles/tokens.css (for example var(--color-surface-elevated))',
      );

      addRegexViolations(
        violations,
        rel,
        code,
        /#000000(?:ff)?\b|#000(?![0-9a-fA-F])/i,
        'no-pure-black-ink',
        'Pure #000000 / #000 color literal is forbidden',
        'use ink tokens from src/styles/tokens.css (for example var(--color-accent-on-primary) or var(--color-ink-primary))',
      );

      const fontSizeRe =
        /(?:font-size|--text-[a-z0-9-]+-size)\s*:\s*([0-9]*\.?[0-9]+)\s*px\b/gi;
      let match;
      while ((match = fontSizeRe.exec(code)) !== null) {
        if (Number(match[1]) < 11) {
          violations.push({
            file: rel,
            line: lineNumberAt(code, match.index),
            rule: 'min-font-size-11px',
            message: `Font size ${match[1]}px is below the 11px minimum`,
            replacement:
              'use >= 11px or typography tokens (--text-label-sm-size, --text-keycap-size) from src/styles/tokens.css',
          });
        }
      }
    }

    if (isSvelte) {
      const templateOnly = stripTagsContent(
        stripTagsContent(code, 'script'),
        'style',
      );
      for (const index of findHtmlDraggableAttributes(templateOnly)) {
        violations.push({
          file: rel,
          line: lineNumberAt(templateOnly, index),
          rule: 'no-html5-draggable',
          message: 'HTML5 draggable attribute is forbidden inside Tauri',
          replacement:
            'use Pointer Events (pointerdown/pointermove/elementsFromPoint/pointerup; see src/lib/track-drag.svelte.ts)',
        });
      }
    }

    addRegexViolations(
      violations,
      rel,
      code,
      /focus:ring-0/,
      'no-focus-ring-zero',
      'Suppressing focus outlines with focus:ring-0 is forbidden',
      'keep explicit 2px solid :focus-visible outlines from src/styles/tokens.css',
    );

    if (isSvelte || isTs) {
      addRegexViolations(
        violations,
        rel,
        code,
        /setAttribute\(\s*['"]draggable['"]/,
        'no-html5-draggable',
        'HTML5 draggable attribute is forbidden inside Tauri',
        'use Pointer Events (pointerdown/pointermove/elementsFromPoint/pointerup; see src/lib/track-drag.svelte.ts)',
      );

      if (!isTest && rel !== 'src/lib/api.ts') {
        addRegexViolations(
          violations,
          rel,
          code,
          /(?:from\s+|import\(\s*)['"]@tauri-apps\/(?:api\/(?:core|event)|plugin-dialog)['"]/,
          'tauri-ipc-boundary',
          'Direct @tauri-apps/api/{core,event} or plugin-dialog imports are forbidden outside src/lib/api.ts',
          'route invoke, listen, and dialog calls through src/lib/api.ts',
        );
      }

      if (!isTest && rel !== 'src/lib/theme.ts') {
        addRegexViolations(
          violations,
          rel,
          code,
          /\blocalStorage\b/,
          'local-storage-boundary',
          'Direct localStorage access is forbidden outside src/lib/theme.ts',
          'route theme persistence through src/lib/theme.ts (guarded) or app settings through src/lib/api.ts',
        );
      }

      if (isSvelte || !isTest) {
        for (const index of findWheelCtrlMetaConflations(code)) {
          violations.push({
            file: rel,
            line: lineNumberAt(code, index),
            rule: 'no-wheel-ctrl-meta-conflation',
            message:
              'Wheel handlers must not conflate ctrlKey and metaKey with ||',
            replacement:
              'route wheel events through resolveWaveformWheelAction in src/lib/waveform-math.ts so browser-synthesized trackpad pinch (ctrlKey) stays distinct from Cmd+scroll (metaKey)',
          });
        }
      }
    }

    if (isTs && isTest) {
      addRegexViolations(
        violations,
        rel,
        code,
        /(?:spyOn\(\s*Date\s*,\s*['"]now['"]\s*\)|Date\.now\b)[^;]{0,250}?\bmockReturnValueOnce\b/,
        'no-date-now-mock-chain',
        'Date.now mockReturnValueOnce chains are fragile',
        'use vi.useFakeTimers() with vi.setSystemTime() or vi.advanceTimersByTime()',
      );
    }
  }

  for (const fullPath of rustFiles) {
    if (!fullPath.endsWith('.rs')) continue;
    const rel = toPosixRel(rootDir, fullPath);
    const raw = readFileSync(fullPath, 'utf8');
    const code = stripScriptOrRustComments(raw, { rust: true });

    addRegexViolations(
      violations,
      rel,
      code,
      /\buse\s+(?:crate::)?(?:tauri|rusqlite)\b|\b(?:tauri|rusqlite)::/,
      'rust-core-isolation',
      'Core audio/midi modules must not import tauri or rusqlite',
      'keep src-tauri/src/{audio,midi}/ isolated and orchestrate Tauri/SQLite from src-tauri/src/commands/',
    );
  }

  violations.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.rule.localeCompare(b.rule),
  );
  return violations;
}

export function formatViolation(v) {
  return `${v.file}:${v.line}: [${v.rule}] ${v.message} -> ${v.replacement}`;
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  const rootDir = process.cwd();
  const violations = checkInvariants(rootDir);
  if (violations.length > 0) {
    for (const violation of violations) {
      console.error(formatViolation(violation));
    }
    console.error(`\nFound ${violations.length} invariant violation(s).`);
    process.exit(1);
  }
}
