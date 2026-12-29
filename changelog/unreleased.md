## Unreleased

### Changed

- Ported from pi to the omp coding agent (≥ 19.8.15) and renamed to `omp-wr-comfy-image`: the package manifest uses
  `omp.extensions`, tools use omp's extension API (`defaultInactive`, `loadMode: "essential"`, `approval`), switching
  tiers awaits `setActiveTools`, and tool results are drawn with omp renderers. Requires omp 19.8.15 or newer.
- Config and cache moved from `~/.pi/agent/` to `~/.omp/agent/`; generated images are saved under `.omp/images/`,
  uploaded inputs are named `omp-…`, and bundled workflows save under `output/omp/`.
- Tool guidance for the active tier is appended to the system prompt on `before_agent_start` (omp tools have no
  `promptGuidelines`); the pi codemode namespace was removed.

### Added

- Tool results draw the generated image inline as an omp `image` node (native in Tern, graphics-protocol terminals),
  falling back to path and summary rows where images are not supported.
