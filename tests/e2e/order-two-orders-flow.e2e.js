// 同じ取引先の架空注文2件で、受発注管理 → 業務アプリの出荷処理 → 取引先の注文履歴 を通す（2026-12-14）
//
//   ここで測ること（注文・取引先・在庫はすべて架空。外部通信は遮断し、DBは画面の中の模擬で持つ）
//     1. 未発送の一覧は 注文番号・納品希望日（無ければ「未指定」）・注文量・次の操作 の順に先に見える。希望日の近い順
//     2. 確認済の次の操作は「この注文の商品を準備」。手動の発送済は「例外」に畳まれ、注文詳細にも「発送済にする」の主ボタンが無い
//     3. 一覧・詳細を開いただけでは何も書き込まない
//     4. 未割当の注文は、出荷確定ボタンが押せず、関数を直接呼んでも発送済にならない
//     5. 2件のうち指定した1件（B）だけに割り当てて出荷確定できる。もう1件（A）は明細・在庫・状態とも変わらない
//     6. 割当が済んだ注文の次の操作は「出荷内容を確認」になる
//     7. 取引先の履歴: 確認済は「概算合計」「ご希望 1.0kg」。出荷の記録がある発送済だけ「合計（確定）」。
//        状態が発送済でも出荷の記録が無いものは確定と出さない
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', { paths: [__dirname, '/opt/node22/lib'] }));
const local = f => pathToFileURL(path.resolve(__dirname, '../..', f)).href;

const db = {
  orders: [
    { id: 'oa', order_code: 'TEST-A', customer_id: 'c1', customer_name: '架空食堂', status: '確認済', delivery_date: '2099-12-20', total_amount: 3240, created_at: '2026-12-01T00:00:00Z' },
    { id: 'ob', order_code: 'TEST-B', customer_id: 'c1', customer_name: '架空食堂', status: '確認済', delivery_date: null, total_amount: 3240, created_at: '2026-12-02T00:00:00Z' },
  ],
  order_items: [
    { id: 'ia', order_id: 'oa', species: 'イノシシ', part_name: 'ロース', requested_kg: 1.0, unit_price: 3000, subtotal: 3000, inventory_id: null },
    { id: 'ib', order_id: 'ob', species: 'イノシシ', part_name: 'ロース', requested_kg: 1.0, unit_price: 3000, subtotal: 3000, inventory_id: null },
  ],
  inventory: [{ id: 'p1', ident_code: 'TEST-PACK-1', part_name: 'ロース', weight: 1.0, weight_kg: 1.0, individual_id: 'TEST-IND-1', status: '在庫' }],
  individuals: [{ label_id: 'TEST-IND-1', species: 'イノシシ' }],
  shipments: [],
};
const writes = [];
const match = (row, params) => {
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    const m = String(v).match(/^(eq|in|is|not\.is)\.(.*)$/);
    if (!m) continue;
    const val = row[k];
    if (m[1] === 'eq' && String(val) !== m[2]) return false;
    if (m[1] === 'in' && !m[2].replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/"/g, '')).includes(String(val))) return false;
    if (m[1] === 'is' && m[2] === 'null' && val != null) return false;
  }
  return true;
};

async function routeDb(page) {
  await page.route(/^https?:/, route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    if (!url.pathname.includes('/rest/v1/')) return route.abort();
    const table = url.pathname.split('/rest/v1/')[1];
    const json = (x, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(x) });
    if (table.startsWith('rpc/')) {
      if (table === 'rpc/order_link_review_states') return json([]);
      if (table === 'rpc/tgc_compute_freight') return json(1000);
      if (table === 'rpc/admin_set_order_status') { writes.push({ method: 'RPC', table, body: req.postDataJSON() }); return json({}); }
      return json([]);
    }
    const rows = db[table];
    if (method === 'GET') {
      if (!rows) return json([]);
      let out = rows.filter(r => match(r, url.searchParams));
      if (table === 'orders' && /order_items/.test(url.searchParams.get('select') || ''))
        out = out.map(o => ({ ...o, order_items: db.order_items.filter(i => i.order_id === o.id).map(i => ({ ...i, inventory: null })) }));
      return json(out);
    }
    const body = req.postData() ? req.postDataJSON() : null;
    writes.push({ method, table, query: url.search, body });
    if (method === 'PATCH' && rows) { const hit = rows.filter(r => match(r, url.searchParams)); hit.forEach(r => Object.assign(r, body)); return json(hit); }
    if (method === 'POST' && rows) { const list = (Array.isArray(body) ? body : [body]).map((r, i) => ({ id: table + '-new-' + rows.length + i, ...r })); rows.push(...list); return json(list, 201); }
    return json([]);
  });
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await ctx.addInitScript(() => {
      try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TEST_ONLY'); } catch (e) {}
      window.alert = () => {}; window.prompt = () => null; window.open = () => null;
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    const dialogs = [];
    page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
    await routeDb(page);

    // ── 1〜3: 受発注管理の未発送 ──
    await page.goto(local('order-admin.html') + '#shipping');
    await page.waitForSelector('#tab-shipping.active .ship-card');
    const cards = page.locator('#shippingList .ship-card');
    assert.deepEqual(await cards.locator('[data-ship-code]').allInnerTexts(), ['TEST-A', 'TEST-B'], '希望日のある注文が先、未指定は後');
    const b = cards.filter({ hasText: 'TEST-B' });
    assert.equal((await b.locator('[data-ship-due]').innerText()).trim(), '未指定');
    assert.match(await b.locator('[data-ship-qty]').innerText(), /1品目・計 1\.0kg/);
    assert.match(await b.locator('[data-ship-next]').innerText(), /この注文の商品を準備/);
    assert.match(await b.locator('[data-ship-next]').innerText(), /TEST-B/, '業務アプリで選ぶ注文番号を明示');
    const order = await b.evaluate(card => ['[data-ship-code]', '[data-ship-due]', '[data-ship-qty]', '[data-ship-next]', '.ship-card-info']
      .map(s => card.querySelector(s).getBoundingClientRect().top));
    assert.deepEqual([...order].sort((x, y) => x - y), order, '番号→希望日→注文量→次の操作→取引先の順');
    assert.equal(await b.locator('details.ship-exception').evaluate(d => d.open), false, '手動の発送済は例外に畳む');
    assert.equal(await b.getByRole('button', { name: '手動で発送済に変更' }).isVisible(), false);
    await b.locator('[data-ship-next]').evaluate(() => showOrderDetail('ob'));
    const modal = page.locator('#odContent');
    assert.deepEqual(await modal.locator('button:not(details button)').evaluateAll(bs => bs.map(x => x.textContent.trim()).filter(t => /発送済/.test(t))), [], '詳細でも手動の発送済を主ボタンにしない');
    assert.equal(await modal.locator('details.ship-exception').evaluate(d => d.open), false);
    assert.match(await modal.innerText(), /ご希望 1（未割当）/, 'ご希望量だけの行を「1枚」と出さない');
    assert.doesNotMatch(await modal.innerText(), /1枚/);
    assert.match(await modal.innerText(), /この注文の商品を準備/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '390px で横にはみ出さない');
    assert.deepEqual(writes, [], '開いただけでは書き込まない');

    // ── 4〜5: 業務アプリの出荷処理 ──
    await page.goto(local('index.html') + '?tab=shipping');
    await page.waitForSelector('#order-oa'); await page.waitForSelector('#order-ob');
    await page.waitForFunction(() => document.querySelectorAll('#order-ob .assign-select option').length > 1);
    assert.equal(await page.isDisabled('#ship-btn-oa'), true);
    assert.equal(await page.isDisabled('#ship-btn-ob'), true, '未割当のうちは出荷確定を押せない');
    await page.evaluate(() => shipOrder('ob'));
    assert.equal(writes.length, 0, '未割当のまま出荷確定を呼んでも何も書かない');
    assert.equal(db.orders.find(o => o.id === 'ob').status, '確認済');

    await page.evaluate(() => shipSelectOrder('ob'));
    await page.selectOption('#order-ob .assign-select', 'p1');
    await page.waitForFunction(() => document.querySelector('#order-ob .badge-blue'));
    assert.equal(db.order_items.find(i => i.id === 'ib').inventory_id, 'p1', 'Bの明細に割り当て');
    assert.equal(db.order_items.find(i => i.id === 'ia').inventory_id, null, 'Aの明細は変わらない');
    assert.equal(db.inventory[0].status, '引当済');
    // 出荷確定ボタンの可否は在庫候補を読み終えてから決まる（描画直後はいったん押せない）
    await page.waitForFunction(() => document.querySelectorAll('#order-oa .assign-select option').length > 0 && !document.getElementById('ship-btn-ob').disabled);
    assert.equal(await page.isDisabled('#ship-btn-oa'), true);
    await page.click('#ship-btn-ob');
    await page.waitForFunction(() => !document.querySelector('#order-ob'));
    assert.equal(db.orders.find(o => o.id === 'ob').status, '発送済');
    assert.equal(db.orders.find(o => o.id === 'oa').status, '確認済', 'Aは確認済のまま');
    assert.deepEqual(db.shipments.map(s => s.order_id), ['ob'], '出荷の記録はBだけ');
    assert.ok(writes.every(w => !/oa|ia/.test((w.query || '') + JSON.stringify(w.body || {}))), 'Aへの書き込みは1件も無い');
    assert.match(dialogs.find(d => /出荷確定前確認/.test(d)) || '', /TEST-B/);

    // ── 6: 割当済みの次の操作 ──
    db.order_items.find(i => i.id === 'ia').inventory_id = 'p-other';
    await page.goto(local('order-admin.html') + '#shipping');
    await page.waitForSelector('#tab-shipping.active .ship-card');
    assert.equal(await cards.count(), 1);
    assert.match(await cards.first().locator('[data-ship-next]').innerText(), /出荷内容を確認/);
    db.order_items.find(i => i.id === 'ia').inventory_id = null;

    // ── 7: 取引先の注文履歴 ──
    await page.goto(local('order.html'));
    const shown = await page.evaluate(rows => {
      histOrders = rows; renderHistory();
      return [...document.querySelectorAll('#hist-rows .hcard')].map(c => ({
        total: c.querySelector('.htotal').textContent, fixed: c.querySelector('.htotal').dataset.amountFixed, item: c.querySelector('.hi').textContent }));
    }, [
      { id: 'oa', order_code: 'TEST-A', status: '確認済', total_amount: 3240, items: [{ name: 'ロース', requested_kg: 1.0, kg: 1.0, unit_price: 3000 }], shipments: [] },
      { id: 'ob', order_code: 'TEST-B', status: '発送済', total_amount: 3240, items: [{ name: 'ロース', requested_kg: 1.0, kg: 1.0, unit_price: 3000 }], shipments: [{ shipment_date: '2026-12-14' }] },
      { id: 'oc', order_code: 'TEST-C', status: '発送済', total_amount: 3240, items: [{ name: 'ロース', requested_kg: 1.0, kg: 1.0, unit_price: 3000 }], shipments: [] },
    ]);
    assert.match(shown[0].total, /^概算合計/); assert.match(shown[0].item, /ご希望 1kg/); assert.equal(shown[0].fixed, '0');
    assert.match(shown[1].total, /合計（確定）/); assert.doesNotMatch(shown[1].item, /ご希望|概算/); assert.equal(shown[1].fixed, '1');
    assert.match(shown[2].total, /^概算合計/, '発送済でも出荷の記録が無ければ確定と出さない'); assert.equal(shown[2].fixed, '0');
    assert.ok(shown.every(s => !/^合計（確定）/.test(s.total) || s.fixed === '1'), '「確定」の表示は根拠があるときだけ');

    assert.deepEqual(errors, [], 'ページエラーなし');
    console.log('OK: 同じ取引先の2件 / 未指定・注文量・次の操作 / 開くだけで書かない / 未割当は発送済にならない / 指定したBだけ出荷 / 概算と確定');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
