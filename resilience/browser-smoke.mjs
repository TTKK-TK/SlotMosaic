import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url)),
  { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const captures = process.env.SLOTMOSAIC_SCREENSHOT_DIR;
let server, browser;
const traffic = [],
  errors = [];
async function site() {
  if (process.env.SLOTMOSAIC_TEST_URL)
    return new URL('resilience/', process.env.SLOTMOSAIC_TEST_URL.replace(/\/?$/u, '/')).href;
  server = spawn(process.execPath, ['tools/serve.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: process.env.PORT || '0' },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(15000) });
  return String(line).match(/http:\/\/127\.0\.0\.1:\d+/u)[0] + '/resilience/';
}
async function pageAt(url, viewport, isMobile = false) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, acceptDownloads: true });
  context.on('request', (r) => {
    if (/^https?:/u.test(r.url())) traffic.push([r.method(), r.url()]);
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.goto(url);
  await done(page);
  return { context, page };
}
const done = (p) =>
  p.waitForFunction(
    () =>
      document.querySelector('#notice').textContent.includes('已完成') &&
      document.querySelector('#cancel').disabled,
  );
const text = (p, id) => p.locator('#' + id).textContent();
async function exported(page, id) {
  await sleep(220);
  const pending = page.waitForEvent('download');
  await page.locator('#' + id).click();
  const file = await pending;
  assert.equal(file.suggestedFilename(), 'slotmosaic-resilience.' + id);
  assert.equal(await file.failure(), null);
  const stream = await file.createReadStream(),
    parts = [];
  for await (const part of stream) parts.push(part);
  return Buffer.concat(parts).toString('utf8');
}
async function snap(page, name) {
  if (captures) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(1, 1);
    await page.screenshot({ path: join(captures, name), animations: 'disabled' });
  }
}
async function loadFile(page, name, contents) {
  const choosing = page.waitForEvent('filechooser');
  await page.locator('label.upload').click();
  await (
    await choosing
  ).setFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(typeof contents === 'string' ? contents : JSON.stringify(contents)),
  });
}
try {
  const url = await site();
  if (captures) await mkdir(captures, { recursive: true });
  browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_BIN || undefined });
  const { context, page } = await pageAt(url, { width: 1360, height: 940 });
  assert.equal(await text(page, 'tested'), '59 / 59');
  assert.equal(await text(page, 'proved'), '59');
  assert.equal(await text(page, 'base'), '0 场 / 3 分');
  assert.equal(await text(page, 'objective'), '3 场 / 12 分');
  assert.equal(await page.locator('#rows tr').count(), 3);
  assert.equal(await page.locator('#matrix .cell').count(), 60);
  assert.equal(await page.locator('#matrix .cell.free').count(), 34);
  await snap(page, 'resilience-preview.png');
  const report = JSON.parse(await exported(page, 'json'));
  assert.equal(report.cells.length, 60);
  assert.equal(report.used.solves, 60);
  const csv = await exported(page, 'csv');
  assert.equal(csv.trimEnd().split('\r\n').length, 61);
  assert.ok(csv.includes('recommended_changes_json'));
  await page.locator('[data-cell="56"]').click();
  assert.equal(await text(page, 'proof'), '原来已经关闭');
  await page.locator('[data-day="1"]').click();
  assert.equal(await page.locator('#matrix .cell').count(), 20);
  await page.locator('[data-day="-1"]').click();
  await page.locator('[data-cell="3"]').focus();
  await page.keyboard.press('Enter');
  assert.equal(await text(page, 'occupants'), '无');
  await page.locator('[data-example="disruption"]').click();
  await done(page);
  assert.equal(await text(page, 'base'), '3 场 / 12 分');
  assert.equal(await page.locator('[data-cell="59"]').textContent(), '0');
  await page.locator('[data-metric="total"]').click();
  assert.equal(await page.locator('[data-cell="59"]').textContent(), '3');
  await page.locator('[data-metric="extra"]').click();
  await page.locator('[data-example="campus"]').click();
  await done(page);
  await page.locator('#settings summary').click();
  await page.locator('#nodes').fill('17');
  await page.locator('#run').click();
  await done(page);
  assert.match(await text(page, 'proof'), /可行课表/);
  assert.match(await text(page, 'difference'), /上界/);
  await page.locator('#nodes').fill('1');
  await page.locator('#run').click();
  await done(page);
  assert.match(await text(page, 'proof'), /预算内/);
  await page.locator('#totalNodes').fill('1');
  await page.locator('#run').click();
  await done(page);
  assert.match(await text(page, 'proof'), /未运行/);
  assert.equal(await text(page, 'tested'), '0 / 59');
  await page.locator('#nodes').fill('30000');
  await page.locator('#totalNodes').fill('1000000');
  await page.locator('#settings summary').click();
  await page.locator('#run').click();
  await page.locator('#cancel').click();
  assert.match(await text(page, 'notice'), /已取消/);
  assert.equal(await text(page, 'tested'), '0 / 59');
  await sleep(100);
  assert.match(await text(page, 'notice'), /已取消/);
  await page.locator('[data-example="impossible"]').click();
  await done(page);
  assert.equal(await text(page, 'proof'), '已证明无解');
  const custom = {
    version: 1,
    name: '本地文件：单课',
    days: ['周一'],
    periods: [
      { start: '09:00', end: '09:30' },
      { start: '10:00', end: '10:30' },
    ],
    rooms: [{ id: 'lab', name: '实验室', capacity: 10 }],
    meetings: [
      {
        id: 'turn',
        name: '轮流实习',
        size: 2,
        duration: 1,
        slots: [
          { day: 0, start: 0, cost: 0 },
          { day: 0, start: 1, cost: 3 },
        ],
      },
    ],
  };
  await loadFile(page, 'custom.json', custom);
  await done(page);
  assert.equal(await text(page, 'title'), custom.name);
  assert.match(await text(page, 'difference'), /没有录入参考/);
  assert.match(await text(page, 'rows'), /轮流实习/);
  await loadFile(page, 'bad.json', '{');
  await page.waitForSelector('#notice.error');
  assert.equal(await text(page, 'title'), custom.name);
  await page.locator('[data-example="campus"]').click();
  await done(page);
  assert.equal(await text(page, 'tested'), '59 / 59');
  await context.close();
  for (const width of [390, 320]) {
    const { context: c, page: p } = await pageAt(url, { width, height: 844 }, true);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await p.locator('#matrix .cell').count(), 20);
    await p.locator('[data-day="-1"]').tap();
    assert.equal(await p.locator('#matrix .cell').count(), 60);
    assert.ok(await p.locator('#matrixWrap').evaluate((e) => e.scrollWidth > e.clientWidth));
    await p.locator('[data-day="2"]').tap();
    await p.locator('[data-cell="56"]').tap();
    assert.equal(await text(p, 'proof'), '原来已经关闭');
    if (width === 390) await snap(p, 'resilience-mobile.png');
    await c.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(
    traffic.filter(
      ([method, address]) => method !== 'GET' || new URL(address).origin !== new URL(url).origin,
    ),
    [],
  );
  console.log(
    'PASS resilience atlas, proofs and bounds, original witnesses, cancellation, exports, files, keyboard and mobile',
  );
} finally {
  try {
    await browser?.close();
  } finally {
    server?.kill();
  }
}
