import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type {
  ExtensionRender,
  ExtensionRows,
  ExtensionTheme,
} from '@oh-my-pi/pi-coding-agent';
import { createRenderers, renderGenerateCall } from './render.js';
import { type GenerateDetails } from './tools.js';

const { renderResult } = createRenderers();

const dir = mkdtempSync(path.join(os.tmpdir(), 'omp-comfy-render-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, 'a.png');
const png = Buffer.alloc(24);
Buffer.from('89504e470d0a1a0a', 'hex').copy(png);
png.write('IHDR', 12, 'ascii');
png.writeUInt32BE(64, 16);
png.writeUInt32BE(32, 20);
writeFileSync(file, png);

const theme = { fg: (_c: string, s: string) => s } as unknown as ExtensionTheme;
const done = (details: GenerateDetails, isError = false) => ({
  content: [{ type: 'text' as const, text: 'Saved' }],
  details,
  isError,
});
const outcome = {
  files: [file],
  app: 'a',
  seeds: { '4.seed': 7 },
  width: 64,
  height: 32,
  seconds: 3,
  notes: ['size follows the input image'],
};
/** The renderer returns omp's rows escape hatch, not JSX nodes. */
function assertRows(render: ExtensionRender): ExtensionRows {
  assert.ok(render && typeof render === 'object' && 'render' in render);
  return render;
}
const lines = (c: ExtensionRender): string =>
  assertRows(c).render(120).join('\n');

test('result renders paths, size, seed and notes', () => {
  const c = renderResult(
    done({ outcome }),
    { expanded: false, isPartial: false },
    theme,
  );
  const text = lines(c);
  assert.match(text, /a\.png/);
  assert.match(text, /64x32 · seed 7 · 3 s/);
  assert.match(text, /size follows the input image/);
});

test('a partial result shows the queue, then the seconds', () => {
  const partial = (progress: GenerateDetails['progress']) =>
    lines(
      renderResult(
        done({ progress }),
        { expanded: false, isPartial: true },
        theme,
      ),
    );
  assert.match(
    partial({ promptId: 'p', seconds: 0, queuePosition: 2 }),
    /Waiting in ComfyUI's queue \(2\)/,
  );
  assert.match(partial({ promptId: 'p', seconds: 5 }), /Generating… 5 s/);
});

test('an error result shows the error text', () => {
  const c = renderResult(
    {
      content: [{ type: 'text', text: 'ComfyUI is not responding' }],
      details: {},
      isError: true,
    },
    { expanded: false, isPartial: false },
    theme,
  );
  assert.match(lines(c), /ComfyUI is not responding/);
});

test('the call line shows the app and the start of the prompt', () => {
  const c = renderGenerateCall(
    { workflow: 'folder/app', prompt: 'x'.repeat(100) },
    { expanded: false, isPartial: false },
    theme,
  );
  const text = lines(c);
  assert.match(text, /folder\/app: x+…/);
  assert.ok(text.trimEnd().length < 80);
});

const EVIL =
  'a \u001b]52;c;SGVsbG8=\u0007b \u001b[2Jc \u009b31md\u0000\u0008 \u001b]8;;http://x\u001b\\e';
const assertClean = (text: string) => {
  assert.ok(
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(text),
    JSON.stringify(text),
  );
  assert.doesNotMatch(text, /52;c|\[2J|31m|http/);
};

test('the call line strips terminal escapes from the workflow and prompt', () => {
  const text = lines(
    renderGenerateCall(
      { workflow: `w${EVIL}`, prompt: `p${EVIL}` },
      { expanded: false, isPartial: false },
      theme,
    ),
  );
  assertClean(text);
  assert.match(text, /^wa b c d e: pa b c d e/);
});

test('a result stored by 0.4.0 (no outcome) is not drawn as an error', () => {
  const colors: string[] = [];
  const c = renderResult(
    {
      content: [{ type: 'text', text: 'Saved 1 image(s):\n- a.png\n33 s' }],
      details: { files: ['a.png'], seeds: {}, seconds: 33 } as never,
    },
    { expanded: false, isPartial: false },
    {
      fg: (color: string, s: string) => {
        colors.push(color);
        return s;
      },
    } as unknown as ExtensionTheme,
  );
  assert.match(lines(c), /Saved 1 image/);
  assert.ok(!colors.includes('error'), `colors used: ${colors.join(', ')}`);
});

test('a supplied preview draws the files; a preview returning undefined keeps rows', () => {
  const calls: { files: readonly string[]; lines: string[] }[] = [];
  const marker = { render: () => ['<preview>'] };
  const withPreview = createRenderers((files, summary) => {
    calls.push({ files, lines: summary.map((l) => l.text) });
    return files.length ? marker : undefined;
  }).renderResult;
  const shown = withPreview(
    done({ outcome }),
    { expanded: false, isPartial: false },
    theme,
  );
  assert.equal(shown, marker);
  assert.deepEqual(calls.at(-1)?.files, [file]);
  assert.ok(
    calls.at(-1)?.lines.some((l) => l.includes('64x32 · seed 7 · 3 s')),
  );

  const none = createRenderers(() => undefined).renderResult(
    done({ outcome }),
    { expanded: false, isPartial: false },
    theme,
  );
  assert.match(lines(none), /a\.png/);
});
