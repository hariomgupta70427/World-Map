/**
 * Re-encodes the source Earth images into the small WebP files the app ships (needs ffmpeg).
 * Two sizes: full for desktops, `sm/` for phones and low-memory devices.  Usage: npm run textures
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'data-raw', 'textures');
const out = join(root, 'public', 'textures');

// [source file, output name, full width, small width, quality, greyscale]
const images = [
  ['earth-blue-marble.jpg', 'earth-blue-marble', 4096, 2048, 82, false],
  ['earth-night.jpg', 'earth-night', 4096, 2048, 82, false],
  ['earth-water.png', 'earth-water', 2048, 1024, 85, true],
  ['earth-topology.png', 'earth-topology', 2048, 1024, 85, true],
  ['clouds.png', 'clouds', 2048, 1024, 72, true],
];

mkdirSync(join(out, 'sm'), { recursive: true });
for (const [file, name, full, small, quality, grey] of images) {
  if (!existsSync(join(source, file))) {
    console.warn(`[textures] ${file} is missing in data-raw/textures (run npm run data); keeping the existing ${name}.webp`);
    continue;
  }
  for (const [dir, width] of [[out, full], [join(out, 'sm'), small]]) {
    const filters = [`scale=${width}:${width / 2}:flags=lanczos`, ...(grey ? ['format=gray'] : [])];
    // The cloud layer is white with an alpha channel; flatten it onto black so brightness is coverage.
    const input = file === 'clouds.png'
      ? ['-f', 'lavfi', '-i', 'color=c=black:s=4096x2048', '-i', join(source, file), '-filter_complex', `[0][1]overlay=shortest=1,${filters.join(',')}`]
      : ['-i', join(source, file), '-vf', filters.join(',')];
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...input, '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(quality), join(dir, `${name}.webp`)]);
  }
  console.log('[textures]', name);
}
