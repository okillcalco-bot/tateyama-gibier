// 受発注管理 → 業務アプリの出荷処理へ注文番号を引き継ぐ（2026-12-14）。注文・在庫はすべて架空、外部通信は遮断
//   測ること: 確認済は割当先として開く（状態は変えない）／受注は自動で受け付けない／
//             一覧に無い・要確認は番号を出して選び直してもらう／引き継ぎで何も書き込まない
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', { paths: [__dirname, '/opt/node22/lib'] }));
const local = f => pathToFileURL(path.resolve(__dirname, '../..', f)).href;

const db = {
  orders: [
    { id: 'oa', order_code: 'TEST-A', customer_id: 'c1', customer_name: '架空食堂', status: '確認済', delivery_date: '2099-12-20', total_amount: 3240, created_at: '2026-12-01T00:00:00Z' },
    { id: 'ob', order_code: 'TEST-B', customer_id: 'c1', customer_name: '架空食堂', status: '確認済', delivery_date: null, total_amount: 3240, created_at: '2026-12-02T00:00:00Z' },
    { id: 'oc', order_code: 'TEST-C', customer_id: 'c1', customer_name: '架空食堂', status: '受注', delivery_date: null, total_amount: 3240, created_at: '2026-12-03T00:00:00Z' },
    { id: 'od', order_code: 'TEST-D', customer_id: 'c1', customer_name: '架空食堂', status: '確認済', delivery_date: null, total_amount: 3240, created_at: '2026-12-04T00:00:00Z' },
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
      if (table === 'rpc/order_link_review_states') return json([{ order_id: 'od', review_state: 'needs_review' }]);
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
      window.alert = () => {}; window.confirm = () => true; window.prompt = () => null; window.open = () => null;
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    await routeDb(page);

    // 1. 受発注管理の「この注文の商品を準備」は注文id と注文番号を付けて出荷処理へ
    await page.goto(local('order-admin.html') + '#shipping');
    await page.waitForSelector('#tab-shipping.active .ship-card');
    const href = await page.locator('.ship-card', { hasText: 'TEST-B' }).getByRole('link', { name: 'この注文の商品を準備' }).getAttribute('href');
    assert.equal(href, 'index.html?tab=shipping&order=ob&code=TEST-B');
    assert.match(await page.locator('.ship-card', { hasText: 'TEST-B' }).innerText(), /注文番号 TEST-B が割当先として開きます/);

    const openShip = async (id, code) => {
      await page.goto(local('index.html') + `?tab=shipping&order=${id}&code=${code}`);
      await page.waitForSelector('#ship-selected-order[data-handoff]');
      return { kind: await page.getAttribute('#ship-selected-order', 'data-handoff'), text: await page.innerText('#ship-selected-order'),
        sel: await page.evaluate(() => shipSelectedOrderId), url: await page.evaluate(() => location.search) };
    };
    // 2. 確認済: その注文が割当先になる。状態は変えない。使った番号はURLから外す
    let r = await openShip('ob', 'TEST-B');
    assert.equal(r.kind, 'ok'); assert.equal(r.sel, 'ob'); assert.match(r.text, /受発注管理から引き継ぎ.*TEST-B/s);
    assert.doesNotMatch(r.url, /order=/);
    // 3. 受注: 自動で受け付けない（確認済にしない・割当先にしない）
    r = await openShip('oc', 'TEST-C');
    assert.equal(r.kind, 'new'); assert.equal(r.sel, null); assert.match(r.text, /TEST-C.*受付前.*自動では受け付けません/s);
    assert.equal(db.orders.find(o => o.id === 'oc').status, '受注');
    // 4. 一覧に無い: 番号を出して選び直してもらう
    r = await openShip('zz', 'TEST-Z');
    assert.equal(r.kind, 'missing'); assert.equal(r.sel, null); assert.match(r.text, /TEST-Z.*一覧にありません.*選び直して/s);
    // 5. 要確認: 割当先にしない
    r = await openShip('od', 'TEST-D');
    assert.equal(r.kind, 'review'); assert.equal(r.sel, null); assert.match(r.text, /TEST-D.*要確認/s);
    // 6. 引き継ぎなしで開いたときは何も出さない（従来どおり）
    await page.goto(local('index.html') + '?tab=shipping');
    await page.waitForSelector('#order-ob');
    assert.equal(await page.getAttribute('#ship-selected-order', 'data-handoff'), null);

    assert.deepEqual(writes, [], '引き継ぎで注文・在庫を書き換えない');
    assert.deepEqual(errors, [], 'ページエラーなし');
    console.log('OK: 注文番号の引き継ぎ（確認済=割当先 / 受注=自動受付しない / 一覧に無い・要確認=番号を出して選び直し）');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
