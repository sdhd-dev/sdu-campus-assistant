import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import baseline from './viewerGeometry.sha256.json';

test('visibility changes preserve embedded vertices, room coordinates and textures', () => {
  const html = readFileSync(new URL('../../public/campus/3d/index.html', import.meta.url), 'utf8');
  for (const [marker, expected] of Object.entries(baseline.declarations)) {
    const start = html.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    const declaration = html.slice(start, html.indexOf('\n', start)).replace(/\r$/, '');
    expect(createHash('sha256').update(declaration).digest('hex')).toBe(expected);
  }
});
