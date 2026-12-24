// 請求先が別になる店の請求先名の一覧（WHOLESALER_NAMES）が、出荷画面（index.html）と注文管理（order-admin.html）で揃っていること、
// 2026-12-20 に足した「奥村そう樹」（ほるもん焼肉 大自然 の請求先・沖の指示）で請求先が決まること（架空の店で測る）
//   1. 2つの画面の一覧が同じ（片方だけ足すと、出荷のときに注文の備考へ自動で入らない・請求先が決まらない）
//   2. 一覧に 奥村そう樹 がある
//   3. 注文の備考／顧客の備考に「奥村そう樹」があれば、請求先は 奥村そう樹
//   4. 印の無い店は請求先なし（従来どおり）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '../..');
const listOf = (file, re) => { const m = re.exec(fs.readFileSync(path.join(root, file), 'utf8')); return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : null; };

(async () => {
  const out = []; const ck = (n, c, e) => out.push([n, !!c, e == null ? '' : String(e)]);
  const a = listOf('order-admin.html', /const WHOLESALER_NAMES\s*=\s*\[([^\]]*)\]/);
  const b = listOf('index.html', /const WHOLESALER_NAMES\s*=\s*\[([^\]]*)\]/);
  ck('1. 出荷画面と注文管理で請求先名の一覧が同じ', a && b && JSON.stringify(a) === JSON.stringify(b), JSON.stringify([a, b]));
  ck('2. 一覧に 奥村そう樹 がある', a && a.includes('奥村そう樹'), JSON.stringify(a));

  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const page = await browser.newContext().then(c => c.newPage());
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => { const u = r.request().url(); if (u.startsWith('file:')) return r.continue();
    return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }); });
  await page.goto('file://' + path.join(root, 'order-admin.html'));
  await page.waitForTimeout(600);
  const t = await page.evaluate(() => {
    allCustomers = [{ id: 'c-shop', name: '架空ホルモン店', notes: '請求は別\n奥村そう樹' }, { id: 'c-plain', name: '架空食堂', notes: '' }];
    return {
      byMemo: wholesalerTagOf({ memo: '奥村そう樹', customer_id: 'c-plain' }),
      byCust: wholesalerTagOf({ memo: null, customer_id: 'c-shop' }),
      none: wholesalerTagOf({ memo: null, customer_id: 'c-plain' }),
    };
  });
  ck('3. 注文の備考に「奥村そう樹」→ 請求先は奥村そう樹', t.byMemo === '奥村そう樹', JSON.stringify(t));
  ck('3. 顧客の備考に「奥村そう樹」→ 請求先は奥村そう樹', t.byCust === '奥村そう樹', JSON.stringify(t));
  ck('4. 印の無い店は請求先なし', t.none === null, JSON.stringify(t));
  ck('ページエラーなし', errors.length === 0, errors.join(' / '));
  await browser.close();
  let pass = 0;
  for (const [n, ok, e] of out) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (ok ? '' : '  [' + e.slice(0, 300) + ']')); if (ok) pass++; }
  console.log(`\n${pass}/${out.length} passed`);
  process.exit(pass === out.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
