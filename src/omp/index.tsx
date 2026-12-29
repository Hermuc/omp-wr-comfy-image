/** @jsxImportSource @oh-my-pi/pi-tui */
import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent';
import { comfyImage } from './extension.js';
import { previewImages } from './preview.js';

/** omp plugin entry: the shared extension factory plus inline image rendering. */
export default function ompComfyImage(pi: ExtensionAPI): Promise<void> {
  return comfyImage(pi, { preview: previewImages });
}
