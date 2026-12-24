// 精肉入力: はかりから値が続けて届いても、1袋が2件・3件に分かれて登録されないこと
//
//   実際に起きたこと（2026-11-30 T480 ミンチ用・2026-10-23 T387 ミンチ用）
//     現物は1袋なのに、在庫に MU-2・MU-4 の2件（同じ2.690kg・1秒以内・ロット番号も同じ）ができ、
//     その間の MU-3 はラベルだけ出て在庫に無かった。
//     はかりの入力（Enter で届く）が保存の終わりを待たずに次々と登録を始めていたため。
//
//   ここで測ること（データはすべて架空）
//     1. 保存中に同じ値が3回届いても、在庫への登録は1件だけ
//     2. 2回目以降は黙って捨てず、「保存中」と画面で知らせる
//     3. 保存が終われば、次の袋は普通に登録できる（ロックが残らない）
//     4. 保存に失敗しても、ロックが残らず次を登録できる
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
(async () => {
  const root = path.resolve(__dirname, '../..');
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
    r.setHeader('content-type', 'text/html; charset=utf-8');
    try { r.end(fs.readFileSync(path.join(root, p))); } catch (e) { r.statusCode = 404; r.end('nf'); }
  }).listen(9113);
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const out = []; const ck = (n, c, e) => out.push((c ? 'PASS ' : 'FAIL ') + n + (e ? ' — ' + e : ''));
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  let posts = 0, failNext = false;
  await p.route('**/rest/v1/**', async rt => {
    const req = rt.request();
    if (/\/inventory/.test(req.url()) && req.method() === 'POST') {
      posts++;
      await new Promise(r => setTimeout(r, 400));   // 現場の回線で保存に時間がかかる状態
      if (failNext) { failNext = false; return rt.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'timeout' }) }); }
      return rt.fulfill({ contentType: 'application/json', body: JSON.stringify([{ id: 'inv-' + posts, scan_code: String(10009000 + posts) }]) });
    }
    rt.fulfill({ contentType: 'application/json', body: '[]' });
  });
  await p.route('**/auth/**', rt => rt.fulfill({ contentType: 'application/json', body: '{}' }));
  await p.goto('http://localhost:9113/index.html'); await p.waitForTimeout(500);

  const setup = () => p.evaluate(() => {
    window.__toasts = [];
    window.pmPrintLabel = () => {}; window.pmRenderParts = () => {}; window.pmShowLastAction = () => {};
    window.pmSaveSession = () => {}; window.pmPersistState = () => {}; window.playFeedbackSound = () => {};
    window.toast = (m) => window.__toasts.push(String(m)); window.refocusScaleInput = () => {}; window.pmUpdateHeldBar = () => {};
    window.confirm = () => false; window.alert = () => {};
    pmSelectedPart = { part_name: 'ミンチ用', barcode_num: 'MU', price_standard: 0 };
    pmIndividual = { label_id: 'X-T901', species: 'イノシシ', weight_total: 40 };
    pmCurrentOperator = 'テスト'; pmGrade = '並'; pmBoneIn = false; pmRetail = false;
    pmCompletedParts = []; pmUsedIdents = new Set(); pmScanPool = [];
  });
  await setup();

  // 1) 保存中に同じ値が3回（はかりの Enter 入力の経路）
  const r1 = await p.evaluate(async () => {
    const a = pmOnWeightReceived(2.69), b2 = pmOnWeightReceived(2.69), c = pmOnWeightReceived(2.69);
    await Promise.all([a, b2, c]);
    return { parts: pmCompletedParts.map(x => x.ident_code), toasts: window.__toasts.slice() };
  });
  ck('1. 3回届いても在庫への登録は1件', posts === 1 && r1.parts.length === 1, `POST ${posts}回・登録 ${JSON.stringify(r1.parts)}`);
  ck('2. 2回目以降は「保存中」と知らせる（黙って捨てない）', r1.toasts.filter(m => /保存中/.test(m)).length === 2, JSON.stringify(r1.toasts));

  // 1') 登録ボタン（印刷してから保存する経路）でも同じ
  const before = posts;
  const r1b = await p.evaluate(async () => {
    pmRequestRegister(1.25); pmRequestRegister(1.25);
    await new Promise(r => setTimeout(r, 900));
    return pmCompletedParts.map(x => x.ident_code);
  });
  ck('1. 登録ボタンを続けて押しても1件', posts - before === 1 && r1b.length === 2, `POST ${posts - before}回・登録 ${JSON.stringify(r1b)}`);

  // 3) 終わったあとの次の袋は普通に登録できる
  const before3 = posts;
  const r3 = await p.evaluate(async () => { await pmOnWeightReceived(0.8); return pmCompletedParts.length; });
  ck('3. 保存が終われば次の袋を登録できる', posts - before3 === 1 && r3 === 3, `POST ${posts - before3}回・計 ${r3}件`);

  // 4) 失敗してもロックが残らない
  failNext = true;
  const r4 = await p.evaluate(async () => { await pmOnWeightReceived(0.5); const n1 = pmCompletedParts.length; await pmOnWeightReceived(0.6); return [n1, pmCompletedParts.length]; });
  ck('4. 保存に失敗したあとも次を登録できる', r4[0] === 3 && r4[1] === 4, JSON.stringify(r4));

  ck('JSエラーなし', errs.length === 0, errs.join(' / '));
  console.log(out.join('\n'));
  const pass = out.filter(x => x.startsWith('PASS')).length;
  console.log(`\n${pass}/${out.length} passed`);
  await b.close(); srv.close();
  process.exit(pass === out.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
