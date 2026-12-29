import type { ToolDefinition } from '@oh-my-pi/pi-coding-agent';
import { type Static, Type } from '@oh-my-pi/omptype/typebox';
import { type SimpleMode } from '../core/config.js';
import {
  type AppSummary,
  type ComfyCore,
  type GenerateOutcome,
  type GenerateRequest,
  type Progress,
  SIZES,
} from '../core/index.js';
import { foldIntoParams } from './fold.js';
import { createRenderers, type ImagePreview } from './render.js';
import { runStatus } from './status.js';

/**
 * A registered tool. `any` for the schema parameter because omp's `ToolDefinition` is invariant in
 * it: a tool with a concrete parameter schema is not assignable to `ToolDefinition<TSchema>`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OmpTool = ToolDefinition<any, any>;

/** What a generate result keeps for rendering: the outcome, or the progress while running. */
export interface GenerateDetails {
  outcome?: GenerateOutcome;
  progress?: Progress;
}

/** Called after every call that may have refreshed the app list. */
export interface ToolDeps {
  core: ComfyCore;
  afterCall: () => void;
  /** omp runtime image preview; absent in Node tests, which then render text rows. */
  preview?: ImagePreview;
}

/** omp's per-tool fields every tool in this plugin shares. */
const COMMON = {
  loadMode: 'essential',
} as const;

/** A string schema limited to the given values; a plain enum every provider accepts. */
const stringEnum = (values: readonly string[], description: string) =>
  Type.Enum([...values], { description });

const SIZE_PARAM = stringEnum(SIZES, 'Output size: 1K, 2K or 4K');

function resultText(outcome: GenerateOutcome): string {
  const seeds = Object.values(outcome.seeds);
  return [
    `Saved ${outcome.files.length} image(s):`,
    ...outcome.files.map((f) => `- ${f}`),
    outcome.width ? `${outcome.width}x${outcome.height}` : '',
    seeds.length ? `seed: ${seeds.join(', ')}` : '',
    `${outcome.seconds} s`,
    ...outcome.notes.map((n) => `Note: ${n}`),
    'Read a file to look at it.',
  ]
    .filter(Boolean)
    .join('\n');
}

type Update = (partial: {
  content: { type: 'text'; text: string }[];
  details: GenerateDetails;
}) => void;

async function generate(
  deps: ToolDeps,
  req: GenerateRequest,
  signal: AbortSignal | undefined,
  onUpdate: Update | undefined,
  ctx: {
    cwd: string;
    ui?: { setStatus(key: string, text: string | undefined): void };
  },
) {
  const status = runStatus(ctx.ui);
  try {
    const outcome = await deps.core.generate(req, {
      cwd: ctx.cwd,
      signal,
      onProgress: (progress) => {
        status.update(progress);
        onUpdate?.({
          content: [
            {
              type: 'text',
              text:
                progress.queuePosition === undefined
                  ? `Generating... ${progress.seconds} s`
                  : `Waiting in ComfyUI's queue (${progress.queuePosition})`,
            },
          ],
          details: { progress },
        });
      },
    });
    // Paths only: an image in the result costs tokens on every later turn,
    // and the model can read the file when it needs to look.
    return {
      content: [{ type: 'text' as const, text: resultText(outcome) }],
      details: { outcome },
    };
  } finally {
    status.clear();
    deps.afterCall();
  }
}

const list = (apps: AppSummary[], pick: (a: AppSummary) => string): string =>
  apps.map(pick).join(', ') || 'none yet';

export function fullTools(deps: ToolDeps): OmpTool[] {
  const apps = deps.core.cachedApps();
  const renderers = createRenderers(deps.preview);
  const inputsParams = Type.Object({
    workflow: Type.Optional(
      Type.String({ description: 'Workflow name; omit to list all' }),
    ),
    verbose: Type.Optional(
      Type.Boolean({
        description: 'Also show node titles, full keys and every choice',
      }),
    ),
  });
  /** The fields a generate call may carry; also the root keys `foldIntoParams` keeps. */
  const generateFields = {
    workflow: Type.String({ description: 'Workflow name' }),
    prompt: Type.Optional(
      Type.String({ description: 'What to generate, or the edit instruction' }),
    ),
    images: Type.Optional(
      Type.Array(Type.String(), {
        description:
          'Input image files inside the project (relative paths, or the paths an earlier result returned; png, jpg, webp or gif), in the order the workflow takes them',
      }),
    ),
    aspect_ratio: Type.Optional(
      Type.String({
        description: 'W:H, e.g. "16:9"; for workflows that list aspect ratios',
      }),
    ),
    size: Type.Optional(SIZE_PARAM),
    params: Type.Optional(
      Type.Record(
        Type.String(),
        Type.Union([Type.String(), Type.Number(), Type.Boolean()]),
        {
          description: 'Workflow params by name, e.g. {"seed": 42, "steps": 8}',
        },
      ),
    ),
  } as const;
  const generateParams = Type.Object(generateFields);
  const sizes = (a: AppSummary): string =>
    [
      a.aspectRatios.length ? `aspect_ratio ${a.aspectRatios.join('|')}` : '',
      a.hasSize ? 'size' : '',
    ]
      .filter(Boolean)
      .join(', ');

  const inputsTool: ToolDefinition<typeof inputsParams, { count: number }> = {
    ...COMMON,
    name: 'comfy_workflow_inputs',
    label: 'ComfyUI workflows',
    approval: 'read',
    description:
      'Lists the ComfyUI image workflows and the params each one accepts (name: type or choices (= default, or random each run)). ' +
      'Call it before comfy_generate to see the param names. ' +
      `Workflows: ${list(apps, (a) => a.id)}.`,
    parameters: inputsParams,
    async execute(_id, params: Static<typeof inputsParams>) {
      try {
        const text = await deps.core.describe(params.workflow, params.verbose);
        return {
          content: [{ type: 'text' as const, text }],
          details: { count: deps.core.cachedApps().length },
        };
      } finally {
        deps.afterCall();
      }
    },
  };

  type GenerateParams = Static<typeof generateParams>;
  const generateTool: ToolDefinition<typeof generateParams, GenerateDetails> = {
    ...COMMON,
    name: 'comfy_generate',
    label: 'ComfyUI generate',
    approval: 'write',
    renderCall: renderers.renderCall,
    renderResult: renderers.renderResult,
    description:
      'Generates images with a ComfyUI workflow, saves them in the project under .omp/images/ and returns their paths. ' +
      'Example: {"workflow":"<name>","prompt":"a red fox in snow, watercolor","aspect_ratio":"16:9","params":{"seed":42}}. ' +
      'Param names are exactly as listed below; unset params keep the workflow defaults; ' +
      'a wrong value is answered with the allowed ones. For image-to-image pass input files in "images". ' +
      'comfy_workflow_inputs shows choices, ranges and defaults.\n' +
      `Workflows:\n${
        apps
          .map((a) => {
            const s = sizes(a);
            return s ? `${a.line} [${s}]` : a.line;
          })
          .join('\n') || 'none yet'
      }`,
    parameters: generateParams,
    execute: (_id, raw, signal, onUpdate, ctx) => {
      // omp keeps unknown root keys through validation (schema does not forbid extras):
      // fold params a model put beside `params` ({"seed": 42}) into `params`.
      const params = foldIntoParams(
        raw,
        Object.keys(generateFields),
      ) as GenerateParams;
      return generate(
        deps,
        {
          app: params.workflow,
          prompt: params.prompt,
          images: params.images,
          params: params.params,
          aspectRatio: params.aspect_ratio,
          size: params.size,
        },
        signal,
        onUpdate,
        ctx,
      );
    },
  };
  return [inputsTool, generateTool] as OmpTool[];
}

interface SimpleParams {
  prompt: string;
  image?: string;
  aspect_ratio?: string;
  size?: string;
}

export function simpleTool(
  deps: ToolDeps,
  simple: SimpleMode | undefined,
): OmpTool {
  const renderers = createRenderers(deps.preview);
  const text = deps.core.cachedApps().find((a) => a.id === simple?.text);
  const ratios = text?.aspectRatios ?? [];
  const aspect =
    ratios.length === 0
      ? undefined
      : ratios[0] === 'any'
        ? Type.String({ description: 'Aspect ratio W:H, e.g. "16:9"' })
        : stringEnum(ratios, 'Aspect ratio of a new image');
  const params = Type.Object({
    prompt: Type.String({
      description: 'What to generate, or the edit instruction',
    }),
    image: Type.Optional(
      Type.String({
        description: 'Image file inside the project to edit; omit to create',
      }),
    ),
    ...(aspect ? { aspect_ratio: Type.Optional(aspect) } : {}),
    ...(text?.hasSize ? { size: Type.Optional(SIZE_PARAM) } : {}),
  });
  const extras = [aspect ? '"aspect_ratio"' : '', text?.hasSize ? '"size"' : '']
    .filter(Boolean)
    .join(' and ');

  const tool: ToolDefinition<typeof params, GenerateDetails> = {
    ...COMMON,
    name: 'generate_image',
    label: 'Generate image',
    approval: 'write',
    renderCall: renderers.renderCall,
    renderResult: renderers.renderResult,
    description:
      'Generates an image and returns the path of the saved file. ' +
      'To create: {"prompt":"a red fox in snow, watercolor"}. ' +
      'To edit: {"prompt":"make it winter","image":"photo.png"}, where prompt says only what to change.' +
      (extras ? ` A new image can also take ${extras}.` : ''),
    parameters: params,
    execute: (_id, raw, signal, onUpdate, ctx) => {
      const p = raw as SimpleParams;
      const app = p.image ? simple?.edit : simple?.text;
      if (!app) {
        throw new Error(
          `Stop. Tell the user: no workflow is set for ${p.image ? 'editing' : 'creating'} images; they can pick one with /comfy-mode simple.`,
        );
      }
      return generate(
        deps,
        {
          app,
          prompt: p.prompt,
          images: p.image ? [p.image] : [],
          aspectRatio: p.aspect_ratio,
          size: p.size,
        },
        signal,
        onUpdate,
        ctx,
      );
    },
  };
  return tool as OmpTool;
}
