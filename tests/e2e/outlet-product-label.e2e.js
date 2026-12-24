// 味付け肉などの「食品表示＋JAN」を精肉ラベルと同じ40×60mmの1枚で刷る（2026-12-08）
//
//   ここで測ること（架空の商品・架空の事業者・架空のJAN）
//     1. 賞味期限: 6か月（月末は丸める 8/31→2/28）、180日の計算
//     2. 表示が登録された商品は、名称・原材料名・内容量・保存方法・賞味期限・製造者・製造所・識別マーク・JANを1枚に刷る
//     3. 実寸40×60mmで描き、用紙からはみ出さず、文字・マーク・バーコードが重ならない。本文は5.5pt以上
//     4. 刷ったJANを読み戻すと同じ13桁（EAN-13）
//     5. 表示が登録されていない商品は、これまでどおり商品名＋バーコードのラベル
//     7. 商品ごとに足す行（ジャーキーの「原産国」「成分」など）が刷られる
//     6. 文字が多すぎて入りきらない商品は刷らずに、商品名つきで理由を出す
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const fs = require('fs');
const JSB = process.env.JSBARCODE_JS || path.join(process.env.INV_PDF_LIBDIR || '', 'jsbarcode/dist/JsBarcode.all.min.js');
const ZXJS = process.env.ZXING_JS || path.join(path.dirname(path.dirname(path.dirname(JSB))), '@zxing/library/umd/index.min.js');
const cd = b => String((10 - [...b].reduce((s, c, i) => s + (+c) * (i % 2 ? 3 : 1), 0) % 10) % 10);
const J = c => { const b = '457020341' + c; return b + cd(b); };
const RAW = '猪肉（テスト県産）、玉ねぎ、まいたけ、しょうゆ、酒、みりん、はちみつ、りんごペースト、豆板醤、コチュジャン、しょうが、一味、オイスターソース、にんにく、こしょう、白いりごま、ごま油、みそ（一部に小麦・ごま・大豆・豚肉・りんごを含む）';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const alerts = []; page.on('dialog', d => { alerts.push(d.message()); d.accept(); });
  const P = [ { id: 'pa', name: 'テスト味付け肉 甘辛 250g', stock_qty: 5, price: 1000 },
              { id: 'pb', name: 'テストスライス 300g', stock_qty: 5, price: 1500 },
              { id: 'pd', name: 'テスト長い表示 200g', stock_qty: 5, price: 1000 } ];
  const settings = {
    product_barcodes: { map: { pa: J('901'), pb: J('902'), pd: J('903') } },
    product_labels: { maker: { name: 'テスト合同会社', addr: 'テスト県テスト市本町1-1', tel: '000-0000-0000' },
      factory: { name: 'テスト工房', addr: 'テスト県テスト市二丁目2-2' },
      items: { pa: { title: 'テスト味付け肉（甘辛味）', kind: 'テスト味付け肉', raw: RAW, months: 6, extra: [['原産国', 'テスト国']] },
               pd: { title: 'テスト長い表示', kind: 'テスト', raw: RAW.repeat(3), months: 6 } } } };
  await page.route('https://cdn.jsdelivr.net/**', rt => /jsbarcode/.test(rt.request().url()) && fs.existsSync(JSB)
    ? rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(JSB, 'utf8') }) : rt.fulfill({ status: 404, body: '' }));
  await page.route('**/rest/v1/**', rt => {
    const url = decodeURIComponent(rt.request().url()); const m = rt.request().method();
    const R = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (m === 'GET' && /\/retail_outlets\b/.test(url)) return R([{ id: 'o1', name: 'テスト道の駅' }]);
    if (m === 'GET' && /\/products\b/.test(url)) return R(P.map(x => ({ ...x, unit: '袋' })));
    if (m === 'GET' && /\/staff\b/.test(url)) return R([{ name: 'テスト職員' }]);
    if (m === 'GET' && /\/app_settings\b/.test(url)) { const k = (url.match(/key=eq\.([\w_]+)/) || [])[1]; return R(settings[k] ? [{ value: settings[k] }] : []); }
    return R([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../outlet.html'));
  await page.waitForTimeout(500);
  const results = []; const ck = (n, c, g) => results.push([n, c, g]);
  // 1) 賞味期限
  const ex = await page.evaluate(() => [labelExpiry({ months: 6 }, '2026-12-08T12:00:00+09:00'), labelExpiry({ days: 180 }, '2026-12-08T12:00:00+09:00'), labelExpiry({ months: 6 }, '2026-08-31T12:00:00+09:00')]);
  ck('1) 6か月=2027.06.08・180日=2027.06.06・8/31+6か月=2027.02.28', ex.join(',') === '2027.06.08,2027.06.06,2027.02.28', ex.join(','));
  // 印刷を横取り
  await page.evaluate(() => { window.__printed = []; const _ap = Node.prototype.appendChild;
    Node.prototype.appendChild = function (c) { const r = _ap.call(this, c); if (c && c.id === 'sku-label-frame') { try { c.contentWindow.print = () => window.__printed.push(c.contentDocument.documentElement.outerHTML); } catch (e) {} } return r; }; });
  await page.evaluate(() => pick('__center__')); await page.waitForTimeout(200);
  await page.evaluate(() => openForm('ラベル')); await page.waitForTimeout(300);
  await page.fill('.f-qty[data-pid="pa"]', '1'); await page.fill('.f-qty[data-pid="pb"]', '1');
  await page.evaluate(() => saveForm()); await page.waitForTimeout(600);
  const html = (await page.evaluate(() => window.__printed))[0] || '';
  const fulls = (html.match(/class="lb full"/g) || []).length, simples = (html.match(/class="lb"/g) || []).length;
  ck('2) 表示つき1枚＋バーコードだけ1枚', fulls === 1 && simples === 1, `${fulls}/${simples}`);
  ck('2) 名称・原材料・追加の行（原産国）・製造者・製造所・期限・JAN・識別マークが入る', ['テスト味付け肉（甘辛味）', '名称', '原材料名', 'りんごを含む', '製造者', 'テスト合同会社 テスト県テスト市本町1-1 TEL000-0000-0000', '製造所', 'テスト工房', '賞味期限', J('901'), 'プラ', '<b>原産国</b> テスト国'].every(t => html.includes(t)), '');
  ck('5) 表示の無い商品はバーコードだけのラベル', html.includes('テストスライス') && html.includes(J('902')), '');
  // 3) 実寸で測る・4) 読み戻し
  const zctx = await browser.newContext({ deviceScaleFactor: 2 }); const zp = await zctx.newPage();
  await zp.setContent(html.replace(/<html[^>]*>/, '<html>')); await zp.waitForTimeout(200);
  const g = await zp.evaluate(() => { const mm = v => v / (96 / 25.4); const l = document.querySelector('.lb.full'); const r = l.getBoundingClientRect();
    const b = s => { const e = l.querySelector(s).getBoundingClientRect(); return { t: mm(e.top - r.top), b: mm(e.bottom - r.top), l: mm(e.left - r.left), r: mm(e.right - r.left) }; };
    const minPt = Math.min(...[...l.querySelectorAll('.r, .note span:first-child')].map(e => parseFloat(getComputedStyle(e).fontSize) * 0.75));
    return { w: mm(r.width), h: mm(r.height), over: l.scrollHeight > l.clientHeight + 1, tb: b('.tb'), note: b('.note'), pm: b('.pm svg'), svg: b('.bc svg'), code: b('.bct'), minPt }; });
  ck('3) 40×60mm・はみ出しなし', Math.abs(g.w - 40) < .5 && Math.abs(g.h - 60) < .5 && !g.over, JSON.stringify(g));
  ck('3) 表示→注意書き→バーコード→番号の順、識別マークはバーコードの右。重ならない・用紙内', g.tb.b <= g.note.t + .2 && g.note.b <= g.svg.t + .2 && g.svg.b <= g.code.t + .3 && g.code.b <= 60 && g.svg.l >= 0 && g.svg.r <= g.pm.l + .2 && g.pm.r <= 40 && g.pm.b <= 60, JSON.stringify(g));
  ck('3) 本文は5.5pt以上', g.minPt >= 5.49, String(g.minPt));
  if (fs.existsSync(ZXJS)) {
    await zp.addScriptTag({ content: fs.readFileSync(ZXJS, 'utf8') });
    const shot = await zp.locator('.lb.full .bc').screenshot();
    const dec = await zp.evaluate(async b64 => { try { return (await new ZXing.BrowserMultiFormatReader().decodeFromImageUrl('data:image/png;base64,' + b64)).getText(); } catch (e) { return 'ERR ' + e; } }, shot.toString('base64'));
    ck('4) 表示ラベルのJANを読み戻すと同じ13桁', dec === J('901'), dec);
  } else ck('4) ZXingが無いので未実行', false, ZXJS);
  // 6) 入りきらない
  await page.evaluate(() => openForm('ラベル')); await page.waitForTimeout(300);
  await page.fill('.f-qty[data-pid="pd"]', '1');
  const before = (await page.evaluate(() => window.__printed)).length;
  await page.evaluate(() => saveForm()); await page.waitForTimeout(600);
  const after = (await page.evaluate(() => window.__printed)).length;
  ck('6) 入りきらない商品は刷らず、商品名つきで理由を出す', after === before && alerts.some(a => /入りきりません/.test(a) && /テスト長い表示/.test(a)), JSON.stringify(alerts));
  ck('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  let pass = 0; results.forEach(([n, c, gg]) => { console.log((c ? '✅' : '❌') + ' ' + n + (c ? '' : '  → ' + gg)); if (c) pass++; });
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})();
