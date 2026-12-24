// 注文サイト: 出荷の記録が無い「発送済」の注文では請求書を出さない（2026-12-14）。注文はすべて架空、外部通信は遮断
//   1. 出荷の記録がある発送済: 請求書・領収書の両方のボタン
//   2. 出荷の記録が無い発送済: 請求書ボタンを出さず、理由を出す。領収書は従来どおり
//   3. DBが can_invoice を返すときはそれに従う（false なら出さない）
//   4. DB側で止められたときは、その理由を画面に出す（握り潰さない）
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', { paths: [__dirname, '/opt/node22/lib'] }));
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.route(/^https?:/, r => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/rpc/portal_issue_document'))
        return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'この注文は出荷の記録が無く金額が確定していないため、請求書を発行できません。センターにお問い合わせください' }) });
      return r.abort();
    });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../../order.html')).href);
    const base = { status: '発送済', total_amount: 3240, can_doc: true, receipt_issued: 0, items: [{ name: 'ロース', requested_kg: 1, kg: 1, unit_price: 3000 }] };
    const shown = await page.evaluate(rows => {
      window.open = () => null;
      histOrders = rows; renderHistory();
      return [...document.querySelectorAll('#hist-rows .hcard')].map(c => ({
        code: c.querySelector('.hcode').textContent,
        btns: [...c.querySelectorAll('button[onclick^="issuePortalDoc"]')].map(b => b.textContent.trim()),
        note: !!c.querySelector('[data-no-invoice]') }));
    }, [
      { ...base, id: 'a', order_code: 'TEST-SHIP', shipments: [{ shipment_date: '2026-12-14' }] },
      { ...base, id: 'b', order_code: 'TEST-NOSHIP', shipments: [] },
      { ...base, id: 'c', order_code: 'TEST-DBNO', shipments: [{ shipment_date: '2026-12-14' }], can_invoice: false },
    ]);
    assert.deepEqual(shown[0], { code: 'TEST-SHIP', btns: ['🧾 請求書', '🧾 領収書'], note: false });
    assert.deepEqual(shown[1], { code: 'TEST-NOSHIP', btns: ['🧾 領収書'], note: true }, '出荷の記録が無ければ請求書を出さない');
    assert.deepEqual(shown[2].btns, ['🧾 領収書'], 'DBの can_invoice=false に従う');
    // DB側で止められたら理由を出す
    await page.evaluate(() => { localStorage.setItem('tg_portal_token', 'TEST'); issuePortalDoc('a', '請求書'); });
    await page.waitForFunction(() => /出荷の記録が無く/.test(document.body.innerText));
    assert.deepEqual(errors, []);
    console.log('OK: 出荷の記録が無い発送済は請求書を出さない（領収書は従来どおり）／DBで止めた理由を表示');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
