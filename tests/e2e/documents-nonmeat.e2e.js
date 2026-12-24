// お肉以外の書類（解体体験・講師料・委託など）を、見積書・納品書・請求書・領収書の4種類とも出せる（2026-12-22）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const SETTINGS = { issuer_name: '合同会社テスト', issuer_sub: 'テストセンター運営', bank: 'センター口座 111', bank_alco: '本体口座 222', reg_number: 'T0' };
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const page = await (await browser.newContext()).newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const docs = [], patches = []; const dialogs = [];
  let settings = Object.assign({}, SETTINGS);
  await page.route('**/rest/v1/**', route => {
    const u = decodeURIComponent(route.request().url()), m = route.request().method();
    const J = (b, s) => route.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(b) });
    const body = () => JSON.parse(route.request().postData() || 'null');
    if (m === 'POST' && /\/documents(\?|$)/.test(u)) { const h = body()[0]; h.id = 'n' + docs.length; docs.push(h); return J([h], 201); }
    if (m === 'PATCH' && /app_settings/.test(u)) { settings = body().value; patches.push(settings); return J([{ key: 'invoice' }]); }
    if (m !== 'GET') return J([]);
    if (/app_settings\?key=eq\.invoice&/.test(u)) return J([{ value: settings }]);
    if (/\/documents\?doc_type=eq/.test(u)) { const t = u.match(/doc_type=eq\.([^&]+)/)[1]; return J(docs.filter(d => d.doc_type === t)); }
    if (/\/documents\?doc_number=like/.test(u)) return J(docs.map(d => ({ doc_number: d.doc_number })));
    return J([]);
  });
  await page.addInitScript(() => { localStorage.setItem('tg_staff_key', 'TESTKEY'); window.open = () => null; });
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  const R = []; const ok = (n, c, x) => R.push([n, !!c, x == null ? '' : String(x).slice(0, 160)]);

  await page.goto('file://' + path.resolve(__dirname, '../../order-admin.html') + '?doc=other#invoice');
  await page.waitForFunction(() => document.querySelector('#tab-invoice.active') && document.querySelector('[data-kind=other].btn-gold'), null, { timeout: 8000 }).catch(() => {});
  ok('リンクから「お肉以外」が選ばれた状態で開く', await page.evaluate(() => invKind === 'other' && document.querySelector('#tab-invoice').classList.contains('active')));
  ok('納品記録の欄は出ない', await page.evaluate(() => getComputedStyle(document.getElementById('invPullBox')).display === 'none'));
  ok('明細は 1式・10% から始まる', await page.evaluate(() => { const l = invLines[0]; return l.qty === 1 && l.unit === '式' && l.tax === 10; }));

  for (const t of ['見積書', '納品書', '請求書', '領収書']) {
    await page.evaluate(t => invSetType(t), t);
    await page.fill('#invName', 'テスト観光協会'); await page.fill('#invSubject', '解体体験 講師料');
    await page.fill('#invLinesBox [data-f=name]', '解体体験 講師料'); await page.fill('#invLinesBox [data-f=price]', '30000');
    await page.evaluate(async () => { await invIssue(); });
    await page.waitForTimeout(150);
    const d = docs[docs.length - 1] || {};
    ok(`${t}: 台帳に無い宛名で発行・33,000円（10%）`, d.doc_type === t && d.partner_name === 'テスト観光協会' && d.customer_id == null && d.total_amount === 33000 && d.tax_amount === 3000, JSON.stringify([d.doc_type, d.doc_number, d.total_amount]));
    ok(`${t}: 部門が入る・発行元の表記はセンター`, d.department === 'gibier' && d.snapshot && d.snapshot.kind === 'other' && d.snapshot.issuer.issuer_sub === 'テストセンター運営', d.department);
    await page.evaluate(() => { invResetForm(); });
  }
  ok('請求書にだけ振込先が入る', docs.map(d => d.snapshot.bank).join('|') === '||センター口座 111|', docs.map(d => d.snapshot.bank).join('|'));

  // アルコ本体から
  await page.evaluate(() => invSetType('請求書'));
  await page.selectOption('#invDept', 'alco');
  ok('アルコ本体を選ぶと振込先が本体の口座に変わる', await page.inputValue('#invBank') === '本体口座 222');
  await page.fill('#invName', 'テスト株式会社'); await page.fill('#invLinesBox [data-f=name]', '調査業務'); await page.fill('#invLinesBox [data-f=price]', '100000');
  await page.waitForTimeout(900);
  const pv = await page.evaluate(() => { const f = document.getElementById('invLivePreview'); return (f.srcdoc || (f.contentDocument && f.contentDocument.documentElement.outerHTML) || ''); });
  ok('仕上がりの見本にも本体の口座・センターの表記なし', pv.includes('本体口座 222') && !pv.includes('テストセンター運営'));
  await page.evaluate(async () => { await invIssue(); });
  const a = docs[docs.length - 1];
  ok('アルコ本体の請求書: 部門 alco・本体の口座', a.department === 'alco' && a.snapshot.bank === '本体口座 222' && a.total_amount === 110000, JSON.stringify([a.department, a.total_amount]));
  // 本体の口座が未登録なら知らせる
  await page.evaluate(() => { invResetForm(); invoiceSettings.bank_alco = ''; invSetDept('alco'); });
  await page.fill('#invName', 'テスト株式会社'); await page.fill('#invLinesBox [data-f=name]', '調査業務'); await page.fill('#invLinesBox [data-f=price]', '1000');
  dialogs.length = 0; await page.evaluate(async () => { await invIssue(); });
  ok('口座が空なら、発行の前に知らせる', dialogs.some(d => d.includes('振込先が空です')), dialogs[0]);
  // 本体の口座を保存しても、センターの口座は変わらない
  await page.evaluate(async () => { invSetDept('alco'); document.getElementById('invBank').value = '本体口座 333'; await saveInvoiceSettings(); });
  ok('口座の保存: 本体だけ変わり、センターの口座はそのまま', settings.bank_alco === '本体口座 333' && settings.bank === 'センター口座 111', JSON.stringify([settings.bank, settings.bank_alco]));

  // 複製・変換で引き継ぐ、肉に戻すと元どおり
  await page.evaluate(() => { invSetListType('見積書'); }); await page.waitForTimeout(300);
  ok('一覧に「お肉以外」の印', (await page.textContent('#tab-invoice')).includes('お肉以外'));
  await page.evaluate(() => { invConvert(invListRows[0].id, '請求書'); });
  ok('見積書→請求書: お肉以外のまま引き継ぐ', await page.evaluate(() => invKind === 'other' && invType === '請求書' && invLines[0].tax === 10 && invLines[0].price === 30000));
  await page.evaluate(() => { invResetForm(); invSetKind('meat'); });
  ok('お肉に戻すと kg・8%・納品記録の欄・センターの口座', await page.evaluate(() => { const l = invLines[0]; return l.unit === 'kg' && l.tax === 8 && document.getElementById('invPullBox').style.display === '' && document.getElementById('invBank').value === 'センター口座 111'; }));
  await page.fill('#invName', '肉の店'); await page.fill('#invLinesBox [data-f=name]', 'イノシシ ロース'); await page.fill('#invLinesBox [data-f=qty]', '2'); await page.fill('#invLinesBox [data-f=price]', '1000');
  await page.evaluate(async () => { await invIssue(); });
  const b = docs[docs.length - 1];
  ok('お肉の請求書は今までどおり（部門は空・8%）', b.department === null && !b.snapshot.kind && b.total_amount === 2160, JSON.stringify([b.department, b.total_amount]));
  await page.setViewportSize({ width: 390, height: 800 });
  ok('スマホ幅で横にはみ出さない', await page.evaluate(() => { const c = document.querySelector('#invSinglePanel .inv-card'); return c.scrollWidth <= c.clientWidth + 1; }));
  ok('JSエラーなし', !errors.length, errors.join(' / '));
  let f = 0; R.forEach(([n, c, x]) => { if (!c) f++; console.log((c ? 'PASS' : 'FAIL') + ' : ' + n + (x ? '  [' + x + ']' : '')); });
  console.log(`${R.length - f}/${R.length} passed`); await browser.close(); process.exit(f ? 1 : 0);
})();
