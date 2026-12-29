/** @jsxImportSource @oh-my-pi/pi-tui */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ExtensionRender } from '@oh-my-pi/pi-coding-agent';
import { registerBlob } from '@oh-my-pi/pi-tui/native/blobs';
import type { ImagePreview } from './render.js';

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/** Transcript images keep the same bounds as omp's own inline attachments. */
const MAX = { w: '100ch', h: '20lines' } as const;

/**
 * Draws saved images as omp `image` nodes (terminal graphics protocol where supported, native in
 * Tern) above the summary lines. Files that cannot be read are skipped; the path line remains.
 */
export const previewImages: ImagePreview = (files, lines, theme) => {
  const images = files.flatMap((file) => {
    try {
      const bytes = new Uint8Array(readFileSync(file));
      const mime = MIME[path.extname(file).toLowerCase()] ?? 'image/png';
      return [
        <image
          key={file}
          blob={registerBlob(bytes, mime)}
          alt={path.basename(file)}
          max={MAX}
        />,
      ];
    } catch {
      return [];
    }
  });
  if (!images.length) return undefined;
  const render: ExtensionRender = (
    <col>
      {images}
      {lines.map((line, index) => (
        <text key={`line-${index}`} spans={[{ s: line.color, t: line.text }]} />
      ))}
    </col>
  );
  // The theme is applied through the span style tokens above; keep the argument part of the contract.
  void theme;
  return render;
};
