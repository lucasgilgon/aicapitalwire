/**
 * The AI-infrastructure tracker on a phone, against a running site with the
 * synthetic fixture:
 *
 *   ACW_INFRA_SINTETICO=1 npx next dev -p 3100
 *   node test/e2e/infra-movil.mjs http://localhost:3100
 *
 * Checks, in both editions: no sideways scroll, the synthetic warning, every
 * field shows a value or "unknown", a date change shows before and after with
 * both documents, the filters narrow the list, and the Terminal panel reads
 * the same projects. Not part of `npm test` because it needs the server.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// require() finds a globally installed Playwright too (NODE_PATH); an ESM import would not.
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const base = (process.argv[2] ?? 'http://localhost:3100').replace(/\/$/, '');
const shots = process.argv[3] ?? '';

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  for (const [path, unknown, filtro, syntheticWord] of [
    ['/ai-infrastructure/', 'Unknown', 'Company', 'Synthetic'],
    ['/es/infraestructura-ia/', 'Desconocido', 'Empresa', 'sintéticos'],
  ]) {
    await page.goto(base + path, { waitUntil: 'networkidle' });
    const width = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, view: window.innerWidth }));
    assert.ok(width.doc <= width.view, `${path}: sideways scroll (${width.doc} > ${width.view})`);
    assert.ok(await page.getByRole('note').filter({ hasText: syntheticWord }).isVisible(), `${path}: synthetic warning`);

    const cards = page.locator('article.infra-card');
    const total = await cards.count();
    assert.ok(total >= 3, `${path}: ${total} cards`);
    // Every card has its eight fields, each a value or "unknown".
    for (let i = 0; i < total; i++) assert.equal(await cards.nth(i).locator('dd').count(), 8);
    assert.ok((await page.getByText(unknown, { exact: true }).count()) > 0, `${path}: unknown fields are labelled`);

    // A date that moved: before and after, each with its document.
    const alfa = page.locator('#infra-sintetico-alfa').locator('xpath=ancestor::article');
    const hist = alfa.locator('details', { hasText: /Earlier values|Valores anteriores/ }).last();
    await hist.locator('summary').click();
    const histText = await hist.innerText();
    assert.match(histText, /2027/, histText);
    assert.ok((await hist.locator('a[href^="https://example.com/sintetico/"]').count()) >= 1, 'the earlier value links its document');
    assert.ok((await alfa.locator('a[href="https://example.com/sintetico/alfa-8k"]').count()) >= 1, 'the current value links its document');

    // Filters narrow the list and say how many are shown.
    const select = page.getByLabel(filtro);
    await select.selectOption({ label: 'Microsoft' });
    assert.equal(await cards.count(), 1);
    assert.match(await page.locator('[aria-live="polite"]').innerText(), /^1 /);
    await page.getByRole('button', { name: /Clear filters|Quitar filtros/ }).click();
    assert.equal(await cards.count(), total);

    if (shots) await page.screenshot({ path: `${shots}/infra${path.includes('/es/') ? '-es' : ''}.png`, fullPage: false });
  }

  // ACW Terminal reads the same projects.
  const t = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await t.goto(`${base}/terminal/`, { waitUntil: 'networkidle' });
  await t.waitForFunction(() => document.querySelectorAll('#tbl-infra tbody tr').length > 0, null, { timeout: 15000 });
  const rows = await t.locator('#tbl-infra tbody tr').count();
  assert.ok(rows >= 3, `terminal rows: ${rows}`);
  assert.equal(await t.locator('#infra-tag').innerText(), 'SYNTHETIC');
  assert.ok((await t.locator('#tbl-infra a[href*="#infra-sintetico-alfa"]').count()) === 1, 'each row links back to its record');
  assert.ok((await t.locator('#tbl-infra td .dim', { hasText: 'UNKNOWN' }).count()) > 0, 'unknowns are shown as unknown');
  if (shots) await t.locator('#w-infra').screenshot({ path: `${shots}/terminal-infra.png` });

  assert.deepEqual(errors, [], 'no script errors');
  console.log(`ok: tracker on a phone in both editions, ${rows} projects in Terminal`);
} finally {
  await browser.close();
}
