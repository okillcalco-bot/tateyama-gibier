// 個体バーコードラベル: イノシシ・シカは同じ番号を2枚ずつ（半身に1枚ずつ）刷る（2026-12-27 沖）
//   測ること: 獣種ごとの枚数と並び / 1シートちょうど / A4に収まる / 2枚のバーコードが同じ / 番号を変えたら必ず今の番号で刷る / 上限
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const R = []; const T = (n, ok, got) => R.push([n, !!ok, got == null ? '' : String(got).slice(0, 180)]);
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } });
  await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); } catch (e) {} });
  const page = await ctx.newPage(); const errors = [], dialogs = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await page.route('**/*', r => { const u = decodeURIComponent(r.request().url());
    if (/^(file|blob|data):/.test(u)) return r.continue();
    const J = b => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/individuals/.test(u) && /serial_number\.desc/.test(u)) return J([{ serial_number: 900 }]);
    if (/individuals/.test(u) && /label_id=like/.test(u)) return J([{ label_id: 'TGC-08-シ030' }]);
    return J([]); });
  await page.goto('file://' + path.resolve(__dirname, '../../index.html')); await page.waitForTimeout(600);
  await page.evaluate(async () => { window.open = () => ({ document: { open() {}, write(h) { window.__html = h; }, close() {} } }); await openQrLabelModal(); });
  await page.waitForTimeout(200);
  const print = () => page.evaluate(() => { window.__html = ''; qrLabelPrint(); const d = new DOMParser().parseFromString(window.__html, 'text/html');
    return { nums: [...d.querySelectorAll('.kml-num')].map(x => x.textContent), svgs: [...d.querySelectorAll('.kml-cell svg')].map(x => x.outerHTML), sheets: d.querySelectorAll('.kml-sheet').length }; });
  const species = async s => { await page.selectOption('#qrSpecies', s); await page.waitForTimeout(200); };

  const b = await print();
  T('イノシシ: 1シートに12頭、同じ番号が2枚ずつ並ぶ', b.sheets === 1 && b.nums.length === 24 && b.nums.every((x, i) => x === '#' + (901 + Math.floor(i / 2))), b.nums.join());
  T('2枚のバーコードは同じ。次の個体とは違う', b.svgs[0] === b.svgs[1] && b.svgs[1] !== b.svgs[2]);
  const html = await page.evaluate(() => window.__html);
  const p2 = await ctx.newPage(); await p2.setContent(html.replace(/<script>.*<\/script>/, ''));
  const g = await p2.evaluate(() => { const mm = 96 / 25.4, c = [...document.querySelectorAll('.kml-cell')].map(x => x.getBoundingClientRect()); return { r: Math.max(...c.map(x => x.right)) / mm, b: Math.max(...c.map(x => x.bottom)) / mm }; });
  const pdf = await p2.pdf({ preferCSSPageSize: true }); const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  T('A4 1枚に収まる（白紙が出ない）', g.r <= 210.1 && g.b <= 284.3 && pages === 1, JSON.stringify(g) + ' ' + pages + 'ページ'); await p2.close();

  await page.fill('#qrFrom', '910'); await page.fill('#qrTo', '911');
  const c = await print();
  T('番号を変えたら、プレビューし直さなくても今の番号で刷る', c.nums.join() === '#910,#910,#911,#911', c.nums.join());
  await page.fill('#qrTo', '905'); dialogs.length = 0; await page.evaluate(() => { window.__html = 'X'; qrLabelPrint(); });
  T('番号が逆なら知らせて、前の分も刷らない', dialogs.length === 1 && await page.evaluate(() => window.__html) === 'X', dialogs.join());
  await page.fill('#qrTo', '1149'); const lim = await print(); await page.fill('#qrTo', '1150'); dialogs.length = 0; await page.evaluate(() => qrLabelGenerate());
  T('上限はラベル480枚（2枚ずつなら240頭）', lim.nums.length === 480 && lim.sheets === 20 && dialogs.length === 1, lim.nums.length + ' ' + dialogs.join());

  await page.uncheck('#qrPair');
  const d = await print();
  T('チェックを外すと1枚ずつ、24頭で1シート', d.nums.length === 24 && new Set(d.nums).size === 24 && d.nums[0] === '#910', d.nums.join());
  await page.check('#qrPair');
  await species('シカ'); const s = await print();
  T('シカも2枚ずつ', s.nums.length === 24 && s.nums.slice(0, 3).join() === 'シ031,シ031,シ032', s.nums.join());
  T('スマホ幅でチェック欄がはみ出さない', await page.evaluate(() => { const r = document.getElementById('qrPairRow').getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth && r.height >= 44; }));
  if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/pair.png' });
  for (const x of ['キョン', 'ハクビシン', 'アライグマ', 'タヌキ', 'ノウサギ']) { await species(x); const k = await print();
    T(x + 'は1枚ずつ（チェック欄も出ない）', k.nums.length === 24 && new Set(k.nums).size === 24 && !(await page.isVisible('#qrPairRow')), k.nums.slice(0, 3).join()); }
  T('ページエラーなし', !errors.length, errors.join());
  let f = 0; for (const [n, ok, got] of R) { console.log(`${ok ? 'PASS' : 'FAIL'} : ${n}${got ? '  [' + got + ']' : ''}`); if (!ok) f++; }
  console.log(`${R.length - f}/${R.length} passed`); await browser.close(); process.exit(f ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
