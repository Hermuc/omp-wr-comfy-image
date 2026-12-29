<div align="center">

# omp-wr-comfy-image

**Your ComfyUI workflows, inside the omp coding agent**

[![npm](https://img.shields.io/npm/v/omp-wr-comfy-image?logo=npm)](https://www.npmjs.com/package/omp-wr-comfy-image)
[![release](https://img.shields.io/github/actions/workflow/status/Hermuc/omp-wr-comfy-image/release.yml?branch=main&label=release)](https://github.com/Hermuc/omp-wr-comfy-image/actions/workflows/release.yml)
[![license](https://img.shields.io/npm/l/omp-wr-comfy-image)](LICENSE)
[![Made in Ukraine](https://img.shields.io/badge/made_in-Ukraine-ffd700.svg?labelColor=0057b7)](https://github.com/web-revizor)

</div>

Ask [omp](https://omp.sh) for a picture. It runs your workflow in ComfyUI, shows the result in the terminal (native in
Tern) and saves the file to your project.

- **Your own workflows.** Anything saved in ComfyUI's App Mode that makes images works, custom nodes included.
- **Create and edit.** The agent can change a picture it has just made or an image file from your project.
- **Few tokens.** The agent gets file paths, not image tokens, and opens a file only when it needs to look.
- **Inline preview.** Tool results draw the saved image as an omp image node: native in Tern, and in terminals that
  speak a graphics protocol (Kitty, iTerm2, Sixel). Other terminals fall back to the paths and summary rows.
- **Small models too.** [Simple mode](#simple-mode-for-small-models) leaves one tool that is hard to get wrong.

## Quick start

You need omp ≥ 19.8.15 and a running ComfyUI (≥ 0.38; tested with 0.50.0). Building from source needs Node 24.

```bash
omp plugin install omp-wr-comfy-image
```

Or link a local plugin while developing:

```bash
omp plugin link ./omp-wr-comfy-image
```

1. In omp, run `/comfy-install-workflows`. It adds [ready-made workflows](#ready-made-workflows) to ComfyUI and lists the
   model files you still have to download.
2. Ask the agent: "generate a lighthouse at sunset with comfyui qwen21_t2i, 16:9".

The plugin declares its extension in `package.json` under `omp.extensions`.

## Use your own workflow

Open a workflow in ComfyUI, switch to App Mode, pick the inputs to expose and save it. Each input you expose becomes a
param the agent can set.

![A workflow in ComfyUI's App Mode: text, seed, steps, aspect ratio and megapixels on the right](docs/images/app-mode.png)

The agent works with two tools:

| Tool                    | What it does                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------- |
| `comfy_workflow_inputs` | lists the workflows and their params                                                  |
| `comfy_generate`        | runs a workflow with a prompt, input images, aspect ratio, size (1K/2K/4K) and params |

Param names, sizes, seeds and reply format: [Parameters](docs/parameters.md).

## Ready-made workflows

They use core ComfyUI nodes only. A file that is already in ComfyUI is never overwritten.

| Model           | Create an image   | Edit an image      |
| --------------- | ----------------- | ------------------ |
| FLUX.3 klein    | `flux3_klein_t2i` | `flux3_klein_edit` |
| Ideogram 4.6    | `ideogram46_t2i`  | `ideogram46_edit`  |
| MOSS-Image      | `moss_t2i`        | `moss_edit`        |
| Qwen-Image 2.1  | `qwen21_t2i`      | `qwen21_edit`      |
| FLUX.2 klein 4B | `flux2_klein_t2i` | `flux2_klein_edit` |

FLUX.2 klein is deprecated. Model files, licenses and timings: [Workflows](docs/workflows.md).

## Simple mode for small models

Small models often get tool arguments wrong. Run `/comfy-mode simple` and pick one workflow for creating images and one
for editing them. The agent then has a single tool, `generate_image`, with a prompt, an optional image, aspect ratio and
size. `/comfy-mode full` brings everything back.

How it compares on a small free model: [Configuration](docs/configuration.md#simple-mode).

## Documentation

- [Configuration](docs/configuration.md): server URL, excluded workflows, timeouts, simple mode, status line
- [Parameters](docs/parameters.md): tool arguments, param names, values, seeds, reply format
- [Workflows](docs/workflows.md): ready-made workflows, model files, licenses, examples
- [Troubleshooting](docs/troubleshooting.md): common errors

## License

[Apache License 2.0](LICENSE); keep the [NOTICE](NOTICE) file when redistributing. The package bundles
zod and [omptype](THIRD_PARTY_NOTICES.md) (MIT). ComfyUI, omp and the models are separate projects of their respective owners.
The models have their own licenses, and Qwen-Image 2.1, FLUX.3 klein and Ideogram 4.6 limit commercial use: see
[Model licenses](docs/workflows.md#model-licenses).
