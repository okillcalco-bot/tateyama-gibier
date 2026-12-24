// 精肉入力: ハンディスキャナで読んだ数字を「重さ」として登録しない（2026-12-25）
//
//   きっかけ
//     ・この画面ははかりの数字をキーボードの入力としても受け取る。ハンディスキャナも同じキーボードなので、
//       ラベルの8桁や商品の13桁を読むと、その数字がそのまま重さとして登録される作りだった（上限もなかった）
//     ・内臓の袋で、2.19kg を 219kg と打った登録が実際に残っていた
//
//   ここで測ること（データはすべて架空）
//     1. 袋の8桁・商品の13桁・QRのURLを読んでも登録しない。理由を出し、表示も0に戻す
//     2. そのあと登録ボタンを押しても、読んだ数字では登録されない
//     3. はかりの普通の重さ（12.340 など）はこれまでどおり1件登録される。これまでの最大（53kg）も通る
//     4. テンキーで100kg以上を入れても登録しない
//     5. 骨・内臓の袋: 100kg以上は登録しない。20kgを超えたら確かめる（やめたら登録しない）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const out = []; const ck = (n, c, e) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' — ' + e));
  const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  const posts = [];
  await p.route('**/rest/v1/**', rt => {
    const req = rt.request();
    if (/\/inventory/.test(req.url()) && req.method() === 'POST') { posts.push(req.postDataJSON()); return rt.fulfill({ contentType: 'application/json', body: JSON.stringify([{ id: 'i' + posts.length, scan_code: String(10009000 + posts.length) }]) }); }
    rt.fulfill({ contentType: 'application/json', body: '[]' });
  });
  await p.route('**/auth/**', rt => rt.fulfill({ contentType: 'application/json', body: '{}' }));
  await p.goto('file://' + path.resolve(__dirname, '../../index.html')); await p.waitForTimeout(500);
  const setup = () => p.evaluate(() => {
    window.__t = []; window.__c = []; window.__ok = false;
    window.pmPrintLabel = () => {}; window.pmRenderParts = () => {}; window.pmShowLastAction = () => {}; window.boneLotPrint = () => {};
    window.pmSaveSession = () => {}; window.pmPersistState = () => {}; window.playFeedbackSound = () => {}; window.pmUpdateHeldBar = () => {};
    window.toast = m => window.__t.push(String(m)); window.confirm = m => { window.__c.push(String(m)); return window.__ok; }; window.alert = () => {};
    pmSelectedPart = { part_name: 'ミンチ用', barcode_num: 'MU', price_standard: 0 };
    pmIndividual = { label_id: 'X-T901', species: 'イノシシ', weight_total: 90 };
    pmCurrentOperator = 'テスト'; pmGrade = '並'; pmBoneIn = false; pmRetail = false; pmCompletedParts = []; pmUsedIdents = new Set(); pmScanPool = [];
    document.getElementById('pmOverlay').classList.add('active');
  });
  await setup();
  const type = async t => { await p.evaluate(() => document.getElementById('scaleInput').focus()); await p.keyboard.type(t); await p.keyboard.press('Enter'); await p.waitForTimeout(250); };
  const st = () => p.evaluate(() => ({ disp: document.getElementById('pmWeightDisplay').textContent, t: window.__t.slice(-1)[0] || '' }));

  for (const [n, code] of [['袋の8桁', '10006432'], ['商品の13桁', '4570203410016'], ['QRのURL', 'https://example.test/s.html?c=10006432']]) {
    const n0 = posts.length; await type(code); const s = await st();
    ck(`1. ${n}を読んでも登録しない`, posts.length === n0, JSON.stringify(posts.slice(n0).map(x => x.weight)));
    ck(`1. ${n}: 理由を出し、表示を0に戻す`, /バーコードを読んだようです/.test(s.t) && s.disp === '0.000', JSON.stringify(s));
  }
  // 2) 末尾が Enter でないスキャナ: 数字が表示に残ったまま登録ボタンを押した場合
  { const n0 = posts.length; await p.evaluate(() => document.getElementById('scaleInput').focus()); await p.keyboard.type('10006432');
    await p.evaluate(() => pmStartMeasure()); await p.waitForTimeout(400); const s = await st();
    ck('2. 数字が残ったまま登録を押しても登録しない', posts.length === n0 && /バーコードを読んだようです/.test(s.t) && s.disp === '0.000', JSON.stringify([posts.length - n0, s])); }
  // 3) 普通の重さ
  { const n0 = posts.length; await type('12.340'); await p.waitForTimeout(500);
    ck('3. はかりの普通の重さは1件登録される', posts.length === n0 + 1 && Math.abs(posts[n0].weight - 12.34) < 0.011, JSON.stringify(posts.slice(n0).map(x => x.weight))); }
  { const n0 = posts.length; await type('00053.00'); await p.waitForTimeout(500);
    ck('3. これまでの最大（53kg）も登録できる', posts.length === n0 + 1 && Math.abs(posts[n0].weight - 53) < 0.011, JSON.stringify(posts.slice(n0).map(x => x.weight))); }
  // 4) テンキー
  { const n0 = posts.length; await p.evaluate(() => { pmNumpadOpen = true; pmNumBuf = '219'; pmStartMeasure(); }); await p.waitForTimeout(400); const s = await st();
    ck('4. テンキーで219は登録せず、小数点を確かめるよう出す', posts.length === n0 && /小数点が抜けていないか/.test(s.t), JSON.stringify([posts.length - n0, s]));
    await p.evaluate(() => { pmNumpadOpen = false; pmNumBuf = ''; }); }
  // 5) 骨・内臓の袋
  const lot = async (w, ok) => { const n0 = posts.length; await p.evaluate(([w, ok]) => { window.__ok = ok; window.__c = [];
      window.boneLotSelected = () => [{ label_id: 'X-T901', species: 'イノシシ' }]; document.getElementById('bl-weight').value = w; return boneLotSubmit(); }, [String(w), ok]); await p.waitForTimeout(300);
    return { n: posts.length - n0, w: (posts[n0] || {}).weight, ...(await p.evaluate(() => ({ c: window.__c.slice(), t: window.__t.slice(-1)[0] }))) }; };
  const a = await lot(219, true); ck('5. 219kgは「OK」でも登録しない', a.n === 0 && /小数点/.test(a.t), JSON.stringify(a));
  const c = await lot(21.9, false); ck('5. 21.9kgは確かめて、やめたら登録しない', c.n === 0 && c.c.length === 1 && /21\.9kg/.test(c.c[0]), JSON.stringify(c));
  const d = await lot(21.9, true); ck('5. 確かめて「OK」なら登録できる', d.n === 1 && d.w === 21.9, JSON.stringify(d));
  const e = await lot(2.19, false); ck('5. 2.19kgは聞かずに登録する', e.n === 1 && e.w === 2.19 && e.c.length === 0, JSON.stringify(e));
  ck('ページのJSエラーなし', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(out.join('\n')); const f = out.filter(x => x.startsWith('FAIL')).length; console.log(`\n${out.length - f}/${out.length} passed`); process.exit(f ? 1 : 0);
})();
