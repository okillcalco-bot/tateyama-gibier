// ペットフード安全法の帳簿（製造・譲渡）を書類・帳票から書き出す（2026-12-08）
//
//   ここで測ること（架空の商品・架空の取引先）
//     1. ジャーキーの「完成」→ 製造の行（事業場ロカ・袋数・原材料）。原材料の重さが無ければ注意を出す
//     2. ジャーキーが在庫数の手直し（棚卸調整＋）で足された分は「製造（要確認）」として載せ、注意を出す
//     3. 生肉のペットフード用（精肉で登録したパック）→ 日ごとの製造の行（パック数・kg・個体番号）
//     4. 道の駅へのジャーキー納品 → 譲渡の行（相手＝道の駅）。店頭販売・出店販売（消費者）は載せない
//     5. ペットフード用の注文 → 譲渡の行（注文ごと・相手・kg・荷姿）。対象月の外は載せない
//     7. 納品ページでジャーキーを「完成」で記録すると原料の重さを聞き、メモに「原料 イノシシ肉 ○kg」。取り消せば記録しない
//     6. 表示（印刷）では取引先名などを文字として出す（HTMLとして解釈しない）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} window.alert = () => {}; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const MV = [
    { movement_type: '完成', product_name: 'テストジャーキー スライス 50g', qty: 40, created_at: '2026-11-03T03:00:00Z', note: null, destination: null },
    { movement_type: '完成', product_name: 'テストジャーキー キューブ 50g', qty: 20, created_at: '2026-11-10T03:00:00Z', note: '原料 イノシシ肉 6.5kg', destination: null },
    { movement_type: '棚卸調整', product_name: 'テストジャーキー スライス 50g', qty: 42, created_at: '2026-11-07T03:00:00Z', note: '手入力: 0 → 42', destination: null },
    { movement_type: '納品', product_name: 'テストジャーキー スライス 50g', qty: 12, created_at: '2026-11-12T03:00:00Z', destination: 'テスト道の駅' },
    { movement_type: '店頭販売', product_name: 'テストジャーキー スライス 50g', qty: 3, created_at: '2026-11-13T03:00:00Z', destination: 'テスト道の駅' },
    { movement_type: '出店販売', product_name: 'テストジャーキー スライス 50g', qty: 5, created_at: '2026-11-14T03:00:00Z', destination: 'テスト直売会' } ];
  const INV = [
    { id: 'a', ident_code: 'TGC-08-T001-PE', individual_id: 'TGC-08-T001', weight: 1.2, created_at: '2026-11-05T01:00:00Z' },
    { id: 'b', ident_code: 'TGC-08-T001-PE-2', individual_id: 'TGC-08-T001', weight: 0.8, created_at: '2026-11-05T02:00:00Z' },
    { id: 'c', ident_code: 'TGC-08-M002-PE', individual_id: 'TGC-08-M002', weight: 2.0, created_at: '2026-11-20T01:00:00Z' } ];
  const ITS = [
    { order_id: 'o1', part_name: 'ペットフード用', weight_kg: 4.0, orders: { order_date: '2026-11-18', order_code: 'DIR-TEST-1', customer_name: 'テスト<b>ペット</b>店', channel: '直販' } },
    { order_id: 'o1', part_name: 'ペットフード用', weight_kg: 1.5, orders: { order_date: '2026-11-18', order_code: 'DIR-TEST-1', customer_name: 'テスト<b>ペット</b>店', channel: '直販' } },
    { order_id: 'o2', part_name: 'ペットフード用', weight_kg: 9.9, orders: { order_date: '2026-10-30', order_code: 'DIR-TEST-OUT', customer_name: '対象外', channel: '直販' } } ];
  const urls = [];
  await page.route('**/*', rt => { const url = decodeURIComponent(rt.request().url()); if (url.startsWith('file:')) return rt.continue();
    if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    const R = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    urls.push(url);
    if (/\/product_movements\?/.test(url) && /ジャーキー/.test(url)) return R(MV);
    if (/\/inventory\?/.test(url) && /ペット/.test(url)) return R(INV);
    if (/\/order_items\?/.test(url) && /ペット/.test(url)) return R(ITS);
    return R([]); });
  await page.goto('file://' + path.resolve(__dirname, '../../index.html'));
  await page.waitForTimeout(900);
  const d = await page.evaluate(async () => { const def = DOC_DEFS.find(x => x.key === 'petfood_ledger'); const data = await def.gen('2026-11'); return { def: { title: def.title, cat: def.cat }, data, html: docHtml(def, data, true) }; });
  const R = d.data.rows;
  const find = (k, f) => R.filter(r => r[0] === k && f(r));
  T('帳票が「ペットフード安全法」にある', d.def.cat === 'ペットフード安全法' && /帳簿/.test(d.def.title), JSON.stringify(d.def));
  T('1) ジャーキー完成2件が製造の行（ロカ・袋数）', find('製造', r => /ジャーキー/.test(r[2]) && r[7] === 'ロカ').length === 2 && R.some(r => r[3] === '40袋' && r[1] === '2026-11-03'), JSON.stringify(R));
  T('1) 原材料のメモがあれば載せ、無ければ「重さ未記録」＋注意', R.some(r => r[4] === '原料 イノシシ肉 6.5kg') && R.some(r => /重さ未記録/.test(r[4])) && /原材料の重さが記録されていません/.test(d.data.note), d.data.note);
  T('2) 在庫数の手直し（+42）は「製造（要確認）」＋注意', find('製造（要確認）', r => r[3] === '+42袋').length === 1 && /手直しで足された記録が1件/.test(d.data.note), d.data.note);
  const pe = find('製造', r => /ペットフード用/.test(r[2]));
  T('3) 生肉のペットフード用は日ごと（11/5: 2パック2.00kg・個体T001、11/20: 1パック）', pe.length === 2 && pe[0][1] === '2026-11-05' && pe[0][3] === '2パック 2.00kg' && /TGC-08-T001/.test(pe[0][4]) && pe[0][7] === '館山ジビエセンター', JSON.stringify(pe));
  T('4) 道の駅への納品は譲渡（相手＝道の駅）、店頭販売・出店販売は載せない', find('譲渡', r => /ジャーキー/.test(r[2]) && r[5] === 'テスト道の駅' && r[3] === '12袋').length === 1 && !R.some(r => r[3] === '3袋' || r[3] === '5袋'), '');
  const tr = find('譲渡', r => /ペットフード用/.test(r[2]));
  T('5) ペットフード用の注文は注文ごと（2行→1行 5.50kg）・対象月外は載せない', tr.length === 1 && tr[0][3] === '2パック 5.50kg' && tr[0][1] === '2026-11-18' && tr[0][8] === '注文 DIR-TEST-1' && !R.some(r => /DIR-TEST-OUT/.test(r[8])), JSON.stringify(tr));
  T('年月日の順に並ぶ', R.every((r, i) => i === 0 || R[i - 1][1] <= r[1]), R.map(r => r[1]).join(','));
  T('6) 表示では取引先名をHTMLとして解釈しない', d.html.includes('テスト&lt;b&gt;ペット&lt;/b&gt;店') && !d.html.includes('<b>ペット</b>'), '');
  T('月の範囲で引いている（JST）', urls.some(u => /product_movements/.test(u) && /2026-11-01T00:00:00\+09:00/.test(u) && /2026-11-30T23:59:59\+09:00/.test(u)), '');
  // 7) 納品ページの完成
  const op = await ctx.newPage(); let ans = null; const posts = [];
  op.on('dialog', dg => { if (dg.type() === 'prompt') dg.accept(ans == null ? undefined : ans).catch(() => {}); else dg.accept(); });
  await op.route('**/rest/v1/**', rt => { const url = decodeURIComponent(rt.request().url()); const m = rt.request().method(); const J = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (m === 'POST' && /product_movements/.test(url)) { const b = JSON.parse(rt.request().postData() || '[]'); posts.push(...(Array.isArray(b) ? b : [b])); return J([]); }
    if (/retail_outlets/.test(url)) return J([]);
    if (/\/products\b/.test(url) && m === 'GET') return J([{ id: 'pj', name: 'テストジャーキー スライス 50g', stock_qty: 0 }]);
    if (/\/staff\b/.test(url)) return J([{ name: 'テスト職員' }]);
    return J([]); });
  await op.goto('file://' + path.resolve(__dirname, '../../outlet.html')); await op.waitForTimeout(400);
  await op.evaluate(() => pick('__center__')); await op.waitForTimeout(200);
  await op.evaluate(() => openForm('完成')); await op.waitForTimeout(300);
  await op.selectOption('#f-staff', 'テスト職員'); await op.uncheck('#f-print');
  await op.fill('.f-qty[data-pid="pj"]', '30');
  ans = null; op.removeAllListeners('dialog'); op.on('dialog', dg => dg.type() === 'prompt' ? dg.dismiss() : dg.accept());
  await op.evaluate(() => saveForm()); await op.waitForTimeout(300);
  T('7) 原料の重さを取り消すと記録しない', posts.length === 0, JSON.stringify(posts));
  op.removeAllListeners('dialog'); op.on('dialog', dg => dg.type() === 'prompt' ? dg.accept('6.5') : dg.accept());
  await op.evaluate(() => saveForm()); await op.waitForTimeout(400);
  const k = posts.find(x => x.movement_type === '完成');
  T('7) 完成のメモに「原料 イノシシ肉 6.5kg」', k && /^原料 イノシシ肉 6\.5kg/.test(k.note || ''), JSON.stringify(posts));
  T('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  let pass = 0; results.forEach(([n, ok, g]) => { console.log((ok ? '✅' : '❌') + ' ' + n + (ok ? '' : '  → ' + g)); if (ok) pass++; });
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})();
