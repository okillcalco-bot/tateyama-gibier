// 注文サイト: 注文履歴から「このお肉の個体」を見て、お店でお客様に見せるQRを印刷する（2026-12-11 沖）
//   データはすべて架空。
//   1. 注文カードに「🐗 このお肉の個体・QRを印刷」ボタンが出る（明細のない注文には出ない）
//   2. 押すと portal_order_individuals を自分のトークン・その注文IDで呼び、個体（番号・獣種・捕獲日・捕獲地・検査）と届いたパックを出す
//   3. 個体が1つに決まらない商品（スライス等）はその旨を出す
//   4. 印刷画面: 1頭／まとめて。QR（s.html?i=個体番号）のSVGが入り、個体番号・捕獲日・市が載る。捕獲者名などは載らない
//   5. 関数がまだ無い（未適用）ときは「準備中」と出し、ほかの履歴機能は壊れない
//   6. もう一度押すと閉じる。スマホ幅で横にはみ出さない
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

const ORDERS = [{
  id: 'o1', order_code: 'DIR-20261201-001', status: '発送済', order_date: '2026-12-01', total_amount: 9000,
  created_at: '2026-12-01T00:00:00Z', can_doc: true, receipt_issued: 0,
  items: [{ name: 'ロース', species: 'イノシシ', kg: 1.2, unit_price: 5000, amount: 6000 }, { name: 'スライス肉（2mm）', species: 'イノシシ', kg: 0.6, unit_price: 5000, amount: 3000 }],
  shipments: [{ shipment_date: '2026-12-02' }]   // 請求書ボタンは出荷の記録がある注文だけ（2026-12-14）
}, { id: 'o2', order_code: 'ORD-EMPTY', status: '受注', order_date: '2026-12-02', created_at: '2026-12-02T00:00:00Z', items: [], shipments: [] }];
const IND = {
  order_code: 'DIR-20261201-001',
  individuals: [
    { label: 'TGC-08-T901', species: 'イノシシ', sex: 'メス', weight_total: 45.7, capture_date: '2026-11-20', place: '館山市 架空地区', city: '館山市', method: 'くくり罠', radiation_result: '検出下限値以下', radiation_test_date: '2026-11-21', packs: [{ part: 'ロース', kg: 1.2, scan_code: '19999901' }], hunter_name: '架空猟友太郎' },
    { label: 'TGC-08-M902', species: 'イノシシ', sex: 'オス', weight_total: 60, capture_date: '2026-11-25', place: '南房総市 架空', city: '南房総市', method: '箱罠', packs: [{ part: 'バラ', kg: 0.9, scan_code: '19999902' }] }],
  unlinked: [{ name: 'スライス肉（2mm）', kg: 0.6 }]
};

const results = [];
const T = (n, ok, got) => results.push([n, ok, got == null ? '' : String(got)]);

async function run(browser, missingFn) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = [];
  await page.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/rest/v1/rpc/**', r => {
    const fn = r.request().url().split('/rpc/')[1].split('?')[0];
    const body = JSON.parse(r.request().postData() || '{}');
    calls.push([fn, body]);
    if (fn === 'portal_order_individuals' && missingFn) return r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ message: 'Could not find the function public.portal_order_individuals' }) });
    const out = fn === 'portal_login_v2' ? [{ status: 'ok', token: 'TOK', must_change: false, name: '架空食堂', honorific: '様' }]
      : fn === 'portal_me' ? [{ name: '架空食堂', honorific: '様' }]
      : fn === 'portal_my_orders' ? ORDERS
      : fn === 'portal_order_individuals' ? IND : [];
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
  await page.goto('file://' + path.resolve(__dirname, '../../order.html'));
  await page.waitForTimeout(400);
  await page.fill('#lg-id', 'C0001'); await page.fill('#lg-pw', 'password'); await page.click('#lg-btn');
  await page.waitForTimeout(500);
  await page.click('button:has-text("注文履歴")');
  await page.waitForTimeout(400);
  return { ctx, page, errors, calls };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  {
    const { ctx, page, errors, calls } = await run(browser, false);
    const btns = await page.$$eval('#hist-rows .hcard', cs => cs.map(c => !!c.querySelector('button[onclick^="toggleOrderIndividuals"]')));
    T('1. 明細のある注文だけにボタン', btns.join() === 'true,false', btns.join());
    await page.click('#hist-rows .hcard:first-child button[onclick^="toggleOrderIndividuals"]');
    await page.waitForTimeout(300);
    const call = calls.find(c => c[0] === 'portal_order_individuals');
    T('2. 自分のトークン・注文IDで呼ぶ', call && call[1].p_token === 'TOK' && call[1].p_order_id === 'o1', JSON.stringify(call && call[1]));
    const txt = await page.$eval('#hind-o1', e => e.innerText);
    T('2. 個体番号・捕獲日・捕獲地・検査を表示', /T901/.test(txt) && /2026年11月20日 捕獲/.test(txt) && /館山市 架空地区/.test(txt) && /検出下限値以下/.test(txt) && /M902/.test(txt), txt.slice(0, 200));
    T('2. 届いたパックを表示', /届いたお肉: ロース 1\.2kg/.test(txt), '');
    T('3. スライス等は個体が決まらない旨', /個体が1つに決まらない商品: スライス肉（2mm）/.test(txt), '');
    T('   捕獲者名は出さない', !/架空猟友太郎/.test(txt), '');
    T('   物語ページへのリンク', await page.$eval('#hind-o1 a', a => a.href) === 'https://tateyama-gibier.vercel.app/s.html?i=TGC-08-T901');
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    T('6. 375pxで横にはみ出さない', sw <= 375, sw);
    // 1頭だけ印刷
    let [pop] = await Promise.all([ctx.waitForEvent('page'), page.click('#hind-o1 button:has-text("この1頭のQRを印刷")')]);
    await pop.waitForTimeout(300);
    let info = await pop.evaluate(() => ({ cards: document.querySelectorAll('.cd').length, svg: document.querySelectorAll('.cd svg rect').length, t: document.body.innerText }));
    T('4. 1頭分のカード・QR（SVG）', info.cards === 1 && info.svg > 100, `${info.cards} / ${info.svg}`);
    T('4. 個体番号・捕獲日・市・検査が載る', /TGC-08-T901/.test(info.t) && /2026年11月20日 捕獲/.test(info.t) && /館山市の山で/.test(info.t) && /検出下限値以下/.test(info.t), info.t.slice(0, 200));
    T('4. 地区・捕獲者名は載らない', !/架空地区/.test(info.t) && !/架空猟友太郎/.test(info.t), '');
    await pop.close();
    [pop] = await Promise.all([ctx.waitForEvent('page'), page.click('#hind-o1 button:has-text("すべてのQRを印刷")')]);
    await pop.waitForTimeout(300);
    info = await pop.evaluate(() => ({ cards: document.querySelectorAll('.cd').length, ov: [...document.querySelectorAll('.cd')].some(c => c.scrollHeight > c.clientHeight + 1) }));
    T('4. まとめて印刷は2枚・カードからはみ出さない', info.cards === 2 && !info.ov, JSON.stringify(info));
    await pop.close();
    // 閉じる
    await page.click('#hist-rows .hcard:first-child button[onclick^="toggleOrderIndividuals"]');
    T('6. もう一度押すと閉じる', await page.$eval('#hind-o1', e => e.hidden), '');
    T('   画面エラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await run(browser, true);
    await page.click('#hist-rows .hcard:first-child button[onclick^="toggleOrderIndividuals"]');
    await page.waitForTimeout(300);
    const txt = await page.$eval('#hind-o1', e => e.innerText);
    T('5. 関数が未適用なら「準備中」', /準備中/.test(txt), txt);
    T('5. ほかの履歴機能（請求書ボタン）は残る', await page.$$eval('#hist-rows button[onclick^="issuePortalDoc"]', b => b.length) === 2, '');
    T('   画面エラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close();
  let fail = 0;
  for (const [n, ok, got] of results) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  → ' + got}`); if (!ok) fail++; }
  console.log(`\n${results.length - fail}/${results.length} passed`);
  process.exit(fail ? 1 : 0);
})();
