import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

// The repository is public: anyone can open issues and pull requests. These
// checks keep the workflows from ever handing a stranger the office's keys.
const DIR = new URL('../../.github/workflows/', import.meta.url);
const flujos = async () =>
  Promise.all((await readdir(DIR)).filter((f) => f.endsWith('.yml')).map(async (f) => [f, await readFile(new URL(f, DIR), 'utf8')]));

test('no workflow runs on events that carry a stranger’s code with the keys', async () => {
  for (const [f, y] of await flujos()) {
    assert.doesNotMatch(y, /pull_request_target|workflow_run|issue_comment|discussion/, f);
  }
});

test('every workflow states its permissions instead of inheriting the default', async () => {
  for (const [f, y] of await flujos()) assert.match(y, /^permissions:\n/m, f);
});

test('text a stranger can write never goes straight into a shell command', async () => {
  // Titles, bodies, branch names and comments go through env:, never inside run:.
  const peligrosas = /\$\{\{\s*github\.(event\.(issue|pull_request|comment|review|head_commit|commits|discussion)\.(title|body|head\.ref|label\.description)|head_ref)/;
  for (const [f, y] of await flujos()) {
    for (const bloque of y.split(/\n(?= +- )/)) {
      const run = /run: ?\|?([\s\S]*?)(?=\n {8}[a-z-]+:|\n {6}- |$)/.exec(bloque)?.[1] ?? '';
      assert.doesNotMatch(run, peligrosas, `${f}: ${run.slice(0, 80)}`);
    }
  }
});

test('the pull-request checks get no secrets and cannot write', async () => {
  const y = (await flujos()).find(([f]) => f === 'oficina-pruebas.yml')[1];
  assert.match(y, /^permissions:\n {2}contents: read\n(?! {2}\w)/m);
  assert.doesNotMatch(y, /secrets\./);
  assert.match(y, /persist-credentials: false/);
});

test('sending to social needs Lucas’s own label', async () => {
  const y = (await flujos()).find(([f]) => f === 'oficina-distribucion.yml')[1];
  assert.match(y, /github\.event\.label\.name == 'oficina:enviar' && github\.event\.sender\.login == 'lucasgilgon'/);
  assert.match(y, /types: \[labeled\]/);
});
