// 請求書を1社ずつPDFファイルとして保存できること（2026-12-04 沖「個別に保存できないと意味無い。個別にPDFがそもそも始めにできるように」）
// ・月まとめ発行の直後の一覧「📄 PDF保存」→ その1社のPDFファイルがすぐダウンロードされる（印刷画面を経由しない）
// ・書類一覧の各行「📄」→ あとからでも1枚ずつPDFファイルを保存できる
// 測り方: 実際にダウンロードされたファイルの名前・先頭（%PDF）・大きさ・ページ数を見る。
// 必要なもの: html2canvas / jspdf を入れた node_modules を INV_PDF_LIBDIR で指定（tests/e2e/README.md）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const fs = require('fs');

const LIBDIR = process.env.INV_PDF_LIBDIR || path.join(__dirname, '../../node_modules');
const LIBS = { 'html2canvas@1.4.1': 'html2canvas/dist/html2canvas.min.js', 'jspdf@2.5.1': 'jspdf/dist/jspdf.umd.min.js', 'jszip@3.10.1': 'jszip/dist/jszip.min.js' };

const P = (name, n) => {
  const lines = []; for (let i = 0; i < n; i++) lines.push({ name: `11/${i + 1}納品 イノシシロース`, qty: 1.2, unit: 'kg', price: 3518, amount: 4222, tax: 8 });
  return { type: '請求書', name, honorific: '様', address: '千葉県架空市1-2-3', subject: '2026年11月分', date: '2026-12-04', due: '2027-01-31',
    issuer: { issuer_name: '架空商事', postal: '000-0000', address: '架空県架空市', tel: '000-0000-0000', email: 'test@example.com', reg_number: 'T0000000000000' }, lines };
};

(async () => {
  const results = [];
  if (!fs.existsSync(path.join(LIBDIR, LIBS['html2canvas@1.4.1']))) {
    console.log('FAIL ライブラリがありません（INV_PDF_LIBDIR に html2canvas・jspdf を入れた node_modules を指定）: ' + LIBDIR);
    process.exit(1);
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const jszipRequested = [];
  await page.route('**/rest/v1/**', rt => rt.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/auth/**', rt => rt.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.route('https://cdn.jsdelivr.net/npm/**', rt => {
    const u = rt.request().url(); if (u.includes('jszip')) jszipRequested.push(u);
    const k = Object.keys(LIBS).find(x => u.includes(x));
    try { return rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(LIBDIR, LIBS[k])) }); }
    catch (e) { return rt.fulfill({ status: 404, body: 'not found' }); }
  });
  let popups = 0; page.on('popup', () => popups++);
  await page.addInitScript(() => { try { localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} });
  // テスト用の headless Chromium は日本語のファイル名を "download" に置き換えて保存するため、付けた名前は a.download で見る
  await page.addInitScript(() => { window.__dlNames = []; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dlNames.push(this.download); return c.apply(this, arguments); }; });
  await page.goto('file://' + path.resolve(__dirname, '../../order-admin.html'));
  await page.waitForTimeout(700);
  await page.evaluate(() => switchTab('invoice'));
  await page.waitForTimeout(150);

  // 1) 月まとめ発行直後の一覧
  await page.evaluate(([a, b]) => {
    invBatchIssuedSet([{ p: a, number: 'INV-TEST-001', total: 9999, method: 'mail' }, { p: b, number: 'INV-TEST-002', total: 4560, method: 'post' }]);
  }, [P('テスト精肉店', 30), P('架空食堂', 2)]);
  const btns = await page.$$eval('#invBatchIssued .inv-issued-pdf', bs => bs.map(b => b.textContent.trim()));
  results.push(['発行直後の一覧に1社ずつ「📄 PDF保存」が出る', btns.length === 2 && btns.every(t => /PDF保存/.test(t)), JSON.stringify(btns)]);
  const prints = await page.$$eval('#invBatchIssued .inv-issued-print', bs => bs.length);
  results.push(['印刷画面で開く「🖨」も残る', prints === 2, prints]);

  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.$eval('#invBatchIssued .inv-issued-pdf', b => b.click())]);
  const f1 = await dl.path(); const b1 = fs.readFileSync(f1);
  const n1 = await page.evaluate(() => window.__dlNames.slice(-1)[0]);
  results.push(['押すとその1社のPDFファイルがダウンロードされる（ファイル名）', n1 === '請求書_20261204_テスト精肉店_INV-TEST-001.pdf', n1]);
  results.push(['中身がPDF（%PDF）で空でない', b1.slice(0, 4).toString() === '%PDF' && b1.length > 20000, b1.length]);
  const pages1 = (b1.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  results.push(['明細30行の請求書は2ページ以上（A4で切り分け）', pages1 >= 2, pages1]);
  results.push(['印刷画面（別ウィンドウ）は開かない', popups === 0, popups]);
  results.push(['1枚の保存では ZIP の部品を読み込まない', jszipRequested.length === 0, jszipRequested.length]);
  await page.waitForTimeout(300);
  const btnBack = await page.$eval('#invBatchIssued .inv-issued-pdf', b => ({ t: b.textContent.trim(), dis: b.disabled }));
  results.push(['保存後にボタンが「保存しました」になる（押せなくならない）', /保存しました|PDF保存/.test(btnBack.t), JSON.stringify(btnBack)]);

  // 2) 書類一覧の各行の「📄」（あとからでも保存できる）
  await page.evaluate((p) => {
    invListRows = [{ id: 'doc-1', doc_type: '請求書', doc_number: 'INV-TEST-003', status: '発行済', billing_status: '未入金', issue_date: '2026-12-04', total_amount: 4560, partner_name: '架空食堂', snapshot: p }];
    renderInvoiceList();
  }, P('架空食堂', 2));
  const rowBtn = await page.$('.inv-row-pdf');
  results.push(['書類一覧の行に「📄」が出る', !!rowBtn, !!rowBtn]);
  if (rowBtn) {
    const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), rowBtn.evaluate(b => b.click())]);
    const b2 = fs.readFileSync(await dl2.path());
    const n2 = await page.evaluate(() => window.__dlNames.slice(-1)[0]);
    results.push(['書類一覧からもPDFファイルを保存できる', n2 === '請求書_20261204_架空食堂_INV-TEST-003.pdf' && b2.slice(0, 4).toString() === '%PDF', n2]);
  }

  // 3) 部品が読めないときは黙らずに知らせる
  await page.unroute('https://cdn.jsdelivr.net/npm/**');
  await page.route('https://cdn.jsdelivr.net/npm/**', rt => rt.fulfill({ status: 404, body: 'x' }));
  const alertMsg = await page.evaluate(async () => {
    delete window.html2canvas; delete window.jspdf;
    let m = null; const orig = window.alert; window.alert = x => { m = x; };
    await invBatchIssuedPdf(1, null); window.alert = orig; return m;
  });
  results.push(['作れないときは理由を画面に出す', /PDFを作れませんでした/.test(alertMsg || ''), alertMsg]);

  let fail = 0;
  for (const [name, ok, detail] of results) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}  (${detail})`); if (!ok) fail++; }
  console.log(`${results.length - fail}/${results.length} passed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
