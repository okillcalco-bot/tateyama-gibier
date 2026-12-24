// 未発送まとめ（BASE＋通販を1つの文に）と、セットの「出荷のときに選ぶ中身」（2026-12-06 沖）
//   「スタッフへの注文メモの集計はBASEの含めて全部まとめてにして」
//   「満足セット＝スライス2ミリ・スライス5ミリ・ミンチ250g・小売ブロック（部位ランダム）」
//
//   ここで測ること（注文・商品・購入者はすべて架空）
//     1. BASE の欄・通販の欄どちらの「📋 未発送をまとめて集計」でも、BASE と通販が1つの文に入る（件数を両方書く）
//     2. 用意するもの: BASE の商品は棚の商品（base_item_id）に寄せ、通販のセットの中身と合わせて数える
//        （スライス2mm: BASE 3 ＋ 満足セット2つ ＝ 5）
//     3. 部位ランダムのブロックは「小売ブロック（部位ランダム）（出荷のときに選ぶ）× 2」と数える
//     4. BASE が読めないときは黙って0件にせず、頭に「BASE の注文を読めませんでした」と書き、通販の分は出す
//     5. 通販の「出荷した」で部位ランダムのブロックを番号で選ぶと、選んだ棚の商品を在庫から引く。キャンセルなら何もしない
//     6. 通販の一覧に「小売ブロック（部位ランダム） ×2（出荷のときに選ぶ）」が出る／ページエラーなし
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const future = ymd(new Date(Date.now() + 3 * 864e5));
const PRODS = [
  { id: 'p-s2', name: '架空 スライス2mm 300g', stock_qty: 20, base_item_id: 501 },
  { id: 'p-s5', name: '架空 スライス5mm 300g', stock_qty: 20, base_item_id: 502 },
  { id: 'p-mi', name: '架空 ミンチ 250g', stock_qty: 20, base_item_id: null },
  { id: 'p-bb', name: '架空 バラブロック 200g', stock_qty: 3, base_item_id: null },
  { id: 'p-mb', name: '架空 モモブロック 220g', stock_qty: 5, base_item_id: null },
];
const ORDERS = [{ id: 'o1', platform: 'さとふる', item_code: '7000001', item_name: '架空満足セット', qty: 2, pickup_date: future, carrier: 'ヤマト運輸', status: '未出荷', source_message_id: 'msg-000000001', line_no: 1 }];
const MAPS = ['p-s2', 'p-s5', 'p-mi'].map((p, i) => ({ id: 'm' + i, platform: 'さとふる', item_code: '7000001', item_name: '架空満足セット', product_id: p, qty: 1 }));
const CHOICES = { list: [{ platform: 'さとふる', item_code: '7000001', label: '小売ブロック（部位ランダム）', qty: 1, choices: ['p-bb', 'p-mb'] }] };
const BASE_LIST = [{ unique_key: 'KB1', ordered: 1762200000, dispatch_status: 'ordered', last_name: 'L' }];
const BASE_DETAIL = { order: { unique_key: 'KB1', ordered: 1762200000, prefecture: '架空県', last_name: '架空', address: '架空市1-2-3', tel: '000-0000-0000',
  order_items: [{ item_id: 501, title: 'イノシシ肉スライス2mm 300g', amount: 3, status: 'ordered' }, { item_id: 999, title: '架空の革小物', amount: 1, status: 'ordered' }, { item_id: 777, title: 'イノシシ肉小間切れ 250g', amount: 2, status: 'ordered' }] } };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => {
    try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {}
    window.alert = () => {}; window.confirm = () => true; window.__prompt = null; window.prompt = () => window.__prompt;
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const net = { baseFail: false }, writes = [];
  await page.route('**/*', rt => {
    const req = rt.request(); const url = decodeURIComponent(req.url()); const m = req.method();
    if (url.startsWith('file:')) return rt.continue();
    if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    const J = (x, s) => rt.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(x) });
    const table = url.split('/rest/v1/')[1].split('?')[0];
    if (/rpc\/base_orders/.test(url)) return net.baseFail ? J({ message: 'テスト用の失敗' }, 503) : J({ orders: BASE_LIST });
    if (/rpc\/base_order_detail/.test(url)) return J(BASE_DETAIL);
    if (/rpc\//.test(url)) return J(null);
    if (m !== 'GET') { writes.push({ m, table, url, body: req.postData() }); if (table === 'marketplace_orders' && m === 'PATCH') return J([{ id: 'o1' }]); if (table === 'orders' && m === 'POST') return J([{ id: 'ord-1' }]); return J([]); }
    if (table === 'marketplace_orders') return J(ORDERS);
    if (table === 'marketplace_item_map') return J(MAPS);
    if (table === 'app_settings' && /mp_set_choices/.test(url)) return J([{ value: CHOICES }]);
    if (table === 'products') { const mm = url.match(/id=eq\.([\w-]+)/); return J(mm ? PRODS.filter(p => p.id === mm[1]) : PRODS); }
    if (table === 'orders') return J([]);
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../index.html'));
  await page.waitForTimeout(900);
  await page.evaluate(() => document.querySelector('[data-tab="shipping"]').click());
  await page.waitForTimeout(700);

  // 1〜3
  const btns = await page.$$eval('button', bs => bs.filter(b => /未発送をまとめて集計/.test(b.textContent)).length);
  T('1. BASE と通販の欄の両方に「未発送をまとめて集計」ボタンがある', btns === 2, btns);
  await page.evaluate(() => allSummaryShow('mp'));
  await page.waitForTimeout(300);
  const txt = await page.inputValue('#mp-summary-text');
  T('1. 頭に BASE と通販の件数を両方書く', /^【未発送まとめ】\d+\/\d+ \d\d:\d\d 時点　BASE 1件・通販 1件/.test(txt), txt.split('\n')[0]);
  T('2. スライス2mm は BASE 3 ＋ 満足セット2つ ＝ 5（棚の商品名に寄せる）', /・架空 スライス2mm 300g × 5/.test(txt), txt.replace(/\n/g, ' / ').slice(0, 400));
  T('2. セットの中身（スライス5mm・ミンチ）も2つ分', /・架空 スライス5mm 300g × 2/.test(txt) && /・架空 ミンチ 250g × 2/.test(txt), '');
  T('2. 棚に結び付いていない BASE の商品は商品名のまま', /・イノシシ肉小間切れ 250g × 2/.test(txt), '');
  T('3. 部位ランダムのブロックは「出荷のときに選ぶ」で2', /・小売ブロック（部位ランダム）（出荷のときに選ぶ） × 2/.test(txt), '');
  T('3. 「中身が未設定」は出ない', !/中身が未設定/.test(txt), '');
  T('1. 革製品は合計に入れず件数だけ', /※革製品 1点は管轄外/.test(txt) && !/・架空の革小物/.test(txt), '');
  T('1. BASE の注文ごと・通販の集荷日ごとも続けて書く', /■ BASE 注文ごと（古い順）[\s\S]*架空県 架空様/.test(txt) && /■ 通販 集荷日ごと[\s\S]*さとふる 架空満足セット × 2/.test(txt), '');
  T('個人情報: 住所・電話は入らない', !/架空市1-2-3/.test(txt) && !/000-0000-0000/.test(txt), '');
  await page.evaluate(() => allSummaryShow('base'));
  await page.waitForTimeout(300);
  const txtB = await page.inputValue('#base-summary-text');
  T('1. BASE の欄のボタンでも同じまとめが出る', txtB.split('\n').slice(1).join('\n') === txt.split('\n').slice(1).join('\n'), txtB.split('\n')[0]);

  // 4
  net.baseFail = true;
  await page.evaluate(() => allSummaryShow('mp'));
  await page.waitForTimeout(300);
  const txtF = await page.inputValue('#mp-summary-text');
  T('4. BASE が読めないと頭に書き、件数は「?」', /BASE \?件・通販 1件/.test(txtF) && /⚠ BASE の注文を読めませんでした/.test(txtF), txtF.split('\n').slice(0, 2).join(' / '));
  T('4. 通販の分は出す', /・架空 スライス2mm 300g × 2/.test(txtF), '');
  net.baseFail = false;

  // 6
  await page.evaluate(() => mpLoad());
  await page.waitForTimeout(300);
  const card = await page.$eval('#mp-orders', el => el.innerText);
  T('6. 通販の一覧に部位ランダムのブロックが出る', /小売ブロック（部位ランダム） ×2（出荷のときに選ぶ）/.test(card), card.replace(/\n/g, ' / ').slice(0, 200));

  // 5
  writes.length = 0;
  await page.evaluate(() => { window.__prompt = null; return mpShip('o1'); });
  await page.waitForTimeout(300);
  T('5. 番号を選ばずキャンセルなら何も書かない', writes.length === 0, writes.map(w => w.table).join(','));
  await page.evaluate(() => { window.__prompt = '1，2'; return mpShip('o1'); });
  await page.waitForTimeout(800);
  const mv = writes.filter(w => w.table === 'product_movements').map(w => JSON.parse(w.body));
  const pp = writes.filter(w => w.table === 'products' && w.m === 'PATCH').map(w => (w.url.match(/id=eq\.([\w-]+)/) || [])[1]);
  T('5. 選んだバラ・モモのブロックを1つずつ在庫から引く', mv.some(x => x.product_id === 'p-bb' && x.qty === 1) && mv.some(x => x.product_id === 'p-mb' && x.qty === 1), JSON.stringify(mv.map(x => [x.product_id, x.qty])));
  T('5. セットの固定の中身も2つずつ引く', ['p-s2', 'p-s5', 'p-mi'].every(id => mv.some(x => x.product_id === id && x.qty === 2)), '');
  T('5. 棚の数を書き換えたのは5商品', new Set(pp).size === 5, pp.join(','));
  T('ページエラーなし', errors.length === 0, errors.join(' | '));

  let fail = 0;
  for (const [n, ok, got] of results) { console.log(`${ok ? 'PASS' : 'FAIL'} : ${n}${got ? '  [' + got + ']' : ''}`); if (!ok) fail++; }
  console.log(`${results.length - fail}/${results.length} passed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
