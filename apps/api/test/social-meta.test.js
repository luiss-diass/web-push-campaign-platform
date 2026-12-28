import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ROOT_DIR } from '../src/config.js';

const read = (file) => fs.readFileSync(path.join(ROOT_DIR, 'apps/web', file));

test('metadados de compartilhamento no HTML inicial, com imagem absoluta', () => {
  const html = read('index.html').toString();
  const meta = Object.fromEntries([...html.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  for (const key of ['description', 'og:title', 'og:description', 'og:type', 'og:url', 'twitter:card', 'twitter:image']) {
    assert.ok(meta[key], key);
  }
  assert.match(meta['og:image'], /^https:\/\/.+\/og-cover\.png$/);
  assert.equal(meta['twitter:image'], meta['og:image']);
  assert.equal(meta['og:image:width'], '1200');
  assert.equal(meta['og:image:height'], '630');
});

test('capa é um PNG 1200×630', () => {
  const png = read('public/og-cover.png');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
});
