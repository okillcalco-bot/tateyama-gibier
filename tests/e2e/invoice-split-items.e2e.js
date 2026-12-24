// 1つの注文を、明細を選んで2枚の請求書に分けて出す（2026-12-17 沖「請求書の発行もわけたい」）
//
//   きっかけ
//     南房企画 12/7 の注文（モモ＋ロース）を「ロースは別請求」にしたかった。二重請求の止めが注文単位だったため、
//     画面からは1枚目を出すと同じ注文の2枚目が出せず、手でデータを直すしかなかった。
//
//   決め事: 請求書の控え（snapshot.order_item_ids）に、その請求書に入れた注文明細の id を持つ。
//           明細の範囲が重ならなければ、同じ注文に2枚目を出せる。重なれば今までどおり止める（出し直しは取消してから）。
//           order_item_ids が無い（以前の）請求書は「注文まるごと」。送料はその注文で最初の請求書にだけ載せる。
//
//   ここで測ること（顧客・注文・請求書は架空）
//     1. 明細が2つ以上ある注文には「明細を選ぶ」があり、最初は全部✓
//     2. ロースの✓を外して取り込む → モモと送料だけが入り、控えに入れた明細（モモ）が残る
//     3. モモだけの請求書があると「一部請求済 番号」・残りの金額・モモは選べない。取り込むとロースだけ（送料は入れない）
//     4. 二重請求の止め: 範囲が重ならなければ止めない／重なれば止める／明細の指定なし（注文まるごと）は止める
//     5. 2枚で全部の明細が請求済みになると「請求済 069・070」で取り込めない
//     6. 以前の請求書（order_item_ids なし）は注文まるごと請求済み
//     7. 月まとめ: 一部請求済の注文は残りの明細だけ・送料なしで集計し、控えに明細を残す
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

const CUSTOMERS = [{ id: 'c1', code: 'C9101', name: '架空精肉店', kana: 'かくうせいにくてん', price_rank: 'standard', address: '千葉県テスト市1-1', honorific: '様', is_active: true, search_aliases: [], notes: '', billing_method: 'paper' }];
const ITEMS = [
  { id: 'i1', order_id: 'o1', species: 'イノシシ', part_name: 'モモ（シンタマ）', weight_kg: 2, weight: 2, unit_price: 2600, subtotal: 5200, amount: 5200, grade_snapshot: '並', inventory_id: null },
  { id: 'i2', order_id: 'o1', species: 'イノシシ', part_name: 'ロース', weight_kg: 1, weight: 1, unit_price: 3800, subtotal: 3800, amount: 3800, grade_snapshot: '並', inventory_id: null },
];
const ORDER = { id: 'o1', customer_id: 'c1', customer_name: '架空精肉店', order_code: 'DIR-20261207-TEST', order_date: '2026-12-07', delivery_date: '2026-12-07', status: '発送済', total_amount: 10000, memo: null, notes: null, channel: '直販（注文なし）',
  order_items: ITEMS, shipments: [{ freight: 1000, size_code: 80, is_cool: true }] };
const st = { links: [], docs: [] };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-12-17T03:00:00Z'));
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const alerts = []; page.on('dialog', d => { alerts.push(d.message()); d.accept(); });
  await page.route('**/rest/v1/**', async route => {
    const u = new URL(route.request().url()); const t = u.pathname.split('/').pop();
    const J = b => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (route.request().method() !== 'GET') return J([]);
    const inIds = k => (u.searchParams.get(k) || '').replace(/^in\.\(|\)$/g, '').split(',').filter(Boolean);
    const alive = d => d.status !== '取消';
    const withOii = d => Object.assign({}, d, { oii: d.snapshot && d.snapshot.order_item_ids != null ? d.snapshot.order_item_ids : null });
    if (t === 'customers') return J(CUSTOMERS);
    if (t === 'orders') {
      const cid = (u.searchParams.get('customer_id') || '').replace(/^eq\./, '');
      const batch = (u.searchParams.getAll('order_date') || []).length > 0 && !cid;
      if (!cid && !batch) return J([]);
      return J([JSON.parse(JSON.stringify(ORDER))]);
    }
    if (t === 'order_items') { const ids = inIds('order_id'); return J(ITEMS.filter(x => ids.includes(x.order_id)).map(x => ({ id: x.id, order_id: x.order_id }))); }
    if (t === 'document_orders') {
      const oid = inIds('order_id'), did = inIds('document_id');
      const emb = /documents\(/.test(u.search);
      return J(st.links.filter(l => (oid.length ? oid.includes(l.order_id) : did.includes(l.document_id))).map(l => Object.assign({}, l, emb ? { documents: withOii(st.docs.find(d => d.id === l.document_id)) } : {})));
    }
    if (t === 'documents') {
      const ids = inIds('id'), oids = inIds('order_id');
      if (ids.length) return J(st.docs.filter(d => ids.includes(d.id)).map(withOii));
      if (oids.length) return J(st.docs.filter(d => oids.includes(d.order_id) && alive(d)).map(withOii));
      return J([]);
    }
    return J([]);
  });
  await page.addInitScript(() => { try { localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} });
  await page.goto('file://' + path.resolve(__dirname, '../../order-admin.html'));
  await page.waitForTimeout(600);
  await page.evaluate(() => switchTab('invoice'));
  await page.waitForTimeout(300);
  const out = []; const ck = (n, c, e) => out.push([n, !!c, e == null ? '' : String(e)]);
  const pull = async () => { await page.evaluate(async () => { invPullFor = ''; await invPullSearch(); }); };
  const rowInfo = () => page.evaluate(() => [...document.querySelectorAll('#invPullList .inv-pull-row')].map(r => ({
    text: r.innerText.replace(/\s+/g, ' '), cb: r.querySelector('input.inv-pull-cb').disabled ? 'disabled' : r.querySelector('input.inv-pull-cb').checked,
    items: [...r.querySelectorAll('input.inv-pull-it')].map(b => ({ id: b.dataset.item, on: b.checked, dis: b.disabled })) })));
  const lines = () => page.evaluate(() => invLines.filter(l => (l.name || '').trim()).map(l => l.name));

  await page.fill('#invCustomerInput', 'C9101 架空精肉店'); await page.dispatchEvent('#invCustomerInput', 'input');
  await page.waitForTimeout(800);

  // 1
  let r = await rowInfo();
  ck('1. 明細が2つある注文に「明細を選ぶ」があり、最初は全部✓', r.length === 1 && r[0].items.length === 2 && r[0].items.every(x => x.on && !x.dis) && /明細を選ぶ/.test(r[0].text), JSON.stringify(r));

  // 2. ロースを外して取り込む
  await page.evaluate(() => { document.querySelector('.inv-pull-it[data-item="i2"]').checked = false; });
  await page.evaluate(async () => { await invPullApply(); });
  let ln = await lines();
  let pay = await page.evaluate(() => invCollect());
  ck('2. ロースを外すと、モモと送料だけが入る', ln.some(n => /モモ/.test(n)) && !ln.some(n => /ロース/.test(n)) && ln.some(n => /送料/.test(n)), JSON.stringify(ln));
  ck('2. 控えに入れた明細（モモ）と注文を残す', JSON.stringify(pay.order_item_ids) === '["i1"]' && JSON.stringify(pay.order_ids) === '["o1"]', JSON.stringify([pay.order_item_ids, pay.order_ids]));
  const note = await page.textContent('#invLinkedNote');
  ck('2. 紐付けの案内に「選んだ明細 1点」', /選んだ明細 1点/.test(note || ''), note);

  // 3. モモの請求書（069）がある状態
  st.docs.push({ id: 'd69', order_id: null, doc_type: '請求書', status: '発行済', doc_number: 'INV-TEST-069', snapshot: { order_item_ids: ['i1'] } });
  st.links.push({ order_id: 'o1', document_id: 'd69' });
  await page.evaluate(() => invResetForm());
  await page.fill('#invCustomerInput', 'C9101 架空精肉店'); await page.dispatchEvent('#invCustomerInput', 'input');
  await pull();
  r = await rowInfo();
  ck('3. 「一部請求済 番号」・残りの金額・モモは選べない・注文の✓は付く', r.length === 1 && /一部請求済 INV-TEST-069/.test(r[0].text) && /残り ¥3,800/.test(r[0].text) && r[0].cb === true
    && r[0].items.find(x => x.id === 'i1').dis && r[0].items.find(x => x.id === 'i2').on, JSON.stringify(r));
  const msg = await page.textContent('#invPullResult');
  ck('3. 未請求の合計は残りの金額（3,800円）', /3,800/.test(msg) && !/10,000/.test(msg), msg);
  await page.evaluate(async () => { await invPullApply(); });
  ln = await lines(); pay = await page.evaluate(() => invCollect());
  ck('3. 取り込むとロースだけ（モモも送料も入れない）', ln.length === 1 && /ロース/.test(ln[0]), JSON.stringify(ln));
  ck('3. 控えの明細はロース', JSON.stringify(pay.order_item_ids) === '["i2"]', JSON.stringify(pay.order_item_ids));

  // 4. 二重請求の止め
  const c4 = await page.evaluate(async () => ({
    loin: (await invAliveInvoiceConflicts(['o1'], null, ['i2'])).map(c => c.doc_number),
    momo: (await invAliveInvoiceConflicts(['o1'], null, ['i1'])).map(c => c.doc_number),
    whole: (await invAliveInvoiceConflicts(['o1'])).map(c => c.doc_number),
  }));
  ck('4. 範囲が重ならない（ロース）なら止めない', c4.loin.length === 0, JSON.stringify(c4));
  ck('4. 重なる（モモ）なら止める', JSON.stringify(c4.momo) === '["INV-TEST-069"]', JSON.stringify(c4));
  ck('4. 明細の指定なし（注文まるごと・書類発行タブ）は止める', JSON.stringify(c4.whole) === '["INV-TEST-069"]', JSON.stringify(c4));
  const g4 = await page.evaluate(async () => { const a = []; const oa = window.alert, oc = window.confirm; window.alert = m => a.push(m); window.confirm = m => { a.push(m); return false; };
    const ok = await invGuardNoDoubleInvoice(['o1'], id => id, null, ['i2']); window.alert = oa; window.confirm = oc; return { ok, a }; });
  ck('4. ロースの請求書は確認なしで発行してよい', g4.ok === true && g4.a.length === 0, JSON.stringify(g4));

  // 5. 2枚で全部
  st.docs.push({ id: 'd70', order_id: null, doc_type: '請求書', status: '発行済', doc_number: 'INV-TEST-070', snapshot: { order_item_ids: ['i2'] } });
  st.links.push({ order_id: 'o1', document_id: 'd70' });
  await pull();
  r = await rowInfo();
  ck('5. 2枚で全部請求済み →「請求済 069・070」・取り込めない', r.length === 1 && /請求済 INV-TEST-069・INV-TEST-070/.test(r[0].text) && r[0].cb === 'disabled' && r[0].items.length === 0, JSON.stringify(r));

  // 6. 以前の請求書（明細の控えなし）
  st.docs.length = 0; st.links.length = 0;
  st.docs.push({ id: 'd50', order_id: 'o1', doc_type: '請求書', status: '発行済', doc_number: 'INV-TEST-050', snapshot: { lines: [] } });
  st.links.push({ order_id: 'o1', document_id: 'd50' });
  await pull();
  r = await rowInfo();
  ck('6. 以前の請求書（order_item_ids なし）は注文まるごと請求済み', r.length === 1 && /請求済 INV-TEST-050/.test(r[0].text) && !/一部/.test(r[0].text) && r[0].cb === 'disabled', JSON.stringify(r));
  const c6 = await page.evaluate(async () => (await invAliveInvoiceConflicts(['o1'], null, ['i2'])).map(c => c.doc_number));
  ck('6. 以前の請求書がある注文は、明細を選んでも止める', JSON.stringify(c6) === '["INV-TEST-050"]', JSON.stringify(c6));

  // 7. 月まとめ
  st.docs.length = 0; st.links.length = 0;
  st.docs.push({ id: 'd69', order_id: null, doc_type: '請求書', status: '発行済', doc_number: 'INV-TEST-069', snapshot: { order_item_ids: ['i1'], lines: [] } });
  st.links.push({ order_id: 'o1', document_id: 'd69' });
  const b7 = await page.evaluate(async () => {
    await invBatchSearch();
    const g = invBatchGroups[0];
    return g ? { lines: g.lines.map(l => l.name), total: g.total, oii: invBatchPayload(g).order_item_ids } : null;
  });
  ck('7. 月まとめ: 一部請求済の注文は残り（ロース）だけ・送料なし', b7 && b7.lines.length === 1 && /ロース/.test(b7.lines[0]) && !b7.lines.some(n => /送料/.test(n)), JSON.stringify(b7));
  ck('7. 月まとめ: 控えに入れた明細（ロース）を残す', b7 && JSON.stringify(b7.oii) === '["i2"]', JSON.stringify(b7));

  ck('ページエラーなし', errors.length === 0, errors.join(' / '));
  await browser.close();
  let pass = 0;
  for (const [n, ok, e] of out) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (ok ? '' : '  [' + e.slice(0, 400) + ']')); if (ok) pass++; }
  console.log(`\n${pass}/${out.length} passed`);
  process.exit(pass === out.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
