// 請求書一覧: 値引き・手数料の差額（payments.fee_amount）も消し込みに数える（2027-01-02）
//   1. 受け取った額＋差額＝請求額 → 「入金済」。入金ボタンを出さない・差額を分けて見せる
//   2. 差額を足しても足りない → 「一部入金」
//   3. 未入金の合計には、消し込んだ残りだけが入る
//   4. CSV の入金額は、実際に受け取った額
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const page = await browser.newContext().then(c => c.newPage());
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const inv = (id, no, total) => ({ id, doc_type: '請求書', status: '発行済', doc_number: no, partner_name: '架空食堂', total_amount: total, tax_amount: 0, issue_date: '2026-12-31', due_date: '2099-01-31', snapshot: { lines: [] } });
  const LIST = [inv('A', 'INV-TEST-301', 10300), inv('B', 'INV-TEST-302', 5000), inv('C', 'INV-TEST-303', 2000)];
  const PAYS = [{ document_id: 'A', amount: 10000, fee_amount: 300 }, { document_id: 'B', amount: 3000, fee_amount: 100 }];
  await page.route('**/*', rt => {
    const url = decodeURIComponent(rt.request().url());
    if (url.startsWith('file:')) return rt.continue();
    const J = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    if (/\/documents\b/.test(url) && /doc_type=eq/.test(url)) return J(LIST);
    if (/\/payments\b/.test(url)) { // 実物と同じく、select で頼んだ列だけ返す
      const cols = ((url.match(/select=([^&]+)/) || [])[1] || '').split(',');
      return J(PAYS.map(p => Object.fromEntries(cols.map(c => [c, p[c]]))));
    }
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../order-admin.html'));
  await page.waitForTimeout(700);
  const r = await page.evaluate(async () => {
    invListType = '請求書'; await loadInvoiceList();
    const rows = {};
    document.querySelectorAll('#invListBody tr').forEach(tr => { rows[tr.cells[0].textContent.trim()] = { st: tr.cells[5].textContent.trim(), paid: tr.cells[6].textContent, acts: tr.cells[7].textContent }; });
    let blob; URL.createObjectURL = b => { blob = b; return 'blob:x'; }; HTMLAnchorElement.prototype.click = () => {};
    invExportCSV();
    return { rows, bar: document.getElementById('invUnpaidBar').textContent, csv: await blob.text() };
  });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got]);
  const a = r.rows['INV-TEST-301'], b = r.rows['INV-TEST-302'];
  T('1. 差額を足して満額なら「入金済」', a.st === '入金済', a.st);
  T('1. 入金済なので入金ボタンは出ない', !/入金/.test(a.acts), a.acts);
  T('1. 受け取った額と差額を分けて見せる', /10,000/.test(a.paid) && /差額.*300/.test(a.paid), a.paid);
  T('2. 差額を足しても足りなければ「一部入金」', b.st === '一部入金', b.st);
  T('3. 未入金の合計は残り 1,900＋2,000円・2件', /3,900／2件/.test(r.bar), r.bar);
  T('4. CSV の入金額は受け取った額', /INV-TEST-301.*入金済,10000$/m.test(r.csv), r.csv);
  T('画面のエラーなし', errors.length === 0, errors.join());
  let ng = 0; results.forEach(([n, ok, g]) => { if (!ok) ng++; console.log((ok ? 'OK  ' : 'NG  ') + n + (ok ? '' : ' → ' + g)); });
  await browser.close(); console.log(ng ? `NG ${ng}件` : '全部OK'); process.exit(ng ? 1 : 0);
})();
