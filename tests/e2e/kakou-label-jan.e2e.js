// 小売パックの加工ラベル: バーコード＝商品のJAN、QR＝袋ごとの番号（2026-12-08 沖了承）
//
//   ここで測ること（架空の商品・架空のJAN）
//     1. 自前のEAN-13（makeEan13SVG）を35mm幅に縮めて描き、ZXingで読み戻すと同じ13桁
//     2. 加工ラベルにJANが付くとき: バーコードはJAN、QRは袋の番号のURLのまま。40×60mm・57.5mm以内に収まる
//     3. JANの決め方: 加工処理で選んだ商品 → 無ければ厚みとグラムで自動 → 決まらなければ null（8桁で刷る）
//     4. 出荷（注文なし出荷）でJANを読んだら、在庫を探さずに「QRを読んで」と出す
//     5. 納品ページ: QR対応スキャナが打ち込むURLから8桁を取り出して、その袋として数える
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const fs = require('fs');
const JSB = process.env.JSBARCODE_JS || path.join(process.env.INV_PDF_LIBDIR || '', 'jsbarcode/dist/JsBarcode.all.min.js');
const ZXJS = process.env.ZXING_JS || path.join(path.dirname(path.dirname(path.dirname(JSB))), '@zxing/library/umd/index.min.js');
const cd = b => String((10 - [...b].reduce((s, c, i) => s + (+c) * (i % 2 ? 3 : 1), 0) % 10) % 10);
const J = c => { const b = '457020341' + c; return b + cd(b); };
const PRODS = [{ id: 'p2', name: 'テスト スライス2mm 300g' }, { id: 'p5', name: 'テスト スライス5mm 300g' }, { id: 'pm', name: 'テスト ミンチ 250g' }, { id: 'pa', name: '味付けミンチ テスト 250g' }];
const MAP = { p2: J('801'), p5: J('802'), pm: J('803') };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const ctx = await browser.newContext({ deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} window.alert = () => {}; window.confirm = () => true; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const invGets = [];
  await page.route('**/*', rt => { const url = decodeURIComponent(rt.request().url()); if (url.startsWith('file:')) return rt.continue();
    if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    const R = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (/app_settings/.test(url) && /product_barcodes/.test(url)) return R([{ value: { map: MAP } }]);
    if (/\/products\b/.test(url)) return R(PRODS);
    if (/\/inventory\b/.test(url)) { invGets.push(url); return R([]); }
    return R([]); });
  await page.goto('file://' + path.resolve(__dirname, '../../index.html'));
  await page.waitForTimeout(900);
  const zx = fs.existsSync(ZXJS) ? fs.readFileSync(ZXJS, 'utf8') : null;

  // 1) EAN-13
  const svg = await page.evaluate(j => makeEan13SVG(j, 60), J('801'));
  const zp = await ctx.newPage();
  await zp.setContent(`<div id="b" style="width:35mm;height:9.5mm;padding:0;background:#fff">${svg.replace('<svg ', '<svg style="width:35mm;height:9.5mm;display:block" ')}</div>`);
  let dec = 'ZXingなし';
  if (zx) { await zp.addScriptTag({ content: zx }); const shot = await zp.locator('#b').screenshot();
    dec = await zp.evaluate(async b64 => { try { const r = await new ZXing.BrowserMultiFormatReader().decodeFromImageUrl('data:image/png;base64,' + b64); return r.getText(); } catch (e) { return 'ERR ' + e; } }, shot.toString('base64')); }
  T('1) 自前のEAN-13を35mmに縮めて読み戻すと同じ13桁', dec === J('801'), dec);
  T('1) 13桁以外は描かない', await page.evaluate(() => makeEan13SVG('123') === ''), '');

  // 2) 加工ラベル
  const html = await page.evaluate(j => kkLabelHtml({ ident_code: 'TGC-SL-20261208-001', weight: 0.3, scan_code: '10000926', jan: j },
    { prodName: 'スライス肉（2mm）', speciesName: 'イノシシ肉', origin: '館山産', expiryStr: '2027/12/8', rawLine: '原料 TGC-08-M167' }), J('801'));
  T('2) QRは袋の番号のURLのまま', /class="qr"/.test(html) && await page.evaluate(h => h.includes(makeQRSVG(storyUrl('10000926'), 13)), html), '');
  const lp = await ctx.newPage(); await lp.setContent(html); await lp.waitForTimeout(200);
  const geo = await lp.evaluate(() => { const mm = v => v / (96 / 25.4); const lb = document.querySelector('.lb').getBoundingClientRect();
    return { w: mm(lb.width), bottom: mm(document.querySelector('.ad').getBoundingClientRect().bottom - lb.top), bcB: mm(document.querySelector('.bc').getBoundingClientRect().bottom - lb.top), ftT: mm(document.querySelector('.ft').getBoundingClientRect().top - lb.top) }; });
  T('2) 40mm幅・最下行が57.5mm以内・バーコードとQR行が重ならない', Math.abs(geo.w - 40) < .3 && geo.bottom <= 57.5 && geo.bcB <= geo.ftT + .5, JSON.stringify(geo));
  if (zx) { await lp.addScriptTag({ content: zx }); const shot = await lp.locator('.bc').screenshot();
    const d2 = await lp.evaluate(async b64 => { try { return (await new ZXing.BrowserMultiFormatReader().decodeFromImageUrl('data:image/png;base64,' + b64)).getText(); } catch (e) { return 'ERR ' + e; } }, shot.toString('base64'));
    T('2) 加工ラベルのバーコードを読み戻すとJAN', d2 === J('801'), d2); } else T('2) ZXingが無いので未実行', false, ZXJS);

  // 3) JANの決め方
  const jr = await page.evaluate(async () => [
    await kkJanFor('スライス肉（2mm）', 0.3, { id: 'p5' }),       // 選んだ商品が優先
    await kkJanFor('スライス肉（2mm）', 0.3, null),               // 自動: 2mm 300g
    await kkJanFor('ミンチ肉（粗挽き）', 0.25, null),             // 自動: ミンチ 250g（味付けは除く）
    await kkJanFor('スライス肉（2mm）', 1.0, null)                // 1kg の袋は小売に無い → null
  ]);
  T('3) 選んだ商品→自動（厚み・グラム）→決まらなければ null', jr[0] === MAP.p5 && jr[1] === MAP.p2 && jr[2] === MAP.pm && jr[3] === null, JSON.stringify(jr));

  // 4) 出荷でJANを読む
  const toasts = [];
  await page.exposeFunction('__toast', m => toasts.push(m));
  await page.evaluate(() => { const o = window.toast; window.toast = (m, t) => { window.__toast(String(m)); try { o(m, t); } catch (e) {} }; });
  const before = invGets.length;
  await page.evaluate(async j => { let el = document.getElementById('ship-direct-code'); if (!el) { el = document.createElement('input'); el.id = 'ship-direct-code'; document.body.appendChild(el); } el.value = j; await shipDirectScan(); }, J('801'));
  await page.waitForTimeout(200);
  T('4) 出荷でJANを読むと在庫を探さず「QRを読んで」', invGets.length === before && toasts.some(t => /商品のJAN/.test(t) && /QRコード/.test(t)), JSON.stringify({ n: invGets.length - before, toasts }));

  // 5) 納品ページ: URLから8桁
  const op = await ctx.newPage();
  const inv = { id: 'i9', scan_code: '10000926', status: '在庫', part_name: 'スライス肉（2mm）', process_type: 'スライス肉（2mm）', weight_kg: 0.3 };
  await op.route('**/rest/v1/**', rt => { const url = decodeURIComponent(rt.request().url()); const R = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (/retail_outlets/.test(url)) return R([{ id: 'o1', name: 'テスト道の駅' }]);
    if (/\/products\b/.test(url)) return R([{ id: 'p2', name: 'テスト スライス2mm 300g', stock_qty: 3 }]);
    if (/\/inventory\b/.test(url)) return R(/scan_code=eq\.10000926/.test(url) ? [inv] : []);
    return R([]); });
  await op.goto('file://' + path.resolve(__dirname, '../../outlet.html')); await op.waitForTimeout(400);
  await op.evaluate(() => pick('テスト道の駅')); await op.waitForTimeout(200);
  await op.evaluate(() => openForm('納品')); await op.waitForTimeout(300);
  await op.evaluate(() => scanQueuePush(['https://tateyama-gibier.vercel.app/s.html?c=10000926'])); await op.evaluate(() => scanQueue); await op.waitForTimeout(100);
  const q = await op.evaluate(() => ({ v: document.querySelector('.f-qty[data-pid="p2"]').value, packs: scanPacks.map(x => x.code + ':' + x.invId) }));
  T('5) QRのURLから8桁を取り出し、その袋として数える', q.v === '1' && q.packs[0] === '10000926:i9', JSON.stringify(q));

  T('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  let pass = 0; results.forEach(([n, ok, g]) => { console.log((ok ? '✅' : '❌') + ' ' + n + (ok ? '' : '  → ' + g)); if (ok) pass++; });
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})();
