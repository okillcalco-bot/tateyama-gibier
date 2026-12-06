// 通販の未出荷を集計してスタッフに共有（2026-11-29 沖「通販の注文もスタッフに共有したい」）
//
//   ここで測ること（注文・商品はすべて架空）
//     1. 「未出荷を集計」で、LINE に貼れる文字（件数・時点）が出る
//     2. 用意するもの: 在庫の対応がある注文は「棚の商品 × 注文数×対応数」を合計、対応が無い注文は商品名×数で「中身が未設定」と書く
//     3. 集荷日ごとに並べ、過ぎた日・今日に印。集荷日を過ぎた件数を先頭で知らせる
//     4. 読み込めなかったときは「0件」と書かず、集計できなかったと出す
//     5. コピーできる／スマホの幅ではみ出さない／ページエラーなし
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const now = new Date(), today = ymd(now), past = ymd(new Date(now - 5 * 864e5)), future = ymd(new Date(+now + 5 * 864e5));
const ORDERS = [
  { id: 'o1', platform: 'まいぷれ', item_code: '9000001', item_name: '架空2種セット', qty: 2, pickup_date: past, carrier: '佐川急便', status: '未出荷' },
  { id: 'o2', platform: 'まいぷれ', item_code: '9000001', item_name: '架空2種セット', qty: 1, pickup_date: today, carrier: '佐川急便', status: '未出荷' },
  { id: 'o3', platform: 'さとふる', item_code: '9000002', item_name: '架空満足セット', qty: 1, pickup_date: future, carrier: 'ヤマト運輸', delivery_class: 'クール便（冷凍便）', status: '未出荷' },
];
const MAPS = [
  { id: 'm1', platform: 'まいぷれ', item_code: '9000001', product_id: 'p1', qty: 1 },
  { id: 'm2', platform: 'まいぷれ', item_code: '9000001', product_id: 'p2', qty: 1 },
];
const PRODS = [{ id: 'p1', name: '架空味付け肉 250g', stock_qty: 10 }, { id: 'p2', name: '架空ミンチ 210g', stock_qty: 10 }];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(() => {
    try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {}
    window.alert = () => {}; window.confirm = () => true; window.prompt = () => null;
    window.__rej = []; window.addEventListener('unhandledrejection', e => window.__rej.push(String(e.reason && e.reason.message || e.reason)));
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const net = { fail: false };
  await page.route('**/*', rt => {
    const req = rt.request(); const url = decodeURIComponent(req.url());
    if (url.startsWith('file:')) return rt.continue();
    if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    const table = url.split('/rest/v1/')[1].split('?')[0];
    const J = (x, s) => rt.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (req.method() !== 'GET') return J([]);
    if (net.fail && /marketplace_/.test(table)) return J({ message: 'テスト用の通信失敗' }, 503);
    if (table === 'marketplace_orders') return J(ORDERS);
    if (table === 'marketplace_item_map') return J(MAPS);
    if (table === 'products') return J(PRODS);
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../index.html'));
  await page.waitForTimeout(900);
  await page.evaluate(() => document.querySelector('[data-tab="shipping"]').click());
  await page.waitForTimeout(600);
  await page.evaluate(() => mpSummaryShow());   // 2026-12-06: ボタンは BASE と合わせた「まとめて集計」になった（shipping-all-summary で測る）。通販だけの文の作り方はここで測る
  await page.waitForTimeout(500);
  const txt = await page.inputValue('#mp-summary-text');
  T('1. 件数と時点が先頭に出る', /^【通販 未出荷 3件】\d+\/\d+ \d\d:\d\d 時点/.test(txt), txt.split('\n')[0]);
  T('2. 対応がある注文は棚の商品で合計（2+1=3）', /・架空味付け肉 250g × 3/.test(txt) && /・架空ミンチ 210g × 3/.test(txt), txt.replace(/\n/g, ' / ').slice(0, 300));
  T('2. 対応が無い注文は「中身が未設定」', /さとふる「架空満足セット」 × 1（中身が未設定）/.test(txt), '');
  T('3. 集荷日を過ぎた件数を知らせる', /集荷日を過ぎているもの 1件/.test(txt), '');
  const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const iPast = txt.indexOf(md(past) + '（過ぎています）'), iToday = txt.indexOf(md(today) + '（今日）'), iFut = txt.indexOf(md(future) + '\n');
  T('3. 集荷日の順に並び、過ぎた日・今日に印', iPast > 0 && iToday > iPast && iFut > iToday, [iPast, iToday, iFut].join(','));
  T('3. 運送会社・クール区分も書く', /さとふる 架空満足セット × 1　ヤマト運輸・クール便（冷凍便）/.test(txt), '');
  await page.click('#mp-summary >> text=コピー');
  await page.waitForTimeout(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  T('5. コピーできる', clip === txt, clip.slice(0, 40));
  const over = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
  T('5. スマホの幅で横にはみ出さない', over === 0, over);
  net.fail = true;
  await page.evaluate(() => mpSummaryShow());   // 2026-12-06: ボタンは BASE と合わせた「まとめて集計」になった（shipping-all-summary で測る）。通販だけの文の作り方はここで測る
  await page.waitForTimeout(600);
  const t2 = await page.inputValue('#mp-summary-text');
  T('4. 読めなかったら集計できなかったと出す（0件と書かない）', /集計できませんでした/.test(t2) && !/未出荷 0件/.test(t2), t2.slice(0, 80));
  T('5. ページエラー・未処理の例外なし', errors.length === 0 && (await page.evaluate(() => window.__rej.length)) === 0, errors.concat(await page.evaluate(() => window.__rej)).join(' / '));
  await browser.close();
  let pass = 0;
  for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (got ? '  [' + got.slice(0, 220) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
