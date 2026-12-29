import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { fakeComfy } from '../core/testing/fakeComfy.js';
import { resolutionApp, txt2img } from '../core/testing/fixtures.js';
import { FULL_GUIDELINES, SIMPLE_GUIDELINES } from './guidance.js';
import { foldIntoParams } from './fold.js';

// CONFIG_FILE and CACHE_FILE come from the home folder when the modules load.
const home = mkdtempSync(path.join(os.tmpdir(), 'omp-comfy-omp-'));
process.env.USERPROFILE = home;
process.env.HOME = home;
const configFile = path.join(home, '.omp', 'agent', 'wr-comfy-image.json');
const cacheFile = path.join(
  home,
  '.omp',
  'agent',
  'cache',
  'wr-comfy-image.json',
);
const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
  rmSync(home, { recursive: true, force: true });
});

interface Tool {
  name: string;
  description: string;
  parameters: {
    toJsonSchema(): { properties: Record<string, { enum?: string[] }> };
  };
  defaultInactive?: boolean;
  loadMode?: string;
  approval?: string;
  execute: (
    id: string,
    params: object,
    signal: AbortSignal | undefined,
    onUpdate: undefined,
    ctx: { cwd: string; ui?: unknown },
  ) => Promise<{
    content: { text: string }[];
    details?: { outcome?: { files: string[] } };
  }>;
}
interface Command {
  handler: (args: string, ctx: object) => Promise<void>;
}

/**
 * Registration as omp does it: a newly registered tool becomes active unless it sets
 * `defaultInactive: true`, and with a tool list given at start (`--tools`) only listed ones do.
 */
function fakePi(active = ['read', 'eval', 'mcp__x'], allowed?: string[]) {
  const state = {
    tools: new Map<string, Tool>(),
    registrations: [] as string[],
    active: [...active],
    commands: new Map<string, Command>(),
    handlers: new Map<string, (e: object, ctx: object) => unknown>(),
    notices: [] as string[],
    selects: [] as string[][],
    answers: [] as string[],
  };
  const api = {
    registerTool: (t: Tool) => {
      const isNew = !state.tools.has(t.name);
      state.tools.set(t.name, t);
      state.registrations.push(t.name);
      const allowedHere = allowed
        ? allowed.includes(t.name)
        : t.defaultInactive !== true;
      if (isNew && allowedHere && !state.active.includes(t.name)) {
        state.active.push(t.name);
      }
    },
    getActiveTools: () => [...state.active],
    setActiveTools: (names: string[]) =>
      Promise.resolve(
        (state.active = names.filter((n) => !allowed || allowed.includes(n))),
      ),
    registerCommand: (name: string, c: Command) => state.commands.set(name, c),
    on: (event: string, h: (e: object, ctx: object) => unknown) =>
      state.handlers.set(event, h),
  };
  const ctx = {
    cwd: home,
    hasUI: true,
    mode: 'tui',
    ui: {
      notify: (text: string) => state.notices.push(text),
      select: (_title: string, options: string[]) => {
        state.selects.push(options);
        return Promise.resolve(state.answers.shift());
      },
      setStatus: () => undefined,
    },
  };
  const run = async (command: string, args = ''): Promise<void> =>
    state.commands.get(command)?.handler(args, ctx);
  return { api, state, ctx, run };
}

async function load(
  pi: ReturnType<typeof fakePi>,
): Promise<ReturnType<typeof fakePi>> {
  const { comfyImage } = await import('./extension.js');
  await comfyImage(pi.api as never);
  return pi;
}

const savedMode = (): unknown =>
  (JSON.parse(readFileSync(configFile, 'utf8')) as { mode?: unknown }).mode;

const writeConfig = (body: object): void => {
  mkdirSync(path.dirname(configFile), { recursive: true });
  writeFileSync(configFile, JSON.stringify(body));
};

beforeEach(() => {
  rmSync(configFile, { force: true });
  rmSync(cacheFile, { force: true });
  fakeComfy();
});

test('only the configured tier registers active, as top-level omp tools', async () => {
  const { state } = await load(fakePi());
  for (const [name, inactive] of [
    ['comfy_workflow_inputs', false],
    ['comfy_generate', false],
    ['generate_image', true],
  ] as const) {
    const tool = state.tools.get(name);
    assert.equal(tool?.defaultInactive, inactive, name);
    assert.equal(tool?.loadMode, 'essential', name);
  }
  assert.equal(state.tools.get('comfy_workflow_inputs')?.approval, 'read');
  assert.equal(state.tools.get('comfy_generate')?.approval, 'write');
  assert.equal(state.tools.get('generate_image')?.approval, 'write');
});

test('guidelines reach the system prompt for the active tier only', async () => {
  const { state } = await load(fakePi());
  const before = state.handlers.get('before_agent_start');
  const result = (await before?.({ systemPrompt: ['base'] }, {})) as {
    systemPrompt?: string[];
  };
  assert.deepEqual(result?.systemPrompt?.[0], 'base');
  const rules = result?.systemPrompt?.slice(1) ?? [];
  assert.ok(rules.length, 'rules added');
  assert.ok(rules.some((r) => r.includes('comfy_generate')));

  state.active = ['read'];
  assert.equal(await before?.({ systemPrompt: ['base'] }, {}), undefined);
});

test('every full guideline names its tool', () => {
  assert.ok(FULL_GUIDELINES.length > 0);
  assert.ok(SIMPLE_GUIDELINES.length > 0);
  for (const rule of FULL_GUIDELINES) {
    assert.ok(
      rule.includes('comfy_generate') || rule.includes('comfy_workflow_inputs'),
      rule,
    );
  }
  for (const rule of SIMPLE_GUIDELINES) {
    assert.ok(rule.includes('generate_image'), rule);
  }
});

test('a tool list the user started omp with is respected', async () => {
  const { state } = await load(fakePi(['read'], ['read']));
  assert.deepEqual(state.active, ['read']);
});

test('switching in a session limited by --tools says the tools stay off', async () => {
  writeConfig({ mode: 'full', simple: { text: 'a' } });
  const pi = await load(fakePi(['read'], ['read']));
  await pi.run('comfy-mode', 'simple');
  assert.deepEqual(pi.state.active, ['read']);
  assert.match(
    pi.state.notices.at(-1) ?? '',
    /^Simple mode saved\. This session was started with a tool list/,
  );
});

test('the configured tier is active at start', async () => {
  writeConfig({ simple: { text: 'a' } });
  const { state } = await load(fakePi());
  assert.deepEqual(state.active, ['read', 'eval', 'mcp__x', 'generate_image']);
});

test('switching tiers keeps every non-comfy tool as it was', async () => {
  writeConfig({ mode: 'full', simple: { text: 'a' } });
  const pi = await load(fakePi(['read', 'eval', 'mcp__x']));
  assert.deepEqual(pi.state.active, [
    'read',
    'eval',
    'mcp__x',
    'comfy_workflow_inputs',
    'comfy_generate',
  ]);
  await pi.run('comfy-mode', 'simple');
  assert.deepEqual(pi.state.active, [
    'read',
    'eval',
    'mcp__x',
    'generate_image',
  ]);
  await pi.run('comfy-mode', 'full');
  assert.deepEqual(pi.state.active, [
    'read',
    'eval',
    'mcp__x',
    'comfy_workflow_inputs',
    'comfy_generate',
  ]);
  assert.equal(savedMode(), 'full');
});

test('tools register from the cache when ComfyUI is down', async () => {
  await load(fakePi());
  const server = fakeComfy();
  server.up = false;
  const pi = await load(fakePi());
  assert.match(
    pi.state.tools.get('comfy_generate')?.description ?? '',
    /^a: /m,
  );
  assert.ok(pi.state.active.includes('comfy_generate'));
});

test('simple mode without apps asks for them and saves them', async () => {
  const pi = await load(fakePi());
  pi.state.answers.push('a', '(none)');
  await pi.run('comfy-mode', 'simple');
  assert.deepEqual(JSON.parse(readFileSync(configFile, 'utf8')), {
    mode: 'simple',
    simple: { text: 'a' },
  });
  assert.ok(pi.state.active.includes('generate_image'));
  assert.deepEqual(pi.state.notices.at(-1), 'Simple mode on.');
});

test('the picker and notices show server text without terminal escape sequences', async () => {
  const evil = 'evil\u001b]0;pwned\u0007\u001b[2J';
  fakeComfy({ [`${evil}.app.json`]: txt2img() });
  const pi = await load(fakePi());
  pi.state.answers.push('evil', '(none)');
  await pi.run('comfy-simple');
  const shown = pi.state.selects.flat().join('|');
  assert.ok(!shown.includes('\u001b'), JSON.stringify(shown));
  // The picked name maps back to the workflow's real id.
  assert.deepEqual(
    (JSON.parse(readFileSync(configFile, 'utf8')) as { simple: unknown })
      .simple,
    { text: evil },
  );
  pi.ctx.ui.select = () => Promise.reject(new Error('boom\u001b[2J end'));
  await pi.run('comfy-simple');
  assert.equal(pi.state.notices.at(-1), 'boom end');
});

test('/comfy-simple off switches to full and saves mode full', async () => {
  writeConfig({ simple: { text: 'a' } });
  const pi = await load(fakePi());
  await pi.run('comfy-simple', 'off');
  assert.equal(savedMode(), 'full');
  assert.ok(pi.state.active.includes('comfy_generate'));
  assert.equal(pi.state.notices.at(-1), 'Full tools on.');
});

test('simple tool schema follows the text app size inputs', async () => {
  const server = fakeComfy({ 'r.app.json': resolutionApp() });
  writeConfig({ simple: { text: 'r' } });
  const pi = await load(fakePi());
  const props = () =>
    pi.state.tools.get('generate_image')?.parameters.toJsonSchema()
      .properties ?? {};
  assert.deepEqual(props().aspect_ratio?.enum, ['1:1', '3:2', '16:9']);
  assert.deepEqual(props().size?.enum, ['1K', '2K', '4K']);

  server.files['r.app.json'] = txt2img();
  await pi.state.tools
    .get('comfy_workflow_inputs')
    ?.execute('1', {}, undefined, undefined, pi.ctx);
  assert.equal(props().aspect_ratio, undefined);
  assert.equal(props().size, undefined);
});

test('generate tools return the outcome in details', async () => {
  writeConfig({ simple: { text: 'a' } });
  const pi = await load(fakePi());
  for (const [name, params] of [
    ['comfy_generate', { workflow: 'a', prompt: 'x' }],
    ['generate_image', { prompt: 'x' }],
  ] as const) {
    const tool = pi.state.tools.get(name);
    const result = await tool?.execute(
      '1',
      params,
      undefined,
      undefined,
      pi.ctx,
    );
    assert.equal(result?.details?.outcome?.files.length, 1, name);
    assert.match(result?.content[0]?.text ?? '', /Saved 1 image/);
  }
});

test('the description follows the workflow list, only when it changes', async () => {
  const server = fakeComfy();
  const pi = await load(fakePi());
  const count = () =>
    pi.state.registrations.filter((n) => n === 'comfy_generate').length;
  const inputs = pi.state.tools.get('comfy_workflow_inputs');
  assert.equal(count(), 1);
  await inputs?.execute('1', {}, undefined, undefined, pi.ctx);
  assert.equal(count(), 1, 'same list: nothing registered again');
  server.files['b.app.json'] = txt2img();
  await inputs?.execute('2', {}, undefined, undefined, pi.ctx);
  assert.equal(count(), 2);
  assert.match(
    pi.state.tools.get('comfy_generate')?.description ?? '',
    /^b: /m,
  );
  assert.ok(
    pi.state.active.includes('comfy_generate'),
    'still active after re-registering',
  );
});

test('workflow params passed beside params are moved into params', async () => {
  const server = fakeComfy();
  const pi = await load(fakePi());
  const merged = foldIntoParams(
    { workflow: 'a', prompt: 'x', seed: 42, params: { cfg: 5 } },
    ['workflow', 'prompt', 'params'],
  );
  assert.deepEqual(merged, {
    workflow: 'a',
    prompt: 'x',
    params: { seed: 42, cfg: 5 },
  });
  // omp keeps unknown root keys through validation; execute folds them before running.
  await pi.state.tools
    .get('comfy_generate')
    ?.execute(
      '1',
      { workflow: 'a', prompt: 'x', seed: 42, params: { cfg: 5 } },
      undefined,
      undefined,
      pi.ctx,
    );
  assert.equal(server.prompts[0]?.['4']?.inputs.seed, 42);
});

test('stray keys beside a params value that is not an object stay as they are', () => {
  const args = { workflow: 'a', prompt: 'x', params: 'seed=5', seed: 7 };
  assert.deepEqual(
    foldIntoParams(args, ['workflow', 'prompt', 'params']),
    args,
  );
});

test('an aborted run clears the status and cancels the job', async () => {
  // A run that is never aborted fails after this instead of hanging.
  writeConfig({ timeoutMs: 1500 });
  const server = fakeComfy();
  server.stuck = true;
  const pi = await load(fakePi());
  const statuses: (string | undefined)[] = [];
  const controller = new AbortController();
  const ctx = {
    ...pi.ctx,
    ui: {
      ...pi.ctx.ui,
      setStatus: (_key: string, text: string | undefined) => {
        statuses.push(text);
        if (text) controller.abort();
      },
    },
  };
  await assert.rejects(
    pi.state.tools
      .get('comfy_generate')
      ?.execute(
        '1',
        { workflow: 'a', prompt: 'x' },
        controller.signal,
        undefined,
        ctx,
      ) ?? Promise.reject(new Error('no tool')),
    /cancelled/,
  );
  assert.ok(statuses.length >= 2);
  assert.equal(statuses.at(-1), undefined);
  assert.ok(server.requests.some((r) => r.startsWith('POST /api/jobs/')));
});
