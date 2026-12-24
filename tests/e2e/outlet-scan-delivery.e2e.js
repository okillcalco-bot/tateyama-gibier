// 道の駅の納品をバーコードのスキャンで記録する（2026-12-08）
//
//   きっかけ
//     「納品の記録がしづらいから忘れがちで、現状の在庫が分からない。バーコードとハンディスキャナで機械に頼りたい」。
//     実測（10/1以降）: 加工処理の袋には8桁のバーコードがあるのに納品では使われず、袋は在庫表で「在庫」のまま。
//     味付け肉・味付けミンチは「完成」の記録が各2回しかなく、センター在庫は数字の手直し（164回）で足されていた。
//
//   ここで測ること
//     1. 袋のバーコード（在庫表の scan_code）を読むと、部位名と重さから小売の商品に対応付けて数が1増える
//     2. 同じ袋を2回読んでも1回しか数えない（二重読み）
//     3. 商品バーコード（9000xxxx・app_settings.product_barcodes）は何回でも数えられる
//     4. 自動で決まらない袋は商品を選ばせ、その対応を app_settings.outlet_scan_map に覚える（次からは聞かない）
//     5. ハンディスキャナ（数字＋Enter）と、読み溜めの一括送信（改行区切り）で入る
//     6. センター在庫の記録が足りなくても、スキャンした実物の分は棚卸調整で足してから納品する
//        （スキャンしていない分は従来どおり止める）
//     7. 納品の記録にスキャンした番号が残り、読んだ袋は在庫表でも出荷済になる（在庫の袋だけ）
//     8. 在庫表で出荷済の袋は確認してから数える。在庫表は書き換えない
//     9. 完成を記録するとき、番号の無い商品に番号を付けてバーコードラベルを刷る。ラベルだけ印刷は記録を作らない
//    10. ラベル（40×60mm）を実寸で描き、バーコードと文字が用紙からはみ出さず、重ならない
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const fs = require('fs');

const JSB = process.env.JSBARCODE_JS || path.join(process.env.INV_PDF_LIBDIR || '', 'jsbarcode/dist/JsBarcode.all.min.js');
// 読み取りの確認に使う ZXing（本番はカメラ読み取りで同じものを jsdelivr から読む）
const ZXJS = process.env.ZXING_JS || path.join(path.dirname(path.dirname(path.dirname(JSB))), '@zxing/library/umd/index.min.js');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  let promptAnswer = null; const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.type() + ':' + d.message().slice(0, 80)); if (d.type() === 'prompt') d.accept(promptAnswer == null ? '' : promptAnswer); else d.accept(); });

  // 架空のデータ
  const OUTLET = { id: 'o1', name: 'テスト道の駅', delivery_notes: null };
  const P = [
    { id: 'p2mm', name: 'イノシシ スライス2mm 300g', unit: '袋', stock_qty: 10, price: 1500 },
    { id: 'p3mm', name: 'イノシシ 小間切れ3mm 250g', unit: '袋', stock_qty: 5, price: 1000 },
    { id: 'pmin', name: 'イノシシ ミンチ 250g', unit: '袋', stock_qty: 3, price: 1000 },
    { id: 'ptsu', name: '味付けミンチ つくね串 200g', unit: '袋', stock_qty: 0, price: 1000 },
    { id: 'pmiso', name: '味付け肉 みそ 250g', unit: '袋', stock_qty: 0, price: 1000 },
  ];
  const INV = {
    '10000001': { id: 'i1', scan_code: '10000001', status: '在庫', part_name: 'スライス肉（2mm）', process_type: 'スライス肉（2mm）', weight_kg: 0.3, tier: 3 },
    '10000002': { id: 'i2', scan_code: '10000002', status: '在庫', part_name: 'スライス肉（2mm）', process_type: 'スライス肉（2mm）', weight_kg: 0.25, tier: 3 },
    '10000003': { id: 'i3', scan_code: '10000003', status: '在庫', part_name: 'ミンチ肉（粗挽き）', process_type: 'ミンチ肉（粗挽き）', weight_kg: 0.25, tier: 3 },
    '10000004': { id: 'i4', scan_code: '10000004', status: '在庫', part_name: 'スライス肉（3mm）', process_type: 'スライス肉（3mm）', weight_kg: 0.25, tier: 3 },
    '10000005': { id: 'i5', scan_code: '10000005', status: '在庫', part_name: 'スライス肉（2mm）', process_type: 'スライス肉（2mm）', weight_kg: 0.25, tier: 3 },
    '10000006': { id: 'i6', scan_code: '10000006', status: '出荷済', part_name: 'スライス肉（2mm）', process_type: 'スライス肉（2mm）', weight_kg: 0.3, tier: 3 },
  };
  const settings = { product_barcodes: { map: { ptsu: '90000001' } } };
  const movements = [], invPatches = [], prodPatches = [], settingWrites = [];

  await page.route('https://cdn.jsdelivr.net/**', rt => {
    if (/jsbarcode/.test(rt.request().url()) && fs.existsSync(JSB)) return rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(JSB, 'utf8') });
    return rt.fulfill({ status: 404, body: '' });
  });
  await page.route('**/rest/v1/**', rt => {
    const req = rt.request(); const url = decodeURIComponent(req.url()); const m = req.method();
    const J = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    const body = () => { try { return JSON.parse(req.postData() || 'null'); } catch (e) { return null; } };
    if (m === 'GET' && /\/retail_outlets\b/.test(url)) return J([OUTLET]);
    if (m === 'GET' && /\/products\b/.test(url)) return J(P.map(x => ({ ...x })));
    if (m === 'GET' && /\/staff\b/.test(url)) return J([{ name: 'テスト職員' }]);
    if (m === 'GET' && /\/product_movements\b/.test(url)) return J([]);
    if (m === 'GET' && /\/app_settings\b/.test(url)) { const k = (url.match(/key=eq\.([\w_]+)/) || [])[1]; return J(settings[k] ? [{ value: settings[k] }] : []); }
    if ((m === 'PATCH' || m === 'POST') && /\/app_settings\b/.test(url)) {
      const b = body(); const k = (url.match(/key=eq\.([\w_]+)/) || [])[1] || (b && b.key);
      settingWrites.push({ m, k, value: b.value });
      if (m === 'PATCH' && !settings[k]) return J([]);
      settings[k] = b.value; return J([{ key: k, value: b.value }]);
    }
    if (m === 'GET' && /\/inventory\b/.test(url)) { const c = (url.match(/scan_code=eq\.(\d+)/) || [])[1]; return J(INV[c] ? [{ ...INV[c] }] : []); }
    if (m === 'PATCH' && /\/inventory\b/.test(url)) { invPatches.push({ url, body: body() }); return J([]); }
    if (m === 'POST' && /\/product_movements\b/.test(url)) { const b = body(); const rows = Array.isArray(b) ? b : [b]; movements.push(...rows); return J(rows); }
    if (m === 'PATCH' && /\/products\b/.test(url)) { prodPatches.push({ url, body: body() }); return J([body()]); }
    if (/rpc\//.test(url)) return J({});
    return J([]);
  });

  await page.goto('file://' + path.resolve(__dirname, '../../outlet.html'));
  await page.waitForTimeout(500);
  const results = []; const ck = (n, c, g) => results.push([n, c, g]);
  const qty = pid => page.evaluate(p => document.querySelector(`.f-qty[data-pid="${p}"]`).value, pid);
  const scan = async code => { await page.evaluate(c => scanQueuePush([c]), code); await page.evaluate(() => scanQueue); await page.waitForTimeout(60); };

  await page.evaluate(() => pick('テスト道の駅'));
  await page.waitForTimeout(200);
  await page.evaluate(() => openForm('納品'));
  await page.waitForTimeout(400);
  ck('納品フォームにスキャン欄が出る', await page.isVisible('#scan-panel') && await page.isVisible('#scan-in'), '');

  // 1) 袋のバーコード → 商品へ自動対応
  await scan('10000001');
  ck('1) 2mm 0.3kgの袋 → スライス2mm 300g が1', await qty('p2mm') === '1', await qty('p2mm'));
  // 2) 二重読み
  await scan('10000001');
  ck('2) 同じ袋をもう一度読んでも数えない', await qty('p2mm') === '1', await qty('p2mm'));
  // 3) 商品バーコードは何回でも
  await scan('90000001'); await scan('90000001');
  ck('3) 商品バーコード（つくね串）2回で2', await qty('ptsu') === '2', await qty('ptsu'));
  // 4) 自動で決まらない袋（2mm 250g）→ 選ばせて覚える
  promptAnswer = '1';   // 1. スライス2mm 300g
  await scan('10000002');
  ck('4) 決まらない袋は選ばせて数える', await qty('p2mm') === '2', await qty('p2mm'));
  const mapW = settingWrites.find(w => w.k === 'outlet_scan_map');
  ck('4) 対応を outlet_scan_map に保存', !!mapW && mapW.value.map['スライス肉（2mm）|250'] === 'p2mm', JSON.stringify(mapW));
  const promptsBefore = dialogs.filter(d => d.startsWith('prompt')).length;
  promptAnswer = null;
  // 5) ハンディスキャナ（キー入力＋Enter）: 同じ組合せの袋は聞かずに数える
  await page.click('#scan-in');
  await page.keyboard.type('10000005'); await page.keyboard.press('Enter');
  await page.evaluate(() => scanQueue); await page.waitForTimeout(80);
  ck('5) スキャナ入力（Enter区切り）で数える・覚えた組合せは聞かない', await qty('p2mm') === '3' && dialogs.filter(d => d.startsWith('prompt')).length === promptsBefore, await qty('p2mm'));
  // 5) 読み溜めの一括送信（改行区切りの貼り付け）
  await page.evaluate(() => { const i = document.getElementById('scan-in'); const dt = new DataTransfer(); dt.setData('text/plain', '10000003\n10000004\n'); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await page.evaluate(() => scanQueue); await page.waitForTimeout(80);
  ck('5) 一括送信: ミンチ250g と 3mm 250g が1ずつ', await qty('pmin') === '1' && await qty('p3mm') === '1', (await qty('pmin')) + '/' + (await qty('p3mm')));
  // 8) 出荷済の袋は確認してから数える（在庫表は書き換えない）
  await scan('10000006');
  ck('8) 出荷済の袋は確認ダイアログを出して数える', dialogs.some(d => /出荷済」になっています/.test(d)) && await qty('p2mm') === '4', await qty('p2mm'));
  // 未知の番号
  await scan('12345678');
  const listTxt = await page.textContent('#scan-list');
  ck('未知の番号は画面に⚠で出る', /在庫表にない番号/.test(listTxt), listTxt.slice(0, 200));

  // 6) スキャンしていない商品で在庫不足 → 止める
  await page.selectOption('#f-staff', 'テスト職員');
  await page.fill('.f-qty[data-pid="pmiso"]', '1');
  await page.evaluate(() => saveForm()); await page.waitForTimeout(200);
  ck('6) スキャンしていない在庫不足は記録しない', movements.length === 0, String(movements.length));
  await page.fill('.f-qty[data-pid="pmiso"]', '');
  // 6,7) 保存
  await page.evaluate(() => saveForm()); await page.waitForTimeout(400);
  const adj = movements.filter(x => x.movement_type === '棚卸調整');
  ck('6) つくね串（記録0）にスキャン分+2の棚卸調整', adj.length === 1 && adj[0].product_id === 'ptsu' && adj[0].qty === 2, JSON.stringify(adj));
  const nouhin = movements.filter(x => x.movement_type === '納品');
  const n2 = nouhin.find(x => x.product_id === 'p2mm');
  ck('7) 納品が4品目記録される', nouhin.length === 4, JSON.stringify(nouhin.map(x => x.product_id + ':' + x.qty)));
  ck('7) 2mmの納品は4・スキャン番号がメモに残る', n2 && n2.qty === 4 && /10000001/.test(n2.note) && /10000006/.test(n2.note), JSON.stringify(n2));
  ck('7) 棚卸調整は納品より前に記録', movements.indexOf(adj[0]) < movements.indexOf(nouhin[0]), '');
  const ip = invPatches[0];
  ck('7) 在庫の袋だけ出荷済にする（i6は含めない）', invPatches.length === 1 && /id=in\.\(i1,i2,i5,i3,i4\)/.test(ip.url) && /status=eq\.在庫/.test(ip.url) && ip.body.status === '出荷済', JSON.stringify(invPatches));
  const tsuPatch = prodPatches.find(x => /ptsu/.test(x.url));
  ck('6) つくね串のセンター在庫は 0+2−2=0', tsuPatch && tsuPatch.body.stock_qty === 0, JSON.stringify(tsuPatch));
  ck('保存後はフォームが閉じる', !(await page.isVisible('#form-area')), '');

  // 9) 完成 → 番号の無い商品に番号を付けてラベル印刷
  await page.evaluate(() => pick('__center__')); await page.waitForTimeout(200);
  ck('センターに「ラベルだけ印刷」ボタン', await page.isVisible('#btn-label'), '');
  await page.evaluate(() => { window.__printed = []; const orig = HTMLIFrameElement.prototype; });
  await page.evaluate(() => {
    const _ap = Node.prototype.appendChild;
    Node.prototype.appendChild = function (c) { const r = _ap.call(this, c); if (c && c.id === 'sku-label-frame') { try { c.contentWindow.print = () => window.__printed.push(c.contentDocument.documentElement.outerHTML); } catch (e) {} } return r; };
  });
  await page.evaluate(() => openForm('完成')); await page.waitForTimeout(300);
  ck('完成フォームに「ラベルも印刷」（初期ON）', await page.isVisible('#f-print-row') && await page.isChecked('#f-print'), '');
  await page.selectOption('#f-staff', 'テスト職員');
  await page.fill('.f-qty[data-pid="pmiso"]', '3');
  await page.fill('.f-qty[data-pid="ptsu"]', '2');
  const before = movements.length;
  await page.evaluate(() => saveForm()); await page.waitForTimeout(600);
  const kansei = movements.slice(before).filter(x => x.movement_type === '完成');
  ck('9) 完成が2品目記録される', kansei.length === 2, JSON.stringify(kansei));
  const bc = settings.product_barcodes.map;
  ck('9) みそ250gに新しい番号 90000002、つくね串は既存のまま', bc.pmiso === '90000002' && bc.ptsu === '90000001', JSON.stringify(bc));
  const printed = await page.evaluate(() => window.__printed);
  const html = printed[0] || '';
  ck('9) ラベル5枚（みそ3・つくね2）を印刷に送る', (html.match(/class="lb"/g) || []).length === 5 && /90000002/.test(html) && /<svg/.test(html), String((html.match(/class="lb"/g) || []).length));

  // ラベルだけ印刷は記録を作らない
  await page.evaluate(() => openForm('ラベル')); await page.waitForTimeout(300);
  const b2 = movements.length;
  await page.fill('.f-qty[data-pid="p2mm"]', '2');
  await page.evaluate(() => saveForm()); await page.waitForTimeout(500);
  const printed2 = await page.evaluate(() => window.__printed);
  ck('9) ラベルだけ印刷: 記録は作らず、印刷だけ', movements.length === b2 && printed2.length === 2 && /90000003/.test(printed2[1]), movements.length + '/' + printed2.length);

  // 10) 実寸で描いて位置を測る
  const lp = await ctx.newPage();
  await lp.setViewportSize({ width: 400, height: 400 });
  await lp.setContent(html.replace(/<html[^>]*>/, '<html>'));
  await lp.waitForTimeout(200);
  const geo = await lp.evaluate(() => {
    const mm = v => v / (96 / 25.4);
    return [...document.querySelectorAll('.lb')].slice(0, 5).map(lb => {
      const r = lb.getBoundingClientRect();
      const box = sel => { const e = lb.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { t: mm(b.top - r.top), b: mm(b.bottom - r.top), l: mm(b.left - r.left), r: mm(b.right - r.left) }; };
      return { w: mm(r.width), h: mm(r.height), p: box('.p'), w2: box('.w'), svg: box('.bc svg'), code: box('.bct'), mk: box('.mk') };
    });
  });
  const okGeo = geo.every(g => Math.abs(g.w - 40) < 0.5 && Math.abs(g.h - 60) < 0.5 &&
    g.svg.l >= 0 && g.svg.r <= 40 && g.svg.b <= 60 && g.code.b <= 60 && g.mk.b <= 60 &&
    (g.w2 ? g.w2.b : g.p.b) <= g.svg.t && g.svg.b <= g.code.t + 0.3 && g.code.b <= g.mk.t + 0.3 && (g.svg.r - g.svg.l) >= 30);
  ck('10) ラベル40×60mm: バーコード幅30mm以上・用紙内・文字と重ならない', okGeo, JSON.stringify(geo[0]));

  // 10) 刷ったラベルのバーコードを、カメラ読み取りと同じ ZXing で読み戻す（2倍の解像度で撮って読む）
  if (fs.existsSync(ZXJS)) {
    const zctx = await browser.newContext({ deviceScaleFactor: 2 }); const zp = await zctx.newPage();   // 2倍≒ラベルプリンタ203dpi（newPage に渡しても効かないので context で指定）
    await zp.setContent(html.replace(/<html[^>]*>/, '<html>'));
    await zp.addScriptTag({ content: fs.readFileSync(ZXJS, 'utf8') });
    const shot = await zp.locator('.lb').nth(0).locator('.bc').screenshot();
    const decoded = await zp.evaluate(async b64 => {
      const r = new ZXing.BrowserMultiFormatReader();
      try { return (await r.decodeFromImageUrl('data:image/png;base64,' + b64)).getText(); } catch (e) { return 'ERR ' + e; }
    }, shot.toString('base64'));
    ck('10) 1枚目（つくね串）のバーコードを読み戻すと 90000001', decoded === '90000001', decoded);
  } else ck('10) ZXing が見つからないので読み戻し未実行', false, ZXJS);

  ck('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  let pass = 0; results.forEach(([n, c, g]) => { console.log((c ? '✅' : '❌') + ' ' + n + (c ? '' : '  → ' + g)); if (c) pass++; });
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})();
