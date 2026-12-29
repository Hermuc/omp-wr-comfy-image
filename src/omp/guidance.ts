/** Must-follow rules, appended to the system prompt while the full tools are active. Each names its tool. */
export const FULL_GUIDELINES = [
  'Copy comfy_generate workflow names exactly with their folder (folder/name); call comfy_workflow_inputs once for a workflow whose params you do not know.',
  'Pass comfy_generate only the params the request needs; never invent a param, choice or file name, and set seed only to repeat or vary a result.',
  'For comfy_generate use aspect_ratio ("16:9") and size ("1K", "2K", "4K") rather than computing pixel params.',
  'Write a comfy_generate prompt for a new image as a full caption in English: subject, setting, composition, lighting and style in concrete words, expanding a short request; for an edit say what changes, then name what must stay unchanged; put text that must appear in the image in double quotes.',
  'If a comfy_generate result ignored the request, run it again with another seed before changing anything else; do not retry more than twice without asking the user.',
  'After comfy_generate, read a saved file only when you need to look at it; tell the user the path and the seed.',
];

export const SIMPLE_GUIDELINES = [
  'Use generate_image once per requested image. For a new image write the prompt as a full caption in English (subject, setting, composition, lighting, style), expanding a short request; for an edit pass the file in image and say what changes, then name what must stay unchanged; put text that must appear in the image in double quotes.',
  'After generate_image, read a saved file only when you need to look at it.',
];

/** Guidelines for the tier the active tools belong to; empty when neither tier is active. */
export function activeGuidelines(active: readonly string[]): string[] {
  const names = new Set(active);
  return [
    ...(names.has('comfy_generate') || names.has('comfy_workflow_inputs')
      ? FULL_GUIDELINES
      : []),
    ...(names.has('generate_image') ? SIMPLE_GUIDELINES : []),
  ];
}
