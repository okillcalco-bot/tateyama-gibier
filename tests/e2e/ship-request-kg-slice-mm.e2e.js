// 出荷待ちの注文で「何kgの注文か」「スライスは何mmか」が見えるようにする（2026-12-10 沖「注文がわかりづらい」）
//
//   きっかけ
//     ポータルの注文は希望量を requested_kg に持ち、weight_kg は在庫を割り当てるまで空。出荷画面は weight_kg しか見ず、
//     重量欄が「-」、「必要重量合計 0.0kg」と出て何kgの注文か分からなかった。スライスの厚さは注文ページで聞いていなかった。
//
//   ここで測ること（お客様・商品・注文はすべて架空）
//     出荷画面（index.html）
//       1. 「注文(kg)」の列に各行の希望量が出る
//       2. 必要重量合計が希望量の合計（7.0kg）になる。希望量の無い手入力の行は重量で数える
//       3. 備考の「🔪スライスの厚さ」から、スライスの行に厚さのバッジが出る
//       4. 厚さの指定が無いスライスの行は「厚さ未指定」と赤で出る。スライスでない行にはバッジを出さない
//     注文ページ（order.html）
//       5. 確認画面で、スライスの行（スライス加工・商品名がスライス）だけに厚さの選択が出る
//       6. 厚さを選ばずに確定すると送らず、品名つきで知らせる
//       7. 選ぶと、備考の先頭に「🔪スライスの厚さ: 品名 3mm ／ …」を付けて送る（お客さんの備考はその下に残る）
//       8. ページエラーなし
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

const OID = '44444444-4444-4444-8444-444444444444';
const ORDER = { id: OID, order_code: 'ORD-20261209-000000-TEST', customer_name: '架空ビストロ', status: '受注', channel: 'ポータル',
  delivery_date: '2026-12-11', delivery_time_zone: '1618', total_amount: 21950,
  memo: '🔪スライスの厚さ: 猪ネック（スライス） 3mm\n裏口からお願いします（架空）' };
const ITEMS = [
  { id: 'i1', order_id: OID, species: 'イノシシ', part_name: '猪バラ', product_name: '猪バラ', requested_kg: 1.5, weight_kg: null, unit_price: 3100, subtotal: 4650 },
  { id: 'i2', order_id: OID, species: 'イノシシ', part_name: '猪ネック（スライス）', product_name: '猪ネック（スライス）', requested_kg: 1.5, weight_kg: null, unit_price: 2800, subtotal: 4200 },
  { id: 'i3', order_id: OID, species: 'イノシシ', part_name: '猪ロース（スライス）', product_name: '猪ロース（スライス）', requested_kg: 1, weight_kg: null, unit_price: 4800, subtotal: 4800 },
  { id: 'i4', order_id: OID, species: 'イノシシ', part_name: '猪肩ロース', product_name: null, requested_kg: null, weight_kg: 3, unit_price: 3100, subtotal: 9300 },
];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);

  // ── 出荷画面 ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); } catch (e) {} });
    await ctx.route('**/*', rt => {
      const u = decodeURIComponent(rt.request().url());
      if (u.startsWith('file:')) return rt.continue();
      const J = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
      if (/jsdelivr|cdn/.test(u)) return rt.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      if (/\/rest\/v1\/orders\?/.test(u) && /status=in\.\(受注,確認済\)/.test(u)) return J([ORDER]);
      if (/\/rest\/v1\/order_items\?/.test(u)) return J(ITEMS);
      return J([]);
    });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(__dirname, '../../index.html'));
    await page.waitForTimeout(700);
    await page.evaluate(() => loadShipping());
    await page.waitForTimeout(800);
    const rows = await page.$$eval(`#order-${OID} tbody tr`, trs => trs.map(t => ({ part: t.cells[1].innerText, req: t.cells[2].innerText.trim(), w: t.cells[3].innerText.trim() })));
    const head = await page.$eval(`#order-${OID} thead`, e => e.innerText);
    const meta = await page.$eval(`#order-${OID}`, e => e.innerText);
    T('1. 「注文(kg)」の列に希望量が出る（1.50 / 1.50 / 1.00）', /注文\(kg\)/.test(head) && rows[0].req === '1.50' && rows[1].req === '1.50' && rows[2].req === '1.00', JSON.stringify(rows));
    T('2. 必要重量合計が希望量の合計（1.5+1.5+1+手入力3＝7.0kg）', /必要重量合計 7\.0kg/.test(meta), (meta.match(/必要重量合計[^\n]*/) || [''])[0]);
    T('3. 厚さの指定があるスライスの行に「🔪 3mm」', /🔪 3mm/.test(rows[1].part), rows[1].part);
    T('4. 指定の無いスライスの行は「厚さ未指定」、スライスでない行はバッジなし', /厚さ未指定/.test(rows[2].part) && !/🔪/.test(rows[0].part) && !/🔪/.test(rows[3].part), JSON.stringify(rows.map(r => r.part)));
    T('出荷画面: pageerror なし', errors.length === 0, errors.join(' / '));
    await ctx.close();
  }

  // ── 注文ページ ──
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const placed = [];
    await page.route('**/rest/v1/**', rt => {
      const url = rt.request().url();
      const J = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
      if (!/\/rpc\//.test(url)) return J([]);
      const fn = url.split('/rpc/')[1].split('?')[0];
      if (fn === 'portal_login_v2') return J([{ status: 'ok', token: 'T', must_change: false, name: '架空ビストロ', honorific: '様' }]);
      if (fn === 'portal_me') return J([{ name: '架空ビストロ', honorific: '様', address: '架空県架空市1-1' }]);
      if (fn === 'portal_catalog') return J([]);
      if (fn === 'portal_place_order') { placed.push(JSON.parse(rt.request().postData() || '{}')); return J({ order_code: 'ORD-TEST-9', items: [], total_amount: 0 }); }
      return J([]);
    });
    await page.goto('file://' + path.resolve(__dirname, '../../order.html'));
    await page.waitForTimeout(300);
    await page.fill('#lg-id', 'C9999'); await page.fill('#lg-pw', 'password'); await page.click('#lg-btn');
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      cartSet([{ product_id: 'p1', name: '猪ネック（スライス）', kg: 1.5, unit_price: 2800 },
               { product_id: 'p2', name: '猪ロース（スライス）', kg: 1, unit_price: 4800, slice: true },
               { product_id: 'p3', name: '猪バラ', kg: 1.5, unit_price: 3100 }]);
      goConfirm();
    });
    await page.waitForTimeout(200);
    const sels = await page.$$eval('#c-lines select[data-slice-mm]', ss => ss.map(s => s.dataset.sliceMm));
    T('5. 厚さの選択はスライスの2行だけに出る', JSON.stringify(sels) === '["p1","p2"]', JSON.stringify(sels));
    await page.fill('#c-memo', '裏口からお願いします（架空）');
    await page.click('#c-go');
    await page.waitForTimeout(300);
    const toastText = await page.evaluate(() => document.body.innerText);
    T('6. 厚さを選ばずに確定すると送らず、品名つきで知らせる', placed.length === 0 && /スライスの厚さを選んでください（猪ネック（スライス）・猪ロース（スライス））/.test(toastText), placed.length);
    await page.selectOption('#c-lines select[data-slice-mm="p1"]', '3mm');
    await page.selectOption('#c-lines select[data-slice-mm="p2"]', '5mm');
    await page.click('#c-go');
    await page.waitForTimeout(500);
    const memo = placed[0] && placed[0].p_memo;
    T('7. 備考の先頭に厚さを付けて送る（お客さんの備考はその下）', memo === '🔪スライスの厚さ: 猪ネック（スライス） 3mm ／ 猪ロース（スライス） 5mm\n裏口からお願いします（架空）', JSON.stringify(memo));
    T('8. 注文ページ: pageerror なし', errors.length === 0, errors.join(' / '));
    await ctx.close();
  }

  await browser.close();
  let pass = 0;
  for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (!ok && got ? '  [' + got.slice(0, 300) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
