// 袋のラベルの個体番号が、在庫の個体と違うときの注意書きと貼り替え（2026-12-26 沖）
//   「付け直しておいて。今あるのをスキャンした時に注意書き出るように」
//   精肉で個体を選び間違え、10袋が別の個体番号で登録された。在庫の個体は正しく付け替えたが、袋のラベルは古い番号のまま。
//
//   ここで測ること（個体・在庫・取引先はすべて架空）
//     1. 判定: 違う袋だけを見つける。カナの個体・旧ラベル・加工品・骨ロットを間違って警告しない。在庫の番号の付け方（asciiLabel）と一致する
//     2. 注文なし出荷・注文への割当・在庫検索・出店で読むと、閉じるまで消えない注意書きが出る。合っている袋では出ない
//     3. 加工で読むと「使い切るならそのまま使える」と出る（貼り替えを求めない）
//     4. 正しいラベルを刷る: 番号は正しい個体の空き番号、8桁のバーコードは同じ、消費期限は処理日から1年。刷っただけでは在庫を変えない
//     5. 貼り替えました: 在庫の番号・加工記録・開いている一覧が新しい番号になり、もう一度読んでも注意書きが出ない
//     6. 番号が先に使われていた・通信が切れたときは、直ったことにしない
//     7. ボタンを押したあとの Enter（スキャナ）で同じボタンがもう一度押されない。読み取り欄に戻る
//     8. 精肉: 付け替えた袋の番号は使用済みとして採り直さない。登録済み一覧・重さの合計には入れない
//     9. 惣菜・小売ラインと道の駅の納品でも知らせる。10. スマホ幅ではみ出さない
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const SHOT = process.env.SHOT_DIR;
const P = 'TGC-08-';
const mk = (id, ident, ind, scan, o) => Object.assign({ id, ident_code: P + ident, individual_id: P + ind, individual_code: P + ind, scan_code: scan, part_name: 'ロース', barcode_num: 'RO', species: 'イノシシ',
  weight: 1.05, weight_kg: 1.05, status: '在庫', grade: '並', tier: 2, lot_code: ident.split('-')[0] + '-RO-20261219-002', processed_at: '2026-12-19T01:23:33Z', created_at: '2026-12-19T01:23:33Z', deleted_at: null }, o);
const seed = () => ({
  inventory: [
    mk('bad', 'T999-RO', 'T997', '20000001'),                                             // ラベルはT999、正しくはT997
    mk('bad2', 'T999-HI', 'T997', '20000002', { part_name: 'ヒレ', barcode_num: 'HI', weight: 0.19 }),
    mk('good', 'T999-RO-2', 'T999', '20000003'),
    mk('own1', 'T997-RO', 'T997', '20000004', { status: '加工済' }),
    mk('own2', 'T997-RO-2', 'T997', '20000005', { deleted_at: '2026-12-20T00:00:00Z' }),   // 消した番号も使わない
    mk('kana', 'SHI999-RO', 'シ999', '20000006', { species: 'シカ' }),
  ],
  processing_log: [{ id: 'l1', parent_ident_code: P + 'T997', child_ident_code: P + 'T999-RO', individual_id: P + 'T997' }],
  individuals: ['T997', 'T999', 'シ999'].map(x => ({ label_id: P + x, species: x === 'シ999' ? 'シカ' : 'イノシシ', weight_total: 58.7, capture_city: '館山市', radiation_result: '検出下限値以下', deleted_at: null })),
  sale_events: [], sale_event_items: [], price_master: [], customers: [{ id: 'c1', name: '架空食堂' }],
  orders: [{ id: 'o1', order_code: 'ORD-T', status: '確認済', customer_name: '架空食堂', order_date: '2026-12-26' }],
  order_items: [{ id: 'oi1', order_id: 'o1', part_name: 'ロース', species: 'イノシシ', inventory_id: null, weight: 1, weight_kg: 1, requested_kg: 1, unit_price: 3000 }],
});
function rest(D, req, net) {
  const u = new URL(req.url()), t = u.pathname.split('/rest/v1/')[1], m = req.method();
  if (/^rpc\/tgc_reserve_scan_codes/.test(t)) return Array.from({ length: 20 }, (_, i) => String(30000000 + i));
  if (t.startsWith('rpc/')) return null;
  const like = (x, v) => new RegExp('^' + v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i').test(String(x));
  const one = (r, k, v) => { const x = r[k] === undefined ? null : r[k];
    if (v.startsWith('eq.')) return String(x) === v.slice(3).replace(/^"|"$/g, '');
    if (v === 'is.null') return x == null; if (v === 'not.is.null') return x != null;
    if (v.startsWith('like.')) return like(x, v.slice(5)); if (v.startsWith('ilike.')) return like(x, v.slice(6));
    if (v.startsWith('in.')) return v.slice(4, -1).split(',').map(s => s.replace(/"/g, '')).includes(String(x));
    return true; };
  const conds = [...u.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset'].includes(k));
  const ok = r => conds.every(([k, v]) => k === 'or' ? v.slice(1, -1).split(',').some(c => { const [, kk, vv] = c.match(/^([a-z_]+)\.(.*)$/); return one(r, kk, vv); }) : one(r, k, v));
  const rows = D[t] || (D[t] = []);
  if (m === 'GET') return rows.filter(ok).slice(0, Number(u.searchParams.get('limit') || 1000));
  const body = JSON.parse(req.postData() || 'null');
  if (m === 'PATCH') {
    if (net.fail && net.fail.test(t)) return { __st: 503, message: 'テストの通信エラー' };
    if (t === 'inventory' && body.ident_code && rows.some(r => r.ident_code === body.ident_code && !ok(r))) return { __st: 409, code: '23505', message: 'duplicate key value violates unique constraint "inventory_ident_code_key"' };
    const hit = rows.filter(ok); hit.forEach(r => Object.assign(r, body)); D.patches.push({ t, q: decodeURIComponent(u.search), body, n: hit.length }); return hit;
  }
  const add = [].concat(body).map((b, i) => Object.assign({ id: t + (rows.length + i) }, b)); rows.push(...add); return add;
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got).replace(/\s+/g, ' ').slice(0, 200)]);
  const errors = [];
  async function open(file, vp) {
    const ctx = await browser.newContext({ viewport: vp || { width: 1200, height: 900 }, timezoneId: 'Asia/Tokyo' });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} });
    const page = await ctx.newPage(); const D = Object.assign(seed(), { patches: [] }), net = {}, dialogs = [];
    page.on('pageerror', e => errors.push(file + ': ' + e.message));
    page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
    await page.route('**/*', rt => {
      const req = rt.request(), url = req.url();
      if (url.startsWith('file:') || url.startsWith('data:') || url.startsWith('blob:')) return rt.continue();
      if (/\/rest\/v1\//.test(url)) { const r = rest(D, req, net); const st = r && r.__st; return rt.fulfill({ status: st || 200, contentType: 'application/json', headers: { 'content-range': '0-0/1' }, body: JSON.stringify(r) }); }
      if (/jsdelivr|cdn/.test(url)) return rt.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.JsBarcode=function(){};' });
      return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    });
    await page.goto('file://' + path.resolve(__dirname, '../../' + file)); await page.waitForTimeout(700);
    return { page, D, net, dialogs, ctx };
  }
  const { page, D, net, dialogs } = await open('index.html');
  await page.evaluate(() => { window.__labels = []; window.pmPrintLabelHtml = h => window.__labels.push(h); });
  const box = () => page.evaluate(() => (document.getElementById('label-mm') || {}).innerText || '');
  const close = () => page.evaluate(() => labelMmClose());

  // 1. 判定
  const j = await page.evaluate(() => {
    const f = (ident, ind) => { const m = labelMismatch({ ident_code: ident, individual_id: ind }); return m ? m.printed + '>' + m.right : null; };
    const kana = ['T001', 'M001', 'キ001', 'ア001', 'シ001', 'ハ001', 'タ001', 'ウ001', 'アコ001'].map(x => 'TGC-08-' + x);
    return { bad: f('TGC-08-T999-RO', 'TGC-08-T997'), city: f('TGC-08-T999-RO', 'TGC-08-M999'), same: f('TGC-08-T999-RO-2', 'TGC-08-T999'), kanaBad: f('TGC-08-KI078-ED', 'TGC-08-キ077'), species: f('TGC-08-SHI021-RO', 'TGC-08-キ021'),
      old: f('X-428-RO', 'X-428'), kakou: f('TGC-SL-20261221-001', null), bone: f('TGC-BN-261221-01', null), none: f(null, 'TGC-08-T999'), year: f('TGC-07-T999-RO', 'TGC-08-T999'),
      kanaWrong: kana.filter(l => f(asciiLabel(l) + '-RO', l)) };
  });
  T('1. 個体番号の違う袋を見つける（館山と南房総・年度・カナ・獣種の違いも）', j.bad && j.city && j.kanaBad && j.species && j.year, JSON.stringify(j));
  T('1. 合っている袋・旧ラベル・加工品・骨ロットは警告しない', !j.same && !j.old && !j.kakou && !j.bone && !j.none, JSON.stringify(j));
  T('1. 使っている全部の種類で、番号の付け方（asciiLabel）と読み替えが一致', j.kanaWrong.length === 0, j.kanaWrong.join());

  // 2. 注文なし出荷（出荷の画面を開いて、実際に打ち込んで Enter）
  await page.evaluate(() => { const b = document.querySelector('[data-tab="shipping"]'); if (b) b.click(); });
  await page.waitForTimeout(500);
  const scan = async (id, v) => { await page.evaluate(([id, v]) => { document.getElementById(id).value = v; }, [id, v]); };
  await scan('ship-direct-code', '20000003'); await page.evaluate(() => shipDirectScan()); await page.waitForTimeout(200);
  T('2. 合っている袋では注意書きが出ない', (await box()) === '', await box());
  await scan('ship-direct-code', '20000001'); await page.evaluate(() => shipDirectScan()); await page.waitForTimeout(200);
  const b1 = await box();
  T('2. 注文なし出荷: どの番号のラベルで、正しくはどれかが出る', /ラベルの個体番号が違います/.test(b1) && /ラベルは T999、正しくは T997/.test(b1.replace(/\s+/g, ' ')) && /ロース 1\.05kg/.test(b1) && /正しいラベルを刷る/.test(b1), b1);
  T('2. 袋は一覧に入り、行にも印が付く', await page.evaluate(() => shipDirectItems.length === 2 && document.querySelectorAll('#ship-direct-list .label-mm-mark').length === 1), '');
  await page.waitForTimeout(4500);
  T('2. 知らせ（4秒）が消えたあとも、注意書きは残る', /正しくは T997/.test((await box()).replace(/\s+/g, ' ')), '');
  if (SHOT) await page.screenshot({ path: SHOT + '/mm-ship.png' });

  // 4. 刷る（在庫はまだ変えない）。7. 読み取り欄に戻る
  await page.click('#label-mm button:has-text("正しいラベルを刷る")'); await page.waitForTimeout(400);
  const L = await page.evaluate(() => window.__labels);
  T('4. ラベルは正しい個体の空き番号（使った番号・消した番号は飛ばす）', L.length === 1 && /TGC-08-T997-RO-3/.test(L[0]) && !/T999/.test(L[0]), L.length + '枚 ' + ((L[0] || '').match(/TGC-08-T\d+-RO(-\d+)?/g) || []).join());
  T('4. 8桁のバーコードは同じ。消費期限は処理した日から1年', /20000001/.test(L[0] || '') && /2027\/12\/19/.test(L[0] || ''), ((L[0] || '').match(/20\d\d\/\d+\/\d+/) || [])[0]);
  T('4. 刷っただけでは在庫の番号を変えない', D.inventory[0].ident_code === P + 'T999-RO' && !D.patches.length, D.inventory[0].ident_code);
  T('4. 「貼り替えました」を求める', /古いラベルをはがして貼ったら/.test(await box()), await box());
  T('7. ボタンを押したあと、読み取り欄に戻る', await page.evaluate(() => document.activeElement && document.activeElement.id === 'ship-direct-code'), await page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName)));
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  T('7. そのまま Enter が来ても、もう1枚刷らない・番号も変えない', await page.evaluate(() => window.__labels.length) === 1 && !D.patches.length, '');

  // 6. 通信が切れた → 直ったことにしない
  net.fail = /^inventory$/; dialogs.length = 0;
  await page.click('#label-mm button:has-text("貼り替えました")'); await page.waitForTimeout(400);
  T('6. 保存できないときは知らせて、注意書きを残す', dialogs.some(d => /保存できませんでした/.test(d)) && /貼り替えました/.test(await box()) && D.inventory[0].ident_code === P + 'T999-RO', dialogs.join('|'));
  net.fail = null;
  // 6. ほかの端末が先に同じ番号を使った
  D.inventory.push(mk('late', 'T997-RO-3', 'T997', '20000009')); dialogs.length = 0;
  await page.click('#label-mm button:has-text("貼り替えました")'); await page.waitForTimeout(400);
  T('6. 番号が先に使われていたら、今のラベルを捨てて刷り直すよう知らせる', dialogs.some(d => /先に使われました/.test(d) && /捨てて/.test(d)) && /正しいラベルを刷る/.test(await box()), dialogs.join('|'));

  // 5. 刷り直して貼り替え
  await page.click('#label-mm button:has-text("正しいラベルを刷る")'); await page.waitForTimeout(400);
  await page.click('#label-mm button:has-text("貼り替えました")'); await page.waitForTimeout(500);
  const r0 = D.inventory[0];
  T('5. 在庫の番号とロットが新しい番号になる（個体・8桁・重さはそのまま）', r0.ident_code === P + 'T997-RO-4' && /^T997-RO-/.test(r0.lot_code) && r0.individual_id === P + 'T997' && r0.scan_code === '20000001' && r0.weight === 1.05 && r0.status === '在庫', JSON.stringify([r0.ident_code, r0.lot_code, r0.scan_code]));
  T('5. 加工記録の番号も新しくなり、個体とつながったまま', D.processing_log[0].child_ident_code === P + 'T997-RO-4' && D.processing_log[0].individual_id === P + 'T997', JSON.stringify(D.processing_log[0]));
  T('5. 出荷の一覧も新しい番号になり、印と注意書きが消える', (await box()) === '' && await page.evaluate(() => /T997-RO-4/.test(document.getElementById('ship-direct-list').innerText) && !document.querySelector('#ship-direct-list .label-mm-mark')), await box());
  await page.evaluate(() => { shipDirectItems = []; shipDirectRender(); });
  await scan('ship-direct-code', '20000001'); await page.evaluate(() => shipDirectScan()); await page.waitForTimeout(200);
  T('5. 貼り替えたあとは、読んでも注意書きが出ない', (await box()) === '' && await page.evaluate(() => shipDirectItems.length === 1), await box());

  // 2. 続けて読んだときは両方残る（識別コードの手入力でも）
  D.inventory.push(mk('bad3', 'T999-BA', 'T997', '20000010', { part_name: 'バラ', barcode_num: 'BA' }));
  await scan('ship-direct-code', 't999-hi'); await page.evaluate(() => shipDirectScan()); await page.waitForTimeout(150);
  await scan('ship-direct-code', '20000010'); await page.evaluate(() => shipDirectScan()); await page.waitForTimeout(200);
  T('2. 続けて読んでも、前の袋の注意書きが消えない（手入力でも出る）', await page.evaluate(() => document.querySelectorAll('#label-mm .label-mm-row').length) === 2, await box());
  await close();
  T('閉じるで消える', (await box()) === '', '');

  // 2. 在庫検索・在庫一覧・トレーサビリティ
  await page.evaluate(() => barcodeLookup('20000002')); await page.waitForTimeout(300);
  T('2. 在庫検索で読んでも出る。詳細にも印', /正しくは T997/.test((await box()).replace(/\s+/g, ' ')) && await page.evaluate(() => !!document.querySelector('#modal-detail .label-mm-mark')), await box());
  await close(); await page.evaluate(() => closeModal('modal-detail'));
  await page.evaluate(async () => { document.getElementById('inv-filter-search').value = 'T999'; await loadInventory(); }); await page.waitForTimeout(300);
  const lst = await page.evaluate(() => [...document.querySelectorAll('#inv-body tr')].map(r => r.innerText.replace(/\s+/g, ' ')));
  T('2. 在庫一覧で古い番号で探すと、正しい番号の印が付いて出る', lst.some(x => /T999-HI/.test(x) && /正しくはT997/.test(x)) && lst.some(x => /T999-RO-2/.test(x) && !/正しくは/.test(x)), lst.join(' / '));
  await page.evaluate(async () => { document.querySelector('[data-tab=trace]').click(); document.getElementById('trace-search').value = '20000002'; await traceSearch(); }); await page.waitForTimeout(300);
  T('2. トレーサビリティは正しい個体を開き、注意書きも出る', await page.evaluate(() => /TGC-08-T997/.test((document.querySelector('.trace-animal-id') || {}).innerText || '')) && /正しくは T997/.test((await box()).replace(/\s+/g, ' ')), '');
  await close();

  // 2. 注文への割当
  await page.evaluate(async () => { await loadShipping(); shipSelectedOrderId = 'o1'; shipOrdersCache.o1 = { order: { id: 'o1', order_code: 'ORD-T', customer_name: '架空食堂' }, items: [] }; });
  D.inventory.push(mk('bad4', 'T999-RO-9', 'T997', '20000011'));
  await scan('ship-scan-code', '20000011'); await page.evaluate(() => handleShippingScan()); await page.waitForTimeout(500);
  T('2. 注文への割当でも出る（割当は止めない）', /正しくは T997/.test((await box()).replace(/\s+/g, ' ')) && D.order_items[0].inventory_id === 'bad4', JSON.stringify(D.order_items[0]).slice(0, 80) + await box());
  T('2. 割当の結果の欄にも書く', await page.evaluate(() => /ラベルの個体番号は「T999」ですが、正しくは「T997」/.test(document.getElementById('ship-scan-result').innerText)), await page.evaluate(() => document.getElementById('ship-scan-result').innerText));
  await close();

  // 3. 加工
  await page.evaluate(async () => { kkMaterials = []; document.getElementById('kk-scan').value = '20000002'; await kkScanAdd(); }); await page.waitForTimeout(300);
  const bk = await box();
  T('3. 加工では、使い切るならそのまま使えると伝える（刷るボタンは出さない）', /そのまま使えます/.test(bk) && !/刷る/.test(bk) && await page.evaluate(() => kkMaterials.length === 1 && !!document.querySelector('#kk-materials .label-mm-mark')), bk);
  await close();

  // 2. 出店
  await page.evaluate(async () => { evCur = { id: 'e1', status: '準備中' }; evItems = []; const i = document.getElementById('ev-scan'); i.value = '20000002'; await evScanAdd(); }); await page.waitForTimeout(300);
  T('2. 出店の持ち出しで読んでも出る', /正しくは T997/.test((await box()).replace(/\s+/g, ' ')) && D.sale_event_items.length === 1, await box() + D.sale_event_items.length);
  await page.click('#label-mm button:has-text("正しいラベルを刷る")'); await page.waitForTimeout(300);
  await page.click('#label-mm button:has-text("貼り替えました")'); await page.waitForTimeout(400);
  T('5. 出店の持ち出し表の番号も新しくなる', D.sale_event_items[0].ident_code === P + 'T997-HI', D.sale_event_items[0].ident_code);

  // 8. 精肉
  const pm = await page.evaluate(async () => { pmCurrentOperator = '架空作業者'; await pmLoadUsedIdents('TGC-08-T999'); const parts = pmCompletedParts.map(p => p.ident_code); pmIndividual = { label_id: 'TGC-08-T999', species: 'イノシシ', weight_total: 73.9 };
    return { parts, nextBA: pmNextIdent('BA'), nextRO: pmNextIdent('RO') }; });
  T('8. 付け替えた袋は登録済み一覧（重さの合計）に入らない', pm.parts.join() === P + 'T999-RO-2', pm.parts.join());
  T('8. まだ袋に付いている番号（T999-BA・T999-RO-9）は使わない', pm.nextBA === P + 'T999-BA-2' && pm.nextRO === P + 'T999-RO', JSON.stringify(pm));
  await page.evaluate(async () => { await pmSelectIndividual('TGC-08-T997'); }); await page.waitForTimeout(300);
  await page.evaluate(() => { window.__labels.length = 0; });
  const idx = await page.evaluate(() => pmCompletedParts.findIndex(p => p.ident_code === 'TGC-08-T999-BA'));
  await page.evaluate(i => pmReprintCompleted(i), idx); await page.waitForTimeout(400);
  T('8. 精肉の🖨でも、古い番号ではなく正しい番号で刷る', idx >= 0 && await page.evaluate(() => window.__labels.length === 1 && /TGC-08-T997-BA/.test(window.__labels[0]) && !/T999/.test(window.__labels[0])), idx);
  await close();
  if (SHOT) { await page.evaluate(() => {}); }

  // 10. スマホ幅
  const s = await open('index.html', { width: 375, height: 740 });
  await s.page.evaluate(async () => { document.querySelector('[data-tab="shipping"]').click(); document.getElementById('ship-direct-code').value = '20000001'; await shipDirectScan(); document.getElementById('ship-direct-code').value = '20000002'; await shipDirectScan(); });
  await s.page.waitForTimeout(400);
  const g = await s.page.evaluate(() => { const b = document.getElementById('label-mm').getBoundingClientRect(); const btn = [...document.querySelectorAll('#label-mm button')].map(x => x.getBoundingClientRect()); return { l: b.left, r: b.right, w: innerWidth, h: Math.min(...btn.map(x => x.height)), over: btn.some(x => x.right > b.right || x.left < b.left) }; });
  T('10. スマホ幅ではみ出さない・ボタンは44px以上', g.l >= 0 && g.r <= g.w && !g.over && g.h >= 44, JSON.stringify(g));
  if (SHOT) await s.page.screenshot({ path: SHOT + '/mm-sp.png' });

  // 9. 惣菜・小売ライン／道の駅の納品（読み込みと文面。画面全体の動きは deli-line・outlet-scan-delivery で測る）
  const d = await open('deli-line.html');
  await d.page.evaluate(() => handleCode('20000001')); await d.page.waitForTimeout(500);
  const ds = await d.page.evaluate(() => document.getElementById('say').innerText + ' // ' + document.getElementById('mats').innerText);
  T('9. 惣菜・小売ライン: 原料に入り、ラベルが違うことを知らせる', /「T999」ですが、正しくは「T997」/.test(ds.split(' // ')[0]) && /「T999」ですが/.test(ds.split(' // ')[1]) && /記録は正しい番号/.test(ds), ds);
  const o = await open('outlet.html');
  const ot = await o.page.evaluate(async () => { const got = []; const org = window.scanNg; window.scanNg = t => { got.push(t); try { org(t); } catch (e) {} }; await scanHandle('20000001'); return { got, n: scanPacks.length }; });
  T('9. 道の駅の納品: ラベルが違う袋は数えず、貼り替えを案内する', ot.n === 0 && ot.got.length === 1 && /正しくは「T997」/.test(ot.got[0]) && /貼り替えて/.test(ot.got[0]), JSON.stringify(ot));

  T('ページエラーなし', errors.length === 0, errors.join(' | '));
  let fail = 0;
  for (const [n, ok, got] of results) { console.log(`${ok ? 'PASS' : 'FAIL'} : ${n}${got ? '  [' + got + ']' : ''}`); if (!ok) fail++; }
  console.log(`${results.length - fail}/${results.length} passed`);
  await browser.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
