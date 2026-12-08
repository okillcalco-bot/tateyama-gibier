// 商品バーコードをJAN（GS1事業者コードの13桁）に切り替える（2026-12-08）
//
//   ここで測ること（架空の商品・架空のJANで検証。チェックデジットは正しく計算した値）
//     1. JANを読むと、その商品の数が1増える（納品のスキャン）
//     2. 当センターの事業者コードのJANでも、一覧に無い番号は ⚠ で画面に出す
//     3. ラベルはJAN（EAN-13）で刷られ、読み戻すと同じ13桁になる（カメラ読み取りと同じ ZXing）
//     4. ラベルを実寸（40×60mm）で描くと、バーコードが用紙内に収まり文字と重ならない
//     5. JANを使い始めたら、JANの無い商品には自前の 9000xxxx を付けず、印刷を止めて理由を出す
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const fs = require('fs');
const JSB = process.env.JSBARCODE_JS || path.join(process.env.INV_PDF_LIBDIR || '', 'jsbarcode/dist/JsBarcode.all.min.js');
const ZXJS = process.env.ZXING_JS || path.join(path.dirname(path.dirname(path.dirname(JSB))), '@zxing/library/umd/index.min.js');
const cd = b => String((10 - [...b].reduce((s, c, i) => s + (+c) * (i % 2 ? 3 : 1), 0) % 10) % 10);
const JAN_A = '457020341' + '011'; const JAN_A13 = JAN_A + cd(JAN_A);       // 架空商品A
const JAN_X = '457020341' + '999'; const JAN_X13 = JAN_X + cd(JAN_X);       // 一覧に無い番号

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const alerts = []; page.on('dialog', d => { alerts.push(d.message()); d.accept(); });
  const P = [ { id: 'pa', name: 'テスト味付け肉 甘口 120g', unit: '袋', stock_qty: 5, price: 500 },
              { id: 'pb', name: 'テスト味付け肉 辛口 120g', unit: '袋', stock_qty: 5, price: 500 } ];
  const settings = { product_barcodes: { map: { pa: JAN_A13 } } };
  const writes = [];
  await page.route('https://cdn.jsdelivr.net/**', rt => /jsbarcode/.test(rt.request().url()) && fs.existsSync(JSB)
    ? rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(JSB, 'utf8') }) : rt.fulfill({ status: 404, body: '' }));
  await page.route('**/rest/v1/**', rt => {
    const req = rt.request(); const url = decodeURIComponent(req.url()); const m = req.method();
    const J = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (m === 'GET' && /\/retail_outlets\b/.test(url)) return J([{ id: 'o1', name: 'テスト道の駅' }]);
    if (m === 'GET' && /\/products\b/.test(url)) return J(P.map(x => ({ ...x })));
    if (m === 'GET' && /\/staff\b/.test(url)) return J([{ name: 'テスト職員' }]);
    if (m === 'GET' && /\/app_settings\b/.test(url)) { const k = (url.match(/key=eq\.([\w_]+)/) || [])[1]; return J(settings[k] ? [{ value: settings[k] }] : []); }
    if (m !== 'GET' && /\/app_settings\b/.test(url)) { writes.push(url); return J([]); }
    if (m === 'GET' && /\/inventory\b/.test(url)) return J([]);
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../outlet.html'));
  await page.waitForTimeout(500);
  const results = []; const ck = (n, c, g) => results.push([n, c, g]);
  await page.evaluate(() => pick('テスト道の駅')); await page.waitForTimeout(200);
  await page.evaluate(() => openForm('納品')); await page.waitForTimeout(400);
  const scan = async c => { await page.evaluate(x => scanQueuePush([x]), c); await page.evaluate(() => scanQueue); await page.waitForTimeout(60); };
  await scan(JAN_A13); await scan(JAN_A13);
  const qa = await page.evaluate(() => document.querySelector('.f-qty[data-pid="pa"]').value);
  ck('1) JANを2回読むと商品Aが2', qa === '2', qa);
  await scan(JAN_X13);
  const lt = await page.textContent('#scan-list');
  ck('2) 一覧に無い当センターのJANは ⚠ で出る', /どの商品か登録されていません/.test(lt), lt.slice(0, 120));
  // ラベル
  await page.evaluate(() => closeForm());
  await page.evaluate(() => { window.__printed = []; const _ap = Node.prototype.appendChild;
    Node.prototype.appendChild = function (c) { const r = _ap.call(this, c); if (c && c.id === 'sku-label-frame') { try { c.contentWindow.print = () => window.__printed.push(c.contentDocument.documentElement.outerHTML); } catch (e) {} } return r; }; });
  await page.evaluate(() => pick('__center__')); await page.waitForTimeout(200);
  await page.evaluate(() => openForm('ラベル')); await page.waitForTimeout(300);
  await page.fill('.f-qty[data-pid="pa"]', '1');
  await page.evaluate(() => saveForm()); await page.waitForTimeout(500);
  const html = (await page.evaluate(() => window.__printed))[0] || '';
  ck('3) ラベル1枚・13桁の番号が印字される', (html.match(/class="lb"/g) || []).length === 1 && html.includes(JAN_A13), String(html.length));
  if (fs.existsSync(ZXJS) && html) {
    const zctx = await browser.newContext({ deviceScaleFactor: 2 }); const zp = await zctx.newPage();   // 2倍≒ラベルプリンタ203dpi（34mmで約270ドット）
    await zp.setContent(html.replace(/<html[^>]*>/, '<html>'));
    const geo = await zp.evaluate(() => { const mm = v => v / (96 / 25.4); const lb = document.querySelector('.lb').getBoundingClientRect();
      const b = s => { const r = document.querySelector(s).getBoundingClientRect(); return { t: mm(r.top - lb.top), b: mm(r.bottom - lb.top), l: mm(r.left - lb.left), r: mm(r.right - lb.left) }; };
      return { w: mm(lb.width), h: mm(lb.height), svg: b('.bc svg'), code: b('.bct'), mk: b('.mk'), name: b('.w') }; });
    ck('4) 40×60mm内・名前→バーコード→番号→社名の順に重ならない', Math.abs(geo.w - 40) < .5 && Math.abs(geo.h - 60) < .5 && geo.svg.l >= 0 && geo.svg.r <= 40 &&
       geo.name.b <= geo.svg.t && geo.svg.b <= geo.code.t + .3 && geo.code.b <= geo.mk.t + .3 && geo.mk.b <= 60, JSON.stringify(geo));
    await zp.addScriptTag({ content: fs.readFileSync(ZXJS, 'utf8') });
    const shot = await zp.locator('.bc').screenshot();
    const dec = await zp.evaluate(async b64 => { const hints = new Map(); hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.EAN_13]);
      const r = new ZXing.BrowserMultiFormatReader(hints); try { const x = await r.decodeFromImageUrl('data:image/png;base64,' + b64); return x.getText() + '|' + x.getBarcodeFormat(); } catch (e) { return 'ERR ' + e; } }, shot.toString('base64'));
    ck('3) 読み戻すと同じJAN（EAN-13）', dec === JAN_A13 + '|7', dec);   // 7 = BarcodeFormat.EAN_13
  } else ck('3,4) ZXingが無いので読み戻し未実行', false, ZXJS);
  // 5) JANの無い商品B
  await page.evaluate(() => openForm('ラベル')); await page.waitForTimeout(300);
  await page.fill('.f-qty[data-pid="pb"]', '1');
  const before = (await page.evaluate(() => window.__printed)).length;
  await page.evaluate(() => saveForm()); await page.waitForTimeout(500);
  const after = (await page.evaluate(() => window.__printed)).length;
  ck('5) JANの無い商品は印刷しない・9000番を付けない・理由を出す', after === before && writes.length === 0 && alerts.some(a => /JANコードが決まっていない商品があります/.test(a) && /辛口/.test(a)), JSON.stringify({ after, before, writes, alerts }));
  ck('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  let pass = 0; results.forEach(([n, c, g]) => { console.log((c ? '✅' : '❌') + ' ' + n + (c ? '' : '  → ' + g)); if (c) pass++; });
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})();
