// 直販出荷（recordDirectShipment）: 送料しか乗らない0円請求書になっていた問題の修正
//
//   きっかけ（2026-09-10）
//     「請求書発行しようとしたら、価格の設定している顧客もゼロになってる」との指摘。
//     実測: レストランバーDeals・小沢ミートなど直販（在庫画面からの出荷確定）で
//     作られたDIR-注文は、注文なし出荷を記録するrecordDirectShipment()が
//     order_items.unit_price/amountを一切設定しておらず、常に0円だった
//     （システム全体で24件・178明細・約211kgが未反映のまま残っていた）。
//     価格マスタ×顧客の価格ランク×肉ランクで単価を引いて保存するようにした。
//     また、価格マスタの「カタ（ウデ）」が実データの「カタ」と表記が違い
//     一致しなかった問題も、価格マスタ側を「カタ」に統一して修正した。
//
//   ここで測ること
//     1. 価格マスタに完全一致する部位・肉ランクがあれば単価・金額が入る
//     2. 部位名の末尾の（全体）等を丸めた基本部位名でも価格マスタと一致する
//     3. 顧客の価格ランク（standard以外）で単価が変わる
//     4. 注文のtotal_amountが明細の合計になる
//     5. 価格マスタに無い部位は単価0円のまま気付かず終わらず、警告が出る
//     8. 取引先ごとの単価（customer_prices）があれば、ランク別の価格マスタより優先する（2026-12-03）
//     9. 空白だけ違う部位名（在庫「骨付き モモ（全体）」⇔ マスタ「骨付きモモ」）も一致する
//    10. 専用単価は、その取引先にだけ効く
//    11. 骨付きは元の部位の単価から1kgあたり300円引く（2026-12-04 沖「スタンダードなら3800−300で3500円」）。
//        ランク・肉ランクは元の部位と同じ。請求書の「単価を入れる」（order-admin.html invMasterPrice）も同じ決まり
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');

(async () => {
  const root = '/home/user/tateyama-gibier';
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
    r.setHeader('content-type', 'text/html; charset=utf-8');
    try { r.end(fs.readFileSync(path.join(root, p))); } catch (e) { r.statusCode = 404; r.end('nf'); }
  }).listen(9104);
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' }).catch(() => chromium.launch());
  const out = []; const ck = (n, c, e) => out.push((c ? 'PASS ' : 'FAIL ') + n + (e ? ' — ' + e : ''));
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));

  const PRICE_MASTER = [
    { id: 'pm1', species: 'イノシシ', part_name: 'モモ', grade: '並', price_standard: 3250, price_local: 2800 },
    { id: 'pm2', species: 'イノシシ', part_name: 'モモ', grade: '極上', price_standard: 3900, price_local: 3500 },
    { id: 'pm3', species: 'イノシシ', part_name: 'カタ', grade: '並', price_standard: 2200, price_local: 2000 },
    { id: 'pm4', species: 'イノシシ', part_name: '枝肉（全体）', grade: '並', price_standard: 2000, price_local: 1500, price_startmember: 1300 },
    { id: 'pm5', species: 'イノシシ', part_name: '骨付きモモ', grade: '並', price_standard: 2100 },  // 決まりの方が優先され、この行は使われない
    { id: 'pm6', species: 'イノシシ', part_name: 'ロース', grade: '並', price_standard: 3800, price_local: 3400 },
  ];
  // 架空の取引先 cust-k にだけ枝肉の専用単価
  const CUSTOMER_PRICES = [{ customer_id: 'cust-k', species: 'イノシシ', part_name: '枝肉（全体）', unit_price: 1200 }];
  const CUSTOMERS = {
    'cust-a': { id: 'cust-a', price_rank: 'standard' },
    'cust-b': { id: 'cust-b', price_rank: 'local' },
    'cust-w': { id: 'cust-w', price_rank: 'standard', notes: '請求はトレタテ経由' },
    'cust-k': { id: 'cust-k', price_rank: 'startmember' },
    'cust-m': { id: 'cust-m', price_rank: 'startmember' },
  };
  const writes = { orders: [], order_items: [] };
  let lookupCustomerId = null;

  await p.route('**/rest/v1/**', rt => {
    const req = rt.request(); const url = decodeURIComponent(req.url()); const m = req.method();
    const J = (x, st) => rt.fulfill({ status: st || 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (/\/rpc\/staff_lookup_customer_id/.test(url)) return J(lookupCustomerId);
    if (m === 'GET' && /\/price_master/.test(url)) return J(PRICE_MASTER);
    if (m === 'GET' && /\/customer_prices/.test(url)) { const cm = url.match(/customer_id=eq\.([^&]+)/); return J(CUSTOMER_PRICES.filter(c => cm && c.customer_id === cm[1])); }
    if (m === 'GET' && /\/customers/.test(url)) {
      const idMatch = url.match(/id=eq\.([^&]+)/);
      const cust = idMatch && CUSTOMERS[idMatch[1]];
      return J(cust ? [cust] : []);
    }
    if (m === 'POST' && /\/orders/.test(url)) { const body = JSON.parse(req.postData() || '{}'); writes.orders.push(body); return J([{ id: 'ord-' + writes.orders.length, ...body }], 201); }
    if (m === 'POST' && /\/order_items/.test(url)) { const body = JSON.parse(req.postData() || '[]'); writes.order_items.push(...(Array.isArray(body) ? body : [body])); return J([], 201); }
    if (m === 'POST' && /\/shipments/.test(url)) return J([{ id: 'sh-1' }], 201);
    if (m === 'PATCH' && /\/inventory/.test(url)) return J([]);
    return J([]);
  });
  await p.route('**/auth/**', rt => rt.fulfill({ contentType: 'application/json', body: '{}' }));
  await p.goto('http://localhost:9104/index.html'); await p.waitForTimeout(600);

  const toasts = [];
  await p.evaluate(() => { window.__toasts = []; window.toast = (msg, type) => window.__toasts.push({ msg, type }); });

  // ── ① 完全一致（品種・部位・肉ランク） ──
  lookupCustomerId = 'cust-a';
  let r1 = await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-1', part_name: 'カタ', species: 'イノシシ', grade: '並', weight: 0.5 }],
    'A店', {}
  ));
  ck('完全一致の単価(2200)×0.5kg=1100円になる', writes.order_items[0].unit_price === 2200 && writes.order_items[0].amount === 1100, JSON.stringify(writes.order_items[0]));
  ck('注文のtotal_amountも1100円になる', writes.orders[0].total_amount === 1100, JSON.stringify(writes.orders[0]));

  // ── ② 部位名の末尾（全体）等を丸めた基本部位名でも一致する ──
  writes.orders.length = 0; writes.order_items.length = 0;
  await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-2', part_name: 'モモ（全体）', species: 'イノシシ', grade: '並', weight: 2 }],
    'A店', {}
  ));
  ck('モモ（全体）でも基本部位名「モモ」の単価(3250)で計算される', writes.order_items[0].unit_price === 3250 && writes.order_items[0].amount === 6500, JSON.stringify(writes.order_items[0]));

  // ── ③ 顧客の価格ランク（local）で単価が変わる ──
  writes.orders.length = 0; writes.order_items.length = 0;
  lookupCustomerId = 'cust-b';
  await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-3', part_name: 'モモ（全体）', species: 'イノシシ', grade: '並', weight: 2 }],
    'B店', {}
  ));
  ck('価格ランクlocalなら単価2800円になる（standardの3250円ではない）', writes.order_items[0].unit_price === 2800 && writes.order_items[0].amount === 5600, JSON.stringify(writes.order_items[0]));
  ck('注文の価格ランク欄にも local が入る（既定の standard のままにしない）', writes.orders[0].price_rank === 'local', JSON.stringify(writes.orders[0]));

  // ── ④ 肉ランク違いでも正しく引ける ──
  writes.orders.length = 0; writes.order_items.length = 0;
  lookupCustomerId = 'cust-a';
  await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-4', part_name: 'モモ（全体）', species: 'イノシシ', grade: '極上', weight: 1 }],
    'A店', {}
  ));
  ck('肉ランク極上なら単価3900円になる', writes.order_items[0].unit_price === 3900, JSON.stringify(writes.order_items[0]));

  // ── ⑤ 価格マスタに無い部位は0円のまま気付かず終わらず、警告が出る ──
  writes.orders.length = 0; writes.order_items.length = 0;
  await p.evaluate(() => { window.__toasts.length = 0; });
  await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-5', part_name: 'シンタマ', species: 'イノシシ', grade: '並', weight: 1 }],
    'A店', {}
  ));
  ck('価格マスタに無い部位は単価null（0円で確定しない）', writes.order_items[0].unit_price == null, JSON.stringify(writes.order_items[0]));
  const toastsSeen = await p.evaluate(() => window.__toasts);
  ck('単価が見つからないと警告トーストが出る', toastsSeen.some(t => t.type === 'error' && /単価/.test(t.msg) && /シンタマ/.test(t.msg)), JSON.stringify(toastsSeen));

  // ── ⑥ 仲卸業者経由の顧客（顧客マスタの備考に業者名）は、注文のmemoにも自動でその名前が入る（2026-09-26）
  //    order-admin.htmlの備考検索・出荷内訳・請求先自動判定はorders.memoを見るため、ここに入らないと
  //    仲卸業者あての請求書を出す時に毎回手で書き足す必要があった。
  writes.orders.length = 0; writes.order_items.length = 0;
  lookupCustomerId = 'cust-w';
  await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-6', part_name: 'カタ', species: 'イノシシ', grade: '並', weight: 1 }],
    'テスト仲卸先', {}
  ));
  ck('仲卸業者経由の顧客: 注文のmemoに業者名（トレタテ）が自動で入る', writes.orders[0].memo === 'トレタテ', JSON.stringify(writes.orders[0]));

  // ── ⑦ 通常の顧客はmemoが入らない（null） ──
  writes.orders.length = 0; writes.order_items.length = 0;
  lookupCustomerId = 'cust-a';
  await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-7', part_name: 'カタ', species: 'イノシシ', grade: '並', weight: 1 }],
    'A店', {}
  ));
  ck('通常の顧客: 注文のmemoはnullのまま', writes.orders[0].memo == null, JSON.stringify(writes.orders[0]));

  // ── ⑧ 取引先の専用単価が価格マスタ（startmember 1300）より優先される ──
  writes.orders.length = 0; writes.order_items.length = 0;
  lookupCustomerId = 'cust-k';
  await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-8', part_name: '枝肉（全体）', species: 'イノシシ', grade: '並', weight: 10 }],
    'K社', {}
  ));
  ck('専用単価1200円×10kg=12000円（マスタの1300円ではない）', writes.order_items[0].unit_price === 1200 && writes.order_items[0].amount === 12000, JSON.stringify(writes.order_items[0]));
  ck('明細の price_source に専用単価と残る', /customer_prices/.test(writes.order_items[0].price_source || ''), writes.order_items[0].price_source);

  // ── ⑩ 同じランクでも専用単価の無い取引先はマスタのまま ──
  writes.orders.length = 0; writes.order_items.length = 0;
  lookupCustomerId = 'cust-m';
  await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-9', part_name: '枝肉（全体）', species: 'イノシシ', grade: '並', weight: 10 }],
    'M社', {}
  ));
  ck('専用単価の無い取引先は startmember の1300円', writes.order_items[0].unit_price === 1300 && writes.order_items[0].price_source === 'price_master', JSON.stringify(writes.order_items[0]));

  // ── ⑨ 空白だけ違う部位名 ──
  writes.orders.length = 0; writes.order_items.length = 0;
  lookupCustomerId = 'cust-a';
  await p.evaluate(() => recordDirectShipment(
    [{ id: 'inv-10', part_name: '骨付き モモ（全体）', species: 'イノシシ', grade: '並', weight: 1 }],
    'A店', {}
  ));
  ck('「骨付き モモ（全体）」は モモ並 3250−300＝2950円（骨付きの決まり）', writes.order_items[0].unit_price === 2950 && /骨付き/.test(writes.order_items[0].price_source || ''), JSON.stringify(writes.order_items[0]));

  // ── ⑪ 骨付きロース（スタンダード 3800−300＝3500／地元 3400−300＝3100）・表記ゆれ「ロース骨付」 ──
  for (const [cust, name, want] of [['cust-a', '骨付きロース', 3500], ['cust-b', '骨付き ロース', 3100], ['cust-a', 'ロース骨付', 3500]]) {
    writes.orders.length = 0; writes.order_items.length = 0;
    lookupCustomerId = cust;
    await p.evaluate(n => recordDirectShipment([{ id: 'inv-b', part_name: n, species: 'イノシシ', grade: '並', weight: 1 }], 'B店', {}), name);
    ck(`「${name}」（${cust === 'cust-b' ? '地元' : 'スタンダード'}）は ${want}円`, writes.order_items[0].unit_price === want, JSON.stringify(writes.order_items[0]));
  }
  // 元の部位がマスタに無ければ、0円で黙って通さず単価なし（警告の対象）
  writes.orders.length = 0; writes.order_items.length = 0;
  await p.evaluate(() => recordDirectShipment([{ id: 'inv-c', part_name: '骨付き スネ', species: 'イノシシ', grade: '並', weight: 1 }], 'A店', {}));
  ck('元の部位（スネ）がマスタに無い骨付きは単価なし（−300円にしない）', writes.order_items[0].unit_price == null, JSON.stringify(writes.order_items[0]));

  // 請求書の「単価を入れる」も同じ決まり
  const p2 = await b.newPage();
  await p2.route('**/rest/v1/**', rt => rt.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await p2.goto('http://localhost:9104/order-admin.html'); await p2.waitForTimeout(500);
  const inv = await p2.evaluate(pm => { allPriceMaster = pm; return [invMasterPrice('イノシシ', '骨付きロース', '並', 'standard'), invMasterPrice('イノシシ', '骨付き ロース', '並', 'local'), invMasterPrice('イノシシ', 'ロース', '並', 'standard'), invMasterPrice('イノシシ', '骨付き スネ', '並', 'standard')]; }, PRICE_MASTER);
  ck('請求書側も 骨付きロース 3500（標準）・3100（地元）、ロースは3800のまま、元の部位が無ければ空', JSON.stringify(inv) === JSON.stringify([3500, 3100, 3800, null]), JSON.stringify(inv));

  ck('JSエラーなし', !errs.some(e => /recordDirectShipment|directShipPrice/.test(e)), errs.join(' / '));
  console.log(out.join('\n'));
  await b.close(); srv.close();
  process.exit(out.some(x => x.startsWith('FAIL')) ? 1 : 0);
})();
