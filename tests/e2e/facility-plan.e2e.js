// 他施設向けの事業計画シート（facility-plan.html・2026-12-07 沖「立ち上げコンサルや伴走支援用に事業計画作成フォーム」）
//   ここで測ること（入力はすべて架空）
//     1. 入力を外部へ送らない（ページを開いて入力・計算・CSV保存しても、file: 以外への通信が0件）
//     2. 計算: 頭数・体重・歩留まり・単価から売上・直接費・損益が式どおりになる（手計算と一致）
//     3. 指定管理料・補助金は商品の売上に入れず、別の行で足す
//     4. 人手が足りない月を警告する／未入力の前提を警告する（0として計算したと書く）
//     5. 「館山の参考値で空欄を埋める」は空欄だけ埋め、入れた値は上書きしない
//     6. 下書きはこの端末に残り、開き直しても戻る。「入力を消す」で消える
//     7. CSV に前提と試算が入る／印刷は A4 で2枚以内／スマホ幅で横にはみ出さない／ページエラーなし
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path'); const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  await ctx.addInitScript(() => { window.confirm = () => true; window.__dl = []; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); return c.apply(this, arguments); }; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const external = []; page.on('request', r => { const u = r.url(); if (!u.startsWith('file:') && !u.startsWith('blob:') && !u.startsWith('data:')) external.push(u); });
  const url = 'file://' + path.resolve(__dirname, '../../facility-plan.html');
  await page.goto(url); await page.waitForTimeout(300);
  const set = async (id, v) => { await page.fill('#' + id, String(v)); };
  const vals = { f_name: '架空ジビエ処理施設', boar_heads: 100, boar_w: 40, deer_heads: 0, deer_w: 45, peak_pct: 20, eda_pct: 50, y_eda: 50, y_meat: 25, y_pet: 10, p_eda: 1000, p_meat: 2000, p_pet: 500, sell_pct: 100,
    c_buy: 2000, c_pack: 200, c_waste: 50, c_ship: 10000, c_other: 0, h_per_head: 10, wage: 1000, staff_hours: 150, c_salary: 0, c_fixed: 500000, i_mgmt: 1000000, i_sub: 0, i_other: 0 };
  for (const [k, v] of Object.entries(vals)) await set(k, v);
  await page.waitForTimeout(200);
  const r = await page.evaluate(() => fpCalc(fpValues()));
  // 手計算: 生体 4000kg。枝肉 4000*0.5*0.5=1000kg→100万。精肉 4000*0.5*0.25=500kg→100万。ペット 200kg→10万。売上210万
  // 買取 20万、包装 (500+200)*200=14万、残渣 (4000-1000-500-200)*50=11.5万、送料1万 → 直接費 46.5万
  // 人件費 1000h*1000=100万、固定50万 → 損益 210-46.5-100-50 = 13.5万。指定管理料100万 → 113.5万
  T('2. 売上（枝肉100万・精肉100万・ペット10万＝210万）', Math.round(r.sales) === 2100000 && Math.round(r.salesEda) === 1000000 && Math.round(r.salesMeat) === 1000000, Math.round(r.sales));
  T('2. 直接費 46.5万（買取20万・包装14万・残渣11.5万・送料1万）', Math.round(r.direct) === 465000, Math.round(r.direct));
  T('2. 人件費100万・損益13.5万', Math.round(r.labor) === 1000000 && Math.round(r.op) === 135000, `${Math.round(r.labor)} / ${Math.round(r.op)}`);
  T('3. 指定管理料は売上に入れず、入れた後に足す（113.5万）', Math.round(r.after) === 1135000 && Math.round(r.sales) === 2100000, Math.round(r.after));
  T('2. 1頭あたり：枝肉 売上2万・精肉 売上2.2万（40kg）', Math.round(r.eda.sales) === 20000 && Math.round(r.meat.sales) === 22000, `${Math.round(r.eda.sales)} / ${Math.round(r.meat.sales)}`);
  const warn = await page.textContent('#warns');
  T('4. 最多月 20頭×10時間＝200時間 > 150時間 で人手不足を警告', /約200時間/.test(warn) && /人手が足りません/.test(warn), warn);
  await page.fill('#wage', ''); await page.waitForTimeout(100);
  T('4. 月給の人件費が0なら警告する（固定費は入れたので出ない）', /月給の人件費（責任者など）が入っていません/.test(warn) && !/固定費が入っていません/.test(warn), '');
  T('4. 未入力の前提を警告（時給）', /未入力の前提[\s\S]*時給/.test(await page.textContent('#warns')), '');
  // 5
  await page.click('button:has-text("館山の参考値で空欄を埋める")'); await page.waitForTimeout(100);
  const w = await page.evaluate(() => ({ wage: document.getElementById('wage').value, heads: document.getElementById('boar_heads').value }));
  T('5. 空欄（時給）だけ館山の値で埋め、入れた頭数（100）は残す', w.wage === '1100' && w.heads === '100', JSON.stringify(w));
  // 7 CSV
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("CSVで保存")')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  T('7. CSV に前提と試算が入る', /"前提","イノシシ頭数","100","800"/.test(csv) && /"試算","商品の売上","2100000"/.test(csv), csv.split('\n').slice(0, 3).join(' | '));
  T('7. CSV のファイル名に施設名', /^事業計画_架空ジビエ処理施設_\d{4}-\d\d-\d\d\.csv$/.test(await page.evaluate(() => window.__dl.slice(-1)[0])), '');
  // 6
  await page.reload(); await page.waitForTimeout(300);
  T('6. 開き直しても下書きが戻る', (await page.inputValue('#boar_heads')) === '100' && (await page.inputValue('#f_name')) === '架空ジビエ処理施設', '');
  // 7 layout
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  T('7. スマホ幅で横にはみ出さない', over <= 1, over);
  const pdfPath = path.join(require('os').tmpdir(), 'fp-test.pdf');
  await page.emulateMedia({ media: 'print' }); await page.pdf({ path: pdfPath, format: 'A4', preferCSSPageSize: true });
  const pages = (fs.readFileSync(pdfPath).toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  const printText = await page.evaluate(() => document.getElementById('printDoc').innerText);
  T('7. 印刷は A4 2枚以内で、施設名・収支・前提が載る', pages >= 1 && pages <= 2 && /架空ジビエ処理施設 事業計画/.test(printText) && /前提（入れた値と館山の参考値）/.test(printText), `${pages}枚`);
  await page.emulateMedia({ media: 'screen' });
  // 6 clear
  await page.click('button:has-text("入力を消す")'); await page.waitForTimeout(100); await page.reload(); await page.waitForTimeout(200);
  T('6. 「入力を消す」で端末の下書きも消える', (await page.inputValue('#boar_heads')) === '', '');
  T('1. 外部への通信は0件', external.length === 0, external.join(' '));
  T('ページエラーなし', errors.length === 0, errors.join(' | '));
  let fail = 0;
  for (const [n, ok, got] of results) { console.log(`${ok ? 'PASS' : 'FAIL'} : ${n}${got ? '  [' + got + ']' : ''}`); if (!ok) fail++; }
  console.log(`${results.length - fail}/${results.length} passed`);
  await browser.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
