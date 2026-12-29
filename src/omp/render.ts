import type {
  ExtensionRender,
  ExtensionTheme,
  ToolRenderResultOptions,
} from '@oh-my-pi/pi-coding-agent';
import { plain } from './plain.js';
import { type GenerateDetails } from './tools.js';

const PROMPT_CHARS = 60;

/** One colored summary line of a finished generation. */
export interface SummaryLine {
  text: string;
  color: 'accent' | 'muted' | 'warning';
}

/**
 * Draws the produced images above the summary lines. Only the omp runtime entry supplies one: it
 * needs host pi-tui nodes and the host blob registry, which a plain Node test process cannot load.
 * Returning `undefined` keeps the text-only rows.
 */
export type ImagePreview = (
  files: readonly string[],
  lines: readonly SummaryLine[],
  theme: ExtensionTheme,
) => ExtensionRender | undefined;

/** omp's rows escape hatch: plain ANSI lines cut to the terminal width by the host. */
const rows = (...lines: string[]): ExtensionRender => ({
  render: () => lines,
});

/** The fields of a tool call this renderer draws, narrowed from omp's `unknown` args. */
function callFields(args: unknown): { workflow?: string; prompt?: string } {
  if (!args || typeof args !== 'object') return {};
  const record = args as Record<string, unknown>;
  return {
    workflow: typeof record.workflow === 'string' ? record.workflow : undefined,
    prompt: typeof record.prompt === 'string' ? record.prompt : undefined,
  };
}

/** `<app>: <start of the prompt>`; `generate_image` calls have no app. */
export function renderGenerateCall(
  args: unknown,
  _options: ToolRenderResultOptions,
  theme: ExtensionTheme,
): ExtensionRender {
  const { workflow, prompt: raw } = callFields(args);
  const prompt = plain(raw ?? '');
  const short =
    prompt.length > PROMPT_CHARS ? `${prompt.slice(0, PROMPT_CHARS)}…` : prompt;
  return rows(`${theme.fg('accent', plain(workflow ?? 'image'))}: ${short}`);
}

export function createRenderers(preview?: ImagePreview): {
  renderCall: typeof renderGenerateCall;
  renderResult: (
    result: {
      content: { type: string; text?: string }[];
      details?: GenerateDetails;
      isError?: boolean;
    },
    options: ToolRenderResultOptions,
    theme: ExtensionTheme,
  ) => ExtensionRender;
} {
  const renderResult = (
    result: {
      content: { type: string; text?: string }[];
      details?: GenerateDetails;
      isError?: boolean;
    },
    options: ToolRenderResultOptions,
    theme: ExtensionTheme,
  ): ExtensionRender => {
    const { progress, outcome } = result.details ?? {};
    if (options.isPartial) {
      const text =
        progress?.queuePosition !== undefined
          ? `Waiting in ComfyUI's queue (${progress.queuePosition})`
          : `Generating… ${progress?.seconds ?? 0} s`;
      return rows(theme.fg('muted', text));
    }
    if (result.isError || !outcome) {
      // Results stored by 0.4.0 have no outcome: their text is drawn plain, not as an error.
      const text = result.content.find((c) => c.type === 'text')?.text ?? '';
      return rows(
        result.isError ? theme.fg('error', plain(text)) : plain(text),
      );
    }
    const seeds = Object.values(outcome.seeds);
    const summary = [
      outcome.width ? `${outcome.width}x${outcome.height}` : '',
      seeds.length ? `seed ${seeds.join(', ')}` : '',
      `${outcome.seconds} s`,
    ]
      .filter(Boolean)
      .join(' · ');
    const lines: SummaryLine[] = [
      ...outcome.files.map((f) => ({
        text: plain(f),
        color: 'accent' as const,
      })),
      { text: plain(summary), color: 'muted' as const },
      ...outcome.notes.map((n) => ({
        text: plain(n),
        color: 'warning' as const,
      })),
    ];
    const drawn = preview?.(outcome.files, lines, theme);
    return drawn ?? rows(...lines.map((l) => theme.fg(l.color, l.text)));
  };
  return { renderCall: renderGenerateCall, renderResult };
}
