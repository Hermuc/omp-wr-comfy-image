/** Moves keys the schema does not declare into `params`, where a model meant them to go. */
export function foldIntoParams(
  args: unknown,
  known: readonly string[],
): unknown {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args;
  const own = new Set(known);
  const out: Record<string, unknown> = {};
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (own.has(key)) out[key] = value;
    else extra[key] = value;
  }
  if (!Object.keys(extra).length) return args;
  const params = out.params;
  // A params value that is not an object is left for validation to report.
  if (
    params !== undefined &&
    (!params || typeof params !== 'object' || Array.isArray(params))
  )
    return args;
  out.params = { ...extra, ...params };
  return out;
}
