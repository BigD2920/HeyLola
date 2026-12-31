import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');

test('NSIS installer installeert per gebruiker, start geminimaliseerd en bewaart gebruikersgegevens', () => {
  const nsi = fs.readFileSync(path.join(ROOT, 'installer', 'hey-lola.nsi'), 'utf8');
  assert.match(nsi, /RequestExecutionLevel user/);
  assert.match(nsi, /SW_SHOWMINIMIZED/);
  assert.equal(nsi.includes('SW_SHOWNORMAL'), false);
  assert.equal(nsi.includes('$APPDATA\\HeyLola'), false, 'Uninstall mag %APPDATA%\\HeyLola niet verwijderen');
});

test('Windows installer workflow blijft veilig op PRs en publiceert alleen op v*-tags', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'windows-installer.yml'), 'utf8');
  assert.equal(yml.includes('pull_request_target'), false);
  assert.match(yml, /permissions:\s*\n\s*contents:\s*read/);
  assert.match(yml, /if:\s*startsWith\(github\.ref,\s*'refs\/tags\/v'\)/);
  assert.match(yml, /gh release create/);
});

test('launcher.cjs logt naar launcher.log zonder te crashen bij fouten', () => {
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'launcher.cjs'), 'utf8');
  assert.match(src, /launcher\.log/);
  assert.match(src, /function schrijfLog/);
});
