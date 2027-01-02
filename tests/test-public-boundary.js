const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.join(__dirname, '..');
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {cwd: root, encoding: 'utf8'})
  .trim().split('\n').filter(f => fs.existsSync(path.join(root, f)));

test('only website files are in this public repo', () => {
  assert.deepEqual(files.filter(f => !/^(docs\/|tests\/|\.github\/|README\.md$|\.gitignore$)/.test(f)), []);
  assert.deepEqual(files.filter(f => /\.(py|sh|md|env|toml|ya?ml)$/.test(f) && !/^(README\.md|\.github\/)/.test(f)), []);
});

test('nothing here sends a server key', () => {
  const self = path.basename(__filename);
  const bad = files.filter(f => /\.(js|html|json|ya?ml|md)$/.test(f) && !f.endsWith(self))
    .filter(f => /X-API-Key|PUSH_API_KEY|api\/push\//i.test(fs.readFileSync(path.join(root, f), 'utf8')));
  assert.deepEqual(bad, []);
});
