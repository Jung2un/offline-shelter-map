import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('UI-only builds keep the same map identity, tile and index changes invalidate it', () => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'map-version-'));
  try {
    const root = join(dir, 'www'), script = join(dir, 'scripts', 'build_offline_manifest.py');
    fs.mkdirSync(join(root, 'data', 'tiles'), { recursive: true });
    fs.mkdirSync(join(dir, 'scripts'));
    fs.copyFileSync('scripts/build_offline_manifest.py', script);
    function build(file: string, body: string) {
      fs.writeFileSync(join(root, file), body);
      execFileSync(process.platform === 'win32' ? 'python' : 'python3', [script]);
      return JSON.parse(fs.readFileSync(join(root, 'offline-manifest.json'), 'utf8'));
    }
    fs.writeFileSync(join(root, 'sw.js'), 'shell-dev');
    fs.writeFileSync(join(root, 'data/tile-index.json'), '{}');
    fs.writeFileSync(join(root, 'data/tiles/a.json'), '[]');
    const first = build('index.html', 'a'), next = build('index.html', 'b');
    assert.notEqual(first.version, next.version);
    assert.match(first.mapVersion, /^v[0-9a-f]{16}$/);
    assert.equal(first.mapVersion, next.mapVersion);
    const tile = build('data/tiles/a.json', '[1]');
    assert.notEqual(tile.mapVersion, next.mapVersion);
    assert.notEqual(build('data/tile-index.json', '{"x":1}').mapVersion, tile.mapVersion);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
