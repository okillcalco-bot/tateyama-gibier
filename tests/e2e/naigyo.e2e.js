// 事務の仕事（内業）タブと、放射能検査・出荷前の検査確認・枝肉の納品書・送料の空欄・資材の数え直し（2026-12-22）
//   きっかけ: 放射能検査の保存が毎回失敗していた（無い列 updated_at を書いていた）。検査結果・枝肉の納品書・送料の空欄は、
//             写真を送って手で直していた。パートさんが画面だけで終わらせられるようにする。
//   データはすべて架空。モックは本番と同じく「無い列」を断る（helpers/mem-supabase.js）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const { make } = require('./helpers/mem-supabase');
const EXE = process.env.CHROME || '/opt/pw-browsers/chromium';
const res = []; const ok = (n, c, e) => { res.push(c); console.log((c ? 'ok ' : 'NG ') + n + (c ? '' : '  → ' + JSON.stringify(e))); };
const ind = (label, serial, o = {}) => Object.assign({ id: 'i-' + label, label_id: 'TGC-08-' + label, serial_number: serial, species: 'イノシシ', capture_date: '2026-12-18', weight_total: 60, radiation_test_date: null, radiation_result_date: null, radiation_result: null, intake_status: null, deleted_at: null }, o);
const done = { radiation_test_date: '2026-12-10', radiation_result_date: '2026-12-10', radiation_result: '検出下限値以下' };
function seed() {
  return {
    staff: [{ id: 's1', name: '架空 花子', is_active: true, deleted_at: null }],
    individuals: [ind('T901', 901), ind('T902', 902), ind('M903', 903), ind('T904', 904, done), ind('T905', 905, { radiation_test_date: '2026-12-11', radiation_result_date: '2026-12-11', radiation_result: '検出あり' }), ind('T906', 906, Object.assign({ weight_total: 20 }, done)), ind('T907', 907, { capture_date: '2026-12-18' })],
    inventory: [{ id: 'v1', ident_code: 'TGC-08-T906-ED', individual_id: 'TGC-08-T906', part_name: '枝肉（全体）', weight: 8, weight_kg: 8, status: '出荷済', species: 'イノシシ', deleted_at: '2026-12-19', updated_at: '2026-12-19T01:00:00Z' },
      { id: 'v4', ident_code: 'TGC-08-T904-ED', individual_id: 'TGC-08-T904', part_name: '枝肉（全体）', weight: 12, weight_kg: 12, status: '出荷済', species: 'イノシシ', deleted_at: null, updated_at: '2026-12-19T01:00:00Z' }],
    orders: [], order_items: [], customers: [{ id: 'c1', name: '架空加工施設', address: '千葉県架空市1', price_rank: 'standard', notes: '', is_active: true }, { id: 'c2', name: '架空食堂', address: '東京都架空区2', price_rank: 'local', is_active: true }],
    customer_prices: [{ customer_id: 'c1', species: 'イノシシ', part_name: '枝肉（全体）', unit_price: 1200 }],
    price_master: [{ species: 'イノシシ', part_name: '枝肉（全体）', grade: '並', price_standard: 2000 }],
    shipments: [
      { id: 'sh1', order_id: 'o1', shipment_date: '2026-12-15', carrier: 'ヤマト', size_code: 60, is_cool: true, freight: null, package_count: 2, notes: '元のメモ', orders: { order_code: 'DIR-1', customer_name: '架空食堂', channel: '直販（注文なし）', delivery_address: '東京都架空区2', status: '発送済' } },
      { id: 'sh2', order_id: 'o2', shipment_date: '2026-12-16', carrier: 'ヤマト', size_code: 80, is_cool: true, freight: null, orders: { order_code: 'BASE-1', customer_name: '個人', channel: 'BASEネットショップ', status: '発送済' } },
      { id: 'sh3', order_id: 'o3', shipment_date: '2026-12-17', carrier: '佐川', size_code: null, is_cool: false, freight: null, package_count: 1, orders: { order_code: 'DIR-3', customer_name: '住所なし商店', channel: '直販（注文なし）', status: '発送済' } },
      { id: 'sh4', order_id: 'o4', shipment_date: '2026-12-17', carrier: null, freight: null, orders: { order_code: 'DIR-4', customer_name: '手渡し', channel: '直販（注文なし）', status: '発送済' } }],
    document_orders: [{ order_id: 'o1', documents: { doc_type: '請求書', doc_number: 'INV-T-001', status: '発行済' } }],
    marketplace_orders: [], data_flags: [], waste_weighings: [{ weighed_on: '2026-12-08', deleted_at: null }],
    supplies: [{ id: 'p1', name: '架空の袋', unit: '枚', stock_qty: null, min_qty: null, deleted_at: null }, { id: 'p2', name: '架空の箱', unit: '箱', stock_qty: 3, min_qty: 5, deleted_at: null }],
    report_docs: [], cleaning_logs: [],
  };
}
const rpc = db => ({
  staff_paycheck_snapshot: () => ({ bank_to: '2026-12-21', txns: [{ memo: null }, { memo: '通販' }, { memo: '確認待ち: 不明' }] }),
  staff_lookup_customer_id: b => (db.customers.find(c => c.name === b.p_name) || {}).id || null,
  staff_pending_customers: () => [{ code: 'C9001', name: '住所なし商店', last_order_date: '2026-12-17' }],
  tgc_compute_freight: b => /東京/.test(b.p_address) ? ({ 60: 800, 80: 1020 })[b.p_size] || null : null,
});
(async () => {
  const b = await chromium.launch({ executablePath: EXE });
  async function open(o = {}) {
    const db = seed(); const st = { fail: null };
    const m = make(db, { rpc: rpc(db), fail: (...a) => st.fail && st.fail(...a) });
    const p = await (await b.newContext({ viewport: o.vp || { width: 1100, height: 900 } })).newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    const dlg = []; st.answer = true; p.on('dialog', d => { dlg.push(d.type() + ':' + d.message()); st.answer ? d.accept() : d.dismiss(); });
    await p.clock.setFixedTime(new Date('2026-12-22T03:00:00Z'));
    await p.route('**/*', m.route);
    await p.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); } catch (e) {} });
    await p.goto('file://' + path.resolve(__dirname, '../../index.html')); await p.waitForTimeout(400);
    const tab = async t => { await p.evaluate(x => document.querySelector(`.tab-btn[data-tab="${x}"]`).click(), t); await p.waitForTimeout(500); };
    return { p, db, m, st, dlg, errs, tab };
  }
  const txt = (p, s) => p.$eval(s, e => e.innerText);

  // ── 1. 放射能検査 ──
  { const { p, db, st, dlg, errs, tab } = await open(); await tab('radiation');
    ok('検査日は今日が入る', await p.$eval('#rad-date', e => e.value) === '2026-12-22');
    await p.fill('#rad-date', '2026-12-20'); await p.fill('#rad-scan', 't901　Ｍ903、T999'); await p.press('#rad-scan', 'Enter'); await p.waitForTimeout(400);
    ok('続けて打った番号がまとめて入り、無い番号は入らない', /T901/.test(await txt(p, '#rad-pending')) && /M903/.test(await txt(p, '#rad-pending')) && !/T999/.test(await txt(p, '#rad-pending')), await txt(p, '#rad-pending'));
    await p.click('#rad-save-btn'); await p.waitForTimeout(500);
    const r = l => db.individuals.find(i => i.label_id === 'TGC-08-' + l);
    ok('保存できる（無い列を書かない）', r('T901').radiation_result === '検出下限値以下' && r('T901').radiation_test_date === '2026-12-20' && r('M903').radiation_result_date === '2026-12-20', r('T901'));
    ok('確認の画面に日付・番号・結果が出る', /12\/20/.test(dlg[0]) && /T901・M903/.test(dlg[0]) && /なし/.test(dlg[0]), dlg);
    ok('記録した番号が画面に残る', /2頭を 2026-12-20 で記録/.test(await txt(p, '#rad-save-msg')), await txt(p, '#rad-save-msg'));
    await p.fill('#rad-scan', 'T905'); await p.press('#rad-scan', 'Enter'); await p.waitForTimeout(300); dlg.length = 0; st.answer = false;
    await p.click('#rad-save-btn'); await p.waitForTimeout(300);
    ok('記録済み（検出あり）を上書きするときは知らせ、キャンセルで変わらない', /上書き/.test(dlg[0]) && /検出あり/.test(dlg[0]) && r('T905').radiation_result === '検出あり', dlg);
    st.answer = true; await p.evaluate(() => { radPending = []; radRenderPending(); });
    await p.fill('#rad-scan', 'T902'); await p.press('#rad-scan', 'Enter'); await p.waitForTimeout(300); await p.click('#rad-res-detect'); await p.click('#rad-save-btn'); await p.waitForTimeout(400);
    ok('検出ありは、出荷しない・電話する、が赤く残る', /出荷しない/.test(await txt(p, '#rad-save-msg')) && /0470-29-5385/.test(await txt(p, '#rad-save-msg')));
    ok('次の記録は「なし」に戻る', await p.evaluate(() => radResult) === '検出下限値以下');
    // 0件しか更新されないとき（エラーは返らない）
    await p.fill('#rad-scan', 'T907'); await p.press('#rad-scan', 'Enter'); await p.waitForTimeout(300); r('T907').deleted_at = 'x';
    await p.click('#rad-save-btn'); await p.waitForTimeout(400);
    ok('0件更新は成功に見せない', /記録できていません/.test(await txt(p, '#rad-save-msg')) && /T907/.test(await txt(p, '#rad-save-msg')), await txt(p, '#rad-save-msg'));
    await p.evaluate(() => { radPending = [{ label_id: 'TGC-08-T907' }]; }); await p.fill('#rad-date', '2026-12-23'); await p.evaluate(() => radSave()); await p.waitForTimeout(200);
    ok('先の日付は止める', /今日より先/.test(await txt(p, '#toasts')));
    ok('エラーなし（検査）', !errs.length, errs); await p.context().close(); }

  // ── 2. 内業タブ・件数・連絡 ──
  { const { p, db, st, errs, tab } = await open(); await tab('naigyo');
    const c = async id => txt(p, `[data-job="${id}"] .ng-count`);
    ok('放射能検査と台帳の書き写しは、パートさんの仕事に出さない（写真で送る・2026-12-22）', await p.locator('[data-job="radiation"],[data-job="ledger"]').count() === 0);
    ok('入金チェック: スタッフキーが無い端末では、責任者に入れてもらうよう出す（失敗には見せない）', /責任者がスタッフキー/.test(await c('pay')), await c('pay'));
    await p.evaluate(() => localStorage.setItem('tg_staff_key', 'K')); await tab('naigyo');
    ok('入金チェック: 確認していない件数（確認待ちは数えない）と銀行データの日付', /確認していない入金 2件（銀行データは 12\/21 まで）/.test(await c('pay')), await c('pay'));
    ok('書類作成は「お肉以外」を開く', /order-admin\.html\?doc=other#invoice/.test(await p.$eval('[data-job="docs"] .btn-primary', e => e.getAttribute('onclick'))));
    ok('入金チェックの画面がある', /paycheck\.html/.test(await p.$eval('[data-job="pay"] .btn-primary', e => e.getAttribute('onclick'))) && require('fs').existsSync(path.resolve(__dirname, '../../paycheck.html')));
    ok('送料の空欄は2件（BASE・手渡しは数えない）', /空欄 2件/.test(await c('freight')), await c('freight'));
    ok('産廃は14日あいて知らせる', /14日前/.test(await c('waste')) && /入れ忘れ/.test(await c('waste')), await c('waste'));
    ok('資材は未入力と要発注', /数が入っていない 1品目・要発注 1品目/.test(await c('supplies')), await c('supplies'));
    ok('メニューの数字＝送料＋住所', await txt(p, '#nav-badge-naigyo') === '3', await txt(p, '#nav-badge-naigyo'));
    await p.click('#ng-cust-list button'); ok('住所の下書きが入る', /住所なし商店（C9001）/.test(await p.$eval('#ng-ask-what', e => e.value)));
    await p.click('#ng-ask button.btn-primary'); await p.waitForTimeout(150);
    ok('書いた人が無いと送らない', !db.data_flags.length);
    await p.selectOption('#ng-ask-by', '架空 花子'); await p.click('#ng-ask button.btn-primary'); await p.waitForTimeout(300);
    ok('連絡が残る', db.data_flags.length === 1 && /^内業: /.test(db.data_flags[0].target) && db.data_flags[0].status === '未対応', db.data_flags);
    await tab('dashboard'); ok('ダッシュボードに出る', /内業から責任者への連絡/.test(await txt(p, '#today-todos')));
    st.fail = (m, t) => t === 'marketplace_orders' || t === 'shipments'; await tab('naigyo');
    ok('数えられないときは0件に見せない', /確認できません/.test(await c('mp')) && /確認できません/.test(await c('freight')), [await c('mp'), await c('freight')]);
    ok('エラーなし（内業）', !errs.length, errs); await p.context().close(); }

  // ── 3. 送料の空欄 ──
  { const { p, db, dlg, errs, tab } = await open(); await tab('naigyo');
    const row = id => p.locator(`.ng-fr[data-id="${id}"]`), sh = id => db.shipments.find(s => s.id === id);
    ok('住所から自動計算（800円×2箱）', await row('sh1').locator('.fr-yen').inputValue() === '1600', await row('sh1').locator('.fr-yen').inputValue());
    ok('発行済みの請求書を知らせる', /INV-T-001/.test(await row('sh1').innerText()));
    await row('sh1').locator('.fr-size').selectOption('80'); await p.waitForTimeout(200);
    ok('サイズを変えると計算し直す', await row('sh1').locator('.fr-yen').inputValue() === '2040');
    await row('sh3').getByText('保存', { exact: true }).click(); await p.waitForTimeout(150); ok('金額なしでは保存しない', sh('sh3').freight === null);
    await row('sh3').locator('.fr-size').selectOption('100'); await row('sh3').getByText('着払い').click(); await p.waitForTimeout(600);
    ok('着払いは0円で残る', sh('sh3').freight === 0 && /着払い/.test(sh('sh3').notes) && sh('sh3').size_code === 100, sh('sh3'));
    await row('sh1').locator('.fr-size').selectOption('80'); await p.waitForTimeout(200); sh('sh1').freight = 555;
    await row('sh1').getByText('保存', { exact: true }).click(); await p.waitForTimeout(400);
    ok('ほかの人が先に入れた送料は上書きしない', sh('sh1').freight === 555 && /すでに送料/.test(await txt(p, '#toasts')), sh('sh1'));
    ok('エラーなし（送料）', !errs.length, errs); await p.context().close(); }

  // ── 4. 枝肉の納品書 ──
  const fillEd = async (p, rows, o = {}) => {
    await p.fill('#ed-cust', o.cust || '架空加工施設'); await p.dispatchEvent('#ed-cust', 'change'); await p.fill('#ed-date', o.date || '2026-12-21'); await p.fill('#ed-boxes', '2'); await p.selectOption('#ed-op', '架空 花子');
    for (let i = 0; i < rows.length; i++) { if (i) await p.click('text=＋ 1袋ふやす'); const r = p.locator('.ed-row').nth(i); const [no, part, w, cut] = rows[i];
      await r.locator('.ed-no').fill(no); await r.locator('.ed-no').dispatchEvent('change'); await r.locator('.ed-part').selectOption(part); await r.locator('.ed-w').fill(w); await r.locator('.ed-cut').fill(cut || '2026-12-19'); await r.locator('.ed-cut').dispatchEvent('change'); }
    await p.waitForTimeout(400);
  };
  { const { p, db, st, dlg, errs, tab } = await open(); await tab('naigyo');
    await fillEd(p, [['901', '胴体', '15.6'], ['T901', 'ウデモモ2本', '10.2'], ['906', '1頭分', '9']]);
    ok('専用単価が出る', /1,200円\/kg/.test(await txt(p, '#ed-price')), await txt(p, '#ed-price'));
    ok('個体の体重と検査が出る', /体重 60kg・検査 まだ/.test(await txt(p, '.ed-row .ed-info')), await txt(p, '.ed-row .ed-info'));
    ok('合計', /3袋・34\.8kg/.test(await txt(p, '#ed-sum')), await txt(p, '#ed-sum'));
    dlg.length = 0; st.answer = false; await p.click('#ed-save'); await p.waitForTimeout(400);
    ok('キャンセルすると何も書かない', !db.orders.length && db.inventory.length === 2 && /検査結果がまだ/.test(dlg[0]), dlg);
    st.answer = true; await p.click('#ed-save'); await p.waitForTimeout(700);
    const inv = db.inventory.filter(i => i.id !== 'v1' && i.id !== 'v4'), o = db.orders[0], it = db.order_items;
    ok('在庫は -ED・-ED-2。消した番号も採り直さない', inv.map(i => i.ident_code).join() === 'TGC-08-T901-ED,TGC-08-T901-ED-2,TGC-08-T906-ED-2' && inv.every(i => i.status === '出荷済' && i.tier === 2 && i.grade === '並'), inv.map(i => [i.ident_code, i.status]));
    ok('出荷は納品書の日付・専用単価', o && o.order_date === '2026-12-21' && /^DIR-20261221-/.test(o.order_code) && o.total_amount === 18720 + 12240 + 10800 && it.every(x => x.unit_price === 1200), o);
    ok('明細に通し番号・中身・解体日が残る', /通し番号901・胴体・解体12\/19/.test(it[0].price_source), it[0].price_source);
    ok('専用単価で決まったら「価格ランク未確認」と書かない', !/未確認/.test(o.notes || ''), o.notes);
    const s = db.shipments.find(x => x.order_id === o.id); ok('送料0・段ボール2', s && s.freight === 0 && s.package_count === 2 && s.shipment_date === '2026-12-21', s);
    ok('完了に番号と金額', /DIR-20261221/.test(await txt(p, '#ed-msg')) && /41,760円/.test(await txt(p, '#ed-msg')), await txt(p, '#ed-msg'));
    dlg.length = 0; st.answer = false; await fillEd(p, [['901', '胴体', '15.6']]); await p.click('#ed-save'); await p.waitForTimeout(400);
    ok('同じ納品書をもう一度入れると二重を知らせる', /同じ日の出荷がすでに1件/.test(dlg[0]) && /前にも枝肉が登録/.test(dlg[0]), dlg);
    ok('重すぎると知らせる', /重すぎ/.test(await txt(p, '#ed-sum')), await txt(p, '#ed-sum'));
    ok('エラーなし（枝肉）', !errs.length, errs); await p.context().close(); }
  { const { p, db, st, dlg, tab } = await open(); await tab('naigyo');
    await fillEd(p, [['T905', '胴体', '10']]); await p.click('#ed-save'); await p.waitForTimeout(300);
    ok('検出ありの個体は枝肉でも止める', !db.orders.length && dlg.some(d => /^alert:.*出荷できません/s.test(d)), dlg);
    await fillEd(p, [['T901', '胴体', '10']], { cust: '無いお店' }); await p.click('#ed-save'); await p.waitForTimeout(300);
    ok('台帳に無い出荷先では登録しない', !db.orders.length && /見つかりません/.test(await txt(p, '#ed-price')));
    let n = 0; st.fail = (m, t) => m === 'POST' && t === 'inventory' && ++n === 2;
    await fillEd(p, [['T901', '胴体', '10']]); await p.click('text=＋ 1袋ふやす'); const r = p.locator('.ed-row').nth(1); await r.locator('.ed-no').fill('T902'); await r.locator('.ed-no').dispatchEvent('change'); await r.locator('.ed-part').selectOption('半身'); await r.locator('.ed-w').fill('9'); await p.waitForTimeout(300);
    await p.click('#ed-save'); await p.waitForTimeout(500);
    ok('途中で失敗したら赤く出る', /✕/.test(await txt(p, '#ed-msg')) && !db.orders.length, await txt(p, '#ed-msg'));
    st.fail = null; await p.click('#ed-save'); await p.waitForTimeout(600);
    ok('押し直しても1袋目を二重に作らない', db.inventory.filter(i => i.individual_id === 'TGC-08-T901').length === 1 && db.orders.length === 1 && db.order_items.length === 2, db.inventory.map(i => i.ident_code));
    st.fail = (m, t) => m === 'POST' && t === 'shipments'; await fillEd(p, [['T907', '1頭分', '20']]); await p.click('#ed-save'); await p.waitForTimeout(500);
    ok('出荷の記録が途中で止まったら、押し直せない', /責任者に伝えて/.test(await txt(p, '#ed-msg')) && await p.$eval('#ed-save', e => e.disabled), await txt(p, '#ed-msg'));
    await p.context().close(); }

  // ── 5. 出荷の前の検査の確認 ──
  { const { p, st, dlg } = await open(); const g = (l, c, only) => p.evaluate(([l, c, only]) => shipRadGuard(l, c, only), [l, c, only]);
    ok('検査済みは何も聞かない', await g(['TGC-08-T904'], '架空食堂') === true && !dlg.length);
    st.answer = false; ok('結果がまだ → 聞いて、やめられる', await g(['TGC-08-T901', 'TGC-08-T904'], '架空食堂') === false && /T901/.test(dlg[0]) && !/T904/.test(dlg[0]), dlg);
    dlg.length = 0; ok('加工施設あては聞かない', await g(['TGC-08-T901'], '架空加工施設') === true && !dlg.length);
    ok('検出ありは加工施設あてでも出せない', await g(['TGC-08-T905'], '架空加工施設') === false && /出荷できません/.test(dlg[0]), dlg);
    st.fail = () => true; dlg.length = 0; ok('確かめられないときは黙って通さない', await g(['TGC-08-T904'], '架空食堂') === false && /確かめられません/.test(dlg[0]), dlg);
    await p.context().close(); }

  // ── 6. 資材の数え直し ──
  { const { p, db, dlg, tab } = await open(); await tab('supplies'); await p.click('#supply-count-btn');
    ok('管理者コード無しで数えられる・発注点は出さない', await p.locator('.sup-q').count() === 2 && await p.locator('.sup-m').count() === 0 && !dlg.length);
    await p.locator('.sup-q').nth(0).fill('0'); await p.locator('.sup-q').nth(1).fill('8'); await p.click('#supply-count-save'); await p.waitForTimeout(400);
    ok('0も数として保存', db.supplies[0].stock_qty === 0 && db.supplies[1].stock_qty === 8 && db.supplies[0].min_qty === null, db.supplies);
    await p.context().close(); }

  // ── 7. 見た目: 375px で横にはみ出さない／手順書は1手順1枚 ──
  { const { p, tab } = await open({ vp: { width: 375, height: 760 } }); await tab('naigyo');
    const over = await p.evaluate(() => { const w = innerWidth; return [...document.querySelectorAll('#panel-naigyo *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > w + 1).map(e => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right)); });
    ok('スマホで横にはみ出さない', !over.length, over.slice(0, 5)); await p.context().close(); }
  { const { p } = await open(); await p.evaluate(() => manualOpen('naigyo')); await p.waitForTimeout(200);
    const n = await p.locator('.mv-sheet').count(), pdf = await p.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    ok(`手順書 ${n}本が ${n}枚におさまる`, n === 10 && pages === n, { n, pages });
    if (process.env.OUT_PDF) require('fs').writeFileSync(process.env.OUT_PDF, pdf); await p.context().close(); }
  await b.close();
  const g = res.filter(Boolean).length; console.log(`\n${g}/${res.length} passed`); process.exit(g === res.length ? 0 : 1);
})();
