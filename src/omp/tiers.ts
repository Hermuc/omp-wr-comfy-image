import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent';
import type { Tier } from '../core/config.js';

export const SIMPLE_TOOLS = ['generate_image'];
export const FULL_TOOLS = ['comfy_workflow_inputs', 'comfy_generate'];

/** The active tool set with this plugin's tools set to `tier`; every other tool keeps its place. */
export function nextActiveTools(active: string[], tier: Tier): string[] {
  const ours = new Set([...SIMPLE_TOOLS, ...FULL_TOOLS]);
  return [
    ...active.filter((name) => !ours.has(name)),
    ...(tier === 'simple' ? SIMPLE_TOOLS : FULL_TOOLS),
  ];
}

/** Returns false when omp kept the tier's tools off (a session started with a tool list without them). */
export async function activateTier(
  pi: ExtensionAPI,
  tier: Tier,
): Promise<boolean> {
  const active = pi.getActiveTools();
  const next = nextActiveTools(active, tier);
  if (next.join() !== active.join()) await pi.setActiveTools(next);
  const now = pi.getActiveTools();
  return (tier === 'simple' ? SIMPLE_TOOLS : FULL_TOOLS).every((n) =>
    now.includes(n),
  );
}
