import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { verifySchedule } from '../web/model.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const screenshots = process.env.SLOTMOSAIC_SCREENSHOT_DIR;
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const examples = Object.fromEntries(
  await Promise.all(
    ['campus', 'disruption', 'impossible'].map(async (id) => [
      id,
      JSON.parse(await readFile(join(root, 'examples', id + '.json'), 'utf8')),
    ]),
  ),
);
let server,
  browser,
  lastDownload = 0;
const pageErrors = [],
  requests = [];
async function address() {
  if (process.env.SLOTMOSAIC_TEST_URL) return process.env.SLOTMOSAIC_TEST_URL;
  server = spawn(process.execPath, ['tools/serve.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: process.env.PORT || '0' },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(15000) });
  const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(url, 'server must announce the actual loopback URL');
  return url;
}

async function newPage(url, options) {
  const context = await browser.newContext({ acceptDownloads: true, ...options });
  context.on('request', (r) => {
    if (/^https?:/u.test(r.url())) requests.push({ url: r.url(), method: r.method() });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(url);
  await score(page, '已证明最优', 3, 12);
  return { page, context };
}
async function score(page, proof, moved, preference) {
  await page.waitForFunction(
    ([p, m, c]) =>
      document.querySelector('#cancel').disabled &&
      document.querySelector('#proof').textContent === p &&
      document.querySelector('#moveCount').textContent === m &&
      document.querySelector('#cost').textContent === c,
    [proof, moved === null ? '—' : moved + ' 场', preference === null ? '—' : preference + ' 分'],
  );
  if (proof === '已证明最优')
    assert.equal(await page.locator('#bound').textContent(), moved + ' 场 / ' + preference + ' 分');
}
async function fileUpload(page, name, data) {
  const wait = page.waitForEvent('filechooser');
  await page.locator('#open').click();
  const chooser = await wait;
  if (data === undefined) return chooser.setFiles(join(root, 'examples', name));
  await chooser.setFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)),
  });
}
async function download(page, id, filename) {
  const time = 200 - (Date.now() - lastDownload);
  if (time > 0) await sleep(time);
  lastDownload = Date.now();
  const next = page.waitForEvent('download');
  await page.locator('#' + id).click();
  const asset = await next;
  assert.equal(asset.suggestedFilename(), filename);
  assert.equal(await asset.failure(), null);
  const stream = await asset.createReadStream(),
    parts = [];
  for await (const chunk of stream) parts.push(chunk);
  return Buffer.concat(parts).toString('utf8');
}
async function snap(page, filename) {
  if (!screenshots) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(1, 1);
  await page.screenshot({ path: join(screenshots, filename), animations: 'disabled' });
}
function checkCalendar(ics, source, placements) {
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  for (const line of ics.split('\r\n'))
    assert.ok(Buffer.byteLength(line) <= 75, 'calendar physical lines stay within 75 octets');
  const unfolded = ics.replaceAll('\r\n ', '');
  const events = [...unfolded.matchAll(/BEGIN:VEVENT\r\n([\s\S]*?)END:VEVENT/g)].map((m) => m[1]);
  assert.equal(events.length, placements.length);
  const uids = new Set();
  for (const p of placements) {
    const m = source.meetings.find((m) => m.id === p.meeting);
    const chunk = events.find((e) => e.includes('SUMMARY:' + m.name + '\r\n'));
    assert.ok(chunk, 'missing course ' + m.id);
    const d = new Date(Date.UTC(2027, 0, 4 + p.day)).toISOString().slice(0, 10).replaceAll('-', '');
    assert.ok(
      chunk.includes('DTSTART:' + d + 'T' + source.periods[p.start].start.replace(':', '') + '00\r\n'),
    );
    assert.ok(
      chunk.includes(
        'DTEND:' + d + 'T' + source.periods[p.start + m.duration - 1].end.replace(':', '') + '00\r\n',
      ),
    );
    assert.ok(chunk.includes('LOCATION:' + source.rooms.find((r) => r.id === p.room).name + '\r\n'));
    uids.add(chunk.match(/^UID:([^\r\n]+)/m)?.[1]);
  }
  assert.equal(uids.size, placements.length);
  assert.ok(!uids.has(undefined));
}
async function exportsAndBoard(page) {
  assert.match(await page.locator('#sizes').textContent(), /16 场.*5 间教室.*3 个教学日/u);
  assert.equal(await page.locator('#changes tr').count(), 3);
  await snap(page, 'preview.png');
  const result = JSON.parse(await download(page, 'json', 'slotmosaic-result.json'));
  assert.equal(result.status, 'optimal');
  assert.deepEqual(result.objective, { moved: 3, preference: 12 });
  assert.deepEqual(verifySchedule(examples.disruption, result.placements), result.objective);
  const csv = await download(page, 'csv', 'slotmosaic-schedule.csv');
  assert.equal(csv.trimEnd().split('\r\n').length, 17);
  for (const p of result.placements)
    assert.ok(csv.includes('"' + p.meeting + '",'), 'CSV includes ' + p.meeting);
  await page.locator('#date').fill('2027-01-04');
  checkCalendar(
    await download(page, 'ics', 'slotmosaic-schedule.ics'),
    examples.disruption,
    result.placements,
  );
  await page.locator('#changes button').filter({ hasText: '针孔标定' }).click();
  assert.equal(await page.locator('#chosen').textContent(), '针孔标定');
  assert.match(await page.locator('#now').textContent(), /周二/);
  assert.equal(await page.locator('#day').inputValue(), '1');
  assert.equal(await page.locator('[data-day="1"]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-view="list"]').click();
  assert.ok(await page.locator('#list').isVisible());
  await page.locator('#list [data-meeting="lenses"]').click();
  assert.equal(await page.locator('#chosen').textContent(), '透镜比对图谱');
  await page.locator('[data-view="grid"]').click();
  await page.locator('#help').click();
  assert.ok(await page.locator('#info').isVisible());
  await page.locator('#info button').click();
  assert.ok(!(await page.locator('#info').isVisible()));
}
async function repairs(page) {
  await page.locator('[data-source="campus"]').click();
  await score(page, '已证明最优', 0, 3);
  await page.locator('#room').selectOption('prism');
  await page.locator('#day').selectOption('0');
  await page.locator('#period').selectOption('1');
  assert.match(await page.locator('#toggleBlock').textContent(), /关闭/);
  await page.locator('#toggleBlock').click();
  await score(page, '已证明最优', 3, 12);
  const closed = JSON.parse(await download(page, 'saveInput', 'slotmosaic-scenario.json'));
  assert.deepEqual(closed.rooms.find((r) => r.id === 'prism').blocked, [{ day: 0, period: 1 }]);
  assert.match(await page.locator('#toggleBlock').textContent(), /开放/);
  await page.locator('#toggleBlock').click();
  await score(page, '已证明最优', 0, 3);
  await page.locator('#undo').click();
  await score(page, '已证明最优', 3, 12);
  await page.locator('#rebase').click();
  await score(page, '已证明最优', 0, 12);
  const rebased = JSON.parse(await download(page, 'saveInput', 'slotmosaic-scenario.json'));
  const witness = JSON.parse(await download(page, 'json', 'slotmosaic-result.json'));
  for (const p of witness.placements)
    assert.deepEqual(rebased.meetings.find((m) => m.id === p.meeting).baseline, {
      day: p.day,
      start: p.start,
      room: p.room,
    });
  await page.locator('#undo').click();
  await score(page, '已证明最优', 3, 12);
  await page.locator('#undo').click();
  await score(page, '已证明最优', 0, 3);
  assert.ok(await page.locator('#undo').isDisabled());
  // The room panel can choose a different day than the timetable's current day.
  await page.locator('#day').selectOption('1');
  await page.locator('#period').selectOption('0');
  await page.locator('#toggleBlock').click();
  await score(page, '已证明最优', 1, 6);
  assert.equal(await page.locator('#day').inputValue(), '1', 'keep the edited teaching day after solving');
  assert.match(await page.locator('#toggleBlock').textContent(), /开放/);
  await page.locator('#toggleBlock').click();
  await score(page, '已证明最优', 0, 3);
}
async function proofsAndFiles(page) {
  await page.locator('[data-source="impossible"]').click();
  await score(page, '已证明无解', null, null);
  for (const id of ['csv', 'ics', 'rebase']) assert.ok(await page.locator('#' + id).isDisabled());
  await page.locator('#explain').click();
  await page.waitForFunction(() => document.querySelector('#coreList').children.length === 3);
  assert.match(await page.locator('#coreResult').textContent(), /不可再删/);
  assert.deepEqual(
    (await page.locator('#coreList li').allTextContents()).sort(),
    examples.impossible.meetings.map((m) => m.name).sort(),
  );
  for (const removed of examples.impossible.meetings) {
    const small = {
      ...examples.impossible,
      name: '删除 ' + removed.id,
      meetings: examples.impossible.meetings.filter((m) => m.id !== removed.id),
    };
    await fileUpload(page, 'subset.json', small);
    await page.waitForFunction((n) => document.querySelector('#name').textContent === n, small.name);
    assert.equal(await page.locator('#proof').textContent(), '已证明最优');
  }
  const custom = { ...examples.campus, name: '文件导入测试 · 课程表' };
  await fileUpload(page, 'schedule.json', custom);
  await score(page, '已证明最优', 0, 3);
  await page.waitForFunction((n) => document.querySelector('#name').textContent === n, custom.name);
  await page.locator('#budget').selectOption('1');
  await score(page, '预算内未找到解', null, null);
  const unknown = JSON.parse(await download(page, 'json', 'slotmosaic-result.json'));
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.nodes, 1);
  assert.equal(unknown.placements, null);
  assert.ok(await page.locator('#csv').isDisabled());
  assert.ok(!(await page.locator('#conflict').isVisible()));
  await page.locator('#budget').selectOption('120000');
  await score(page, '已证明最优', 0, 3);
  for (const [bad, message] of [
    ['{', '文件读取失败'],
    [{}, '输入无效'],
  ]) {
    await fileUpload(page, 'bad.json', bad);
    await page.waitForFunction(
      (s) => document.querySelector('#status.error')?.textContent.includes(s),
      message,
    );
    assert.equal(await page.locator('#name').textContent(), custom.name);
  }
  await fileUpload(page, 'disruption.json');
  await score(page, '已证明最优', 3, 12);
  assert.ok(!(await page.locator('#status.error').count()));
}
async function mobile(url, width) {
  const { page, context } = await newPage(url, {
    viewport: { width, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  try {
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'document fits ' + width + ' pixels',
    );
    const wrap = page.locator('#boardWrap');
    assert.ok(await wrap.evaluate((e) => e.scrollWidth > e.clientWidth));
    await wrap.evaluate((e) => {
      e.scrollLeft = e.scrollWidth;
    });
    assert.ok(await wrap.evaluate((e) => e.scrollLeft > 0));
    await page.locator('[data-view="list"]').tap();
    await page.locator('#list button').first().tap();
    assert.ok((await page.locator('#chosen').textContent()).length > 1);
    await page.locator('[data-day="1"]').tap();
    assert.equal(await page.locator('#day').inputValue(), '1');
    if (width === 390) await snap(page, 'mobile.png');
  } finally {
    await context.close();
  }
}
try {
  const url = await address();
  if (screenshots) await mkdir(screenshots, { recursive: true });
  browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_BIN || undefined });
  const { page, context } = await newPage(url, {
    viewport: { width: 1360, height: 940 },
    deviceScaleFactor: 1,
  });
  await exportsAndBoard(page);
  console.log('PASS default repair, schedule witness, CSV and calendar timestamps');
  await page.locator('#tradeRun').click();
  await page.waitForFunction(()=>document.querySelectorAll('#tradePoints button').length===3);
  const alternatives=page.locator('#tradePoints button');
  assert.deepEqual(await alternatives.allTextContents(),['3 场 / 12 分','4 场 / 9 分','5 场 / 6 分']);
  await alternatives.last().click();
  assert.equal(await page.locator('#tradeChanges li').count(),5);
  const frontier=JSON.parse(await download(page,'tradeJSON','slotmosaic-frontier.json'));
  assert.equal(frontier.complete,true);
  assert.deepEqual(frontier.points[2].objective,{moved:5,preference:6});
  const alt=String(await download(page,'tradeCSV','slotmosaic-alternative.csv'));
  assert.equal(alt.trim().split('\r\n').length,17);
  assert.equal(await page.locator('#moveCount').innerText(),'3 场');
  console.log('PASS three certified trade-offs, five-move witness and alternative CSV');
  await repairs(page);
  console.log('PASS room closure, reopening, rebasing and undo');
  await proofsAndFiles(page);
  console.log('PASS irreducible conflict, budget exhaustion, file import and recovery');
  await context.close();
  for (const width of [390, 320]) await mobile(url, width);
  assert.deepEqual(pageErrors, []);
  const origin = new URL(url).origin;
  assert.deepEqual(
    requests.filter((r) => r.method !== 'GET' || new URL(r.url).origin !== origin),
    [],
  );
  assert.ok(requests.some((r) => new URL(r.url).pathname.endsWith('/web/solver.wasm')));
  console.log('PASS mobile 390/320, horizontal board, touch and same-origin GET traffic');
} finally {
  try {
    await browser?.close();
  } finally {
    server?.kill();
  }
}
