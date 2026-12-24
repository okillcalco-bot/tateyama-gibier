// 請求書作成: 品目メニュー（2026-12-02 沖「解体体験とかでも請求書を出したいからメニューに載せたい」
//   「ヤマト運輸が商品をダメにしたので請求する。イレギュラーも作れるようにしたい」）
//
//   肉の価格マスタに無い品目（解体体験・加工品・損害の請求など）を app_settings の invoice_menu に置き、品名の候補に出す。
//
//   ここで測ること（データはすべて架空）
//     1. 既定のメニュー（解体体験・味付け肉など）が品名の候補に、価格マスタより先に出る
//     2. 解体体験を選ぶと 単位「人」・税率10%。単価が空の品目は単価を入れない（赤枠で知らせる）
//     3. メニューで単価・税率を変えて保存 → app_settings の invoice_menu に保存（無ければ作る）
//     4. 保存後は選ぶだけで単価が入る。「対象外」の品目は消費税0円で合計に入る
//     5. 台帳に無い宛名＋メニューの品目＋送料で1枚作れる（イレギュラーの請求）
//     6. 同じ品名が2つあると保存しない（理由を出す）
//     7. スマホ幅でメニューが横にはみ出さない
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

const PM = [{ species: 'イノシシ', part_name: 'ロース', grade: '並', price_standard: 3800 }];

async function openPage(browser, vw, vh, writes) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.dismiss());
  await page.route('**/rest/v1/**', route => {
    const u = decodeURIComponent(route.request().url()), m = route.request().method();
    const J = b => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (m !== 'GET') { if (/app_settings/.test(u)) writes.push({ m, u, b: route.request().postDataJSON() }); return J([]); }
    if (/\/price_master/.test(u)) return J(PM);
    if (/app_settings.*invoice_menu/.test(u)) return J([]);
    if (/\/app_settings/.test(u)) return J([{ value: { issuer_name: '架空の発行元', postal: '000-0000', address: '架空県', tel: '000', reg_number: 'T000', bank: '架空銀行' } }]);
    return J([]);
  });
  await page.addInitScript(() => { try { localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} });
  await page.goto('file://' + path.resolve(__dirname, '../../order-admin.html'));
  await page.waitForTimeout(600);
  await page.evaluate(() => switchTab('invoice'));
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}
const row = (page, i) => page.locator(`#invLinesBox .inv-line[data-i="${i}"]`);
async function typeIn(loc, v) { await loc.fill(v); await loc.dispatchEvent('input'); }

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const out = []; const ck = (n, c, e) => out.push([n, !!c, e == null ? '' : String(e)]);
  const writes = [];
  const { page, errors } = await openPage(browser, 1366, 900, writes);

  // 1. 候補
  const opts = await page.evaluate(() => [...document.querySelectorAll('#invItemList option')].map(o => o.value));
  ck('1. 解体体験・味付け肉などが品名の候補に、価格マスタより先に出る', opts[0] === '解体体験' && opts.includes('味付け肉（みそ）') && opts.includes('山さんが') && opts.indexOf('イノシシ ロース') > opts.indexOf('山さんが'), opts.join('|'));

  // 2. 解体体験を選ぶ
  await typeIn(row(page, 0).locator('[data-f=name]'), '解体体験');
  const l0 = await page.evaluate(() => ({ unit: invLines[0].unit, tax: invLines[0].tax, price: invLines[0].price }));
  await typeIn(row(page, 0).locator('[data-f=qty]'), '3');
  const warn0 = await page.evaluate(() => ({ cls: document.querySelector('#invLinesBox .inv-line[data-i="0"]').classList.contains('warn'), msg: document.getElementById('invLineWarn').style.display }));
  ck('2. 解体体験 → 単位「人」・税率10%・単価は空のまま', l0.unit === '人' && l0.tax === 10 && (l0.price === '' || l0.price == null), JSON.stringify(l0));
  ck('2. 単価が空なら赤枠で知らせる（0円のまま黙って載せない）', warn0.cls && warn0.msg !== 'none', JSON.stringify(warn0));

  // 3. メニューを編集して保存
  await page.click('button:has-text("品目メニュー")');
  const shown = await page.isVisible('#invMenuBox');
  await page.evaluate(() => { invMenu[0].price = 5000; invMenuAdd(); const k = invMenu.length - 1; invMenu[k] = { name: '損害の請求（テスト）', unit: 'パック', price: 1000, tax: 0 }; invMenuRender(); });
  await page.click('button:has-text("メニューを保存")'); await page.waitForTimeout(300);
  const w = writes.filter(x => /invoice_menu/.test(x.u) || (x.b && x.b.key === 'invoice_menu'));
  const saved = w.length ? (w[w.length - 1].b.value || {}).items || [] : [];
  ck('3. メニュー欄が開く', shown, '');
  ck('3. app_settings の invoice_menu に保存（無ければ作る）', w.some(x => x.m === 'PATCH') && w.some(x => x.m === 'POST' && x.b.key === 'invoice_menu') && saved.find(i => i.name === '解体体験').price === 5000 && saved.find(i => i.name === '損害の請求（テスト）').tax === 0, JSON.stringify(w.map(x => x.m)) + ' ' + JSON.stringify(saved.slice(0, 1)));

  // 4・5. イレギュラーの請求（台帳に無い宛名）
  await typeIn(page.locator('#invCustomerInput'), '架空運輸株式会社 テスト支店');
  await page.evaluate(() => { invLines = [newInvLine(), newInvLine(), newInvLine()]; renderInvLines(); });
  await typeIn(row(page, 0).locator('[data-f=name]'), '損害の請求（テスト）');
  await typeIn(row(page, 0).locator('[data-f=qty]'), '18');
  await typeIn(row(page, 1).locator('[data-f=name]'), '解体体験');
  await typeIn(row(page, 1).locator('[data-f=qty]'), '2');
  await typeIn(row(page, 2).locator('[data-f=name]'), '送料（クール120）');
  await typeIn(row(page, 2).locator('[data-f=qty]'), '1');
  await typeIn(row(page, 2).locator('[data-f=price]'), '1740');
  const calc = await page.evaluate(() => ({ lines: invLines.map(l => [l.name, l.qty, l.unit, l.price, l.tax]), c: invCalcLines(invLines), cust: invGv('invCustomerId') }));
  ck('4. 保存後は選ぶだけで単価が入る（損害 1,000円・解体体験 5,000円）', calc.lines[0][3] == 1000 && calc.lines[1][3] == 5000 && calc.lines[0][2] === 'パック', JSON.stringify(calc.lines));
  ck('4. 「対象外」は消費税0円（18,000円）、解体体験・送料は10%', calc.c.byRate[0] === 18000 && calc.c.taxes[0] === 0 && calc.c.byRate[10] === 11740 && calc.c.taxes[10] === 1174 && calc.c.total === 18000 + 11740 + 1174, JSON.stringify(calc.c));
  ck('5. 台帳に無い宛名でも作れる（顧客IDなし）', calc.cust === '', calc.cust);
  const prev = await page.evaluate(() => { invRenderLivePreview(); const f = document.getElementById('invLivePreview'); return f ? (f.srcdoc || '') : ''; });
  ck('5. プレビューに品目が出る', /損害の請求（テスト）/.test(prev) && /解体体験/.test(prev), prev.length);

  // 6. 同じ品名
  await page.evaluate(() => { invMenu.push({ name: '解体体験', unit: '人', price: 1, tax: 10 }); });
  const before = writes.length;
  await page.click('button:has-text("メニューを保存")'); await page.waitForTimeout(200);
  const msg6 = await page.textContent('#invMenuMsg');
  ck('6. 同じ品名が2つあると保存しない（理由を出す）', writes.length === before && /同じ品名/.test(msg6), msg6);

  ck('JSエラーなし（PC）', errors.length === 0, errors.join(' / '));

  // 7. スマホ幅
  const sp = await openPage(browser, 390, 844, []);
  await sp.page.click('button:has-text("品目メニュー")');
  const ov = await sp.page.evaluate(() => ({ doc: document.documentElement.scrollWidth, box: document.getElementById('invMenuBox').getBoundingClientRect().right }));
  ck('7. スマホ幅（390px）でメニューが横にはみ出さない', ov.doc <= 391 && ov.box <= 391, JSON.stringify(ov));
  ck('JSエラーなし（スマホ）', sp.errors.length === 0, sp.errors.join(' / '));

  let pass = 0; for (const [n, ok, e] of out) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (e ? '  [' + e.slice(0, 200) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${out.length} passed`); await browser.close(); process.exit(pass === out.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
