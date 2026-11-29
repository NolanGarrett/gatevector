import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// Use the official packer: checking only app.json misses the SDK-derived floor.
test('the packaged host requirement admits the US App Store 2.4.1 client', () => {
  const sdk = JSON.parse(readFileSync('node_modules/@evenrealities/even_hub_sdk/package.json'));
  const tmp = mkdtempSync(join(tmpdir(), 'gatevector-host-'));
  try {
    const site = join(tmp, 'site'); mkdirSync(site); writeFileSync(join(site, 'index.html'), '<title>GateVector</title>');
    const result = JSON.parse(execFileSync(process.execPath, ['node_modules/@evenrealities/evenhub-cli/main.js', 'pack', 'app.json', site, '--sdk-ver', sdk.version, '--json', '-o', join(tmp, 'probe.ehpk')], { encoding: 'utf8' }));
    assert.equal(result.ok, true);
    assert.match(result.min_app_version, /^\d+\.\d+\.\d+$/);
    const [major, minor, patch] = result.min_app_version.split('.').map(Number);
    assert.ok(major < 2 || (major === 2 && (minor < 4 || (minor === 4 && patch <= 1))), `Package requires Even ${result.min_app_version}; store client is 2.4.1`);
    assert.equal(result.min_app_version, sdk.minAppVersion);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
