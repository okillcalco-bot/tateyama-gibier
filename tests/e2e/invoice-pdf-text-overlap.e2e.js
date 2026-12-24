// 請求書の個別PDF（html2canvas で画像にして jsPDF）で文字が重なる不具合の回帰テスト（2026-12-04）
// 症状: 明細が多く A4 1枚を超える請求書（トレタテ宛 11月分など）で、PDF の文字がすべて詰まって重なり読めなかった。
// 原因: 紙面の高さを測って縮める処理（.sheet に CSS zoom を付ける・2026-11-18）が PDF 作成のときも動き、
//       html2canvas は zoom を扱えないため、文字の位置は縮めた配置・文字の大きさは元のままで描いていた。
// 測り方: 実際に PDF 用の画像を作り、宛名の文字列について「画面上の幅（Range の幅×倍率）」と
//       「画像に描かれた濃い画素の右端」を比べる。重なって描かれると、インクが本来の幅より大きくはみ出す。
// 必要なもの: html2canvas / jspdf / jszip を入れた node_modules を INV_PDF_LIBDIR で指定（tests/e2e/README.md）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const fs = require('fs');

const LIBDIR = process.env.INV_PDF_LIBDIR || path.join(__dirname, '../../node_modules');
const LIBS = { 'html2canvas@1.4.1': 'html2canvas/dist/html2canvas.min.js', 'jspdf@2.5.1': 'jspdf/dist/jspdf.umd.min.js', 'jszip@3.10.1': 'jszip/dist/jszip.min.js' };

(async () => {
  const results = [];
  if (!fs.existsSync(path.join(LIBDIR, LIBS['html2canvas@1.4.1']))) {
    console.log('FAIL ライブラリがありません（INV_PDF_LIBDIR に html2canvas・jspdf・jszip を入れた node_modules を指定）: ' + LIBDIR);
    process.exit(1);
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const page = await browser.newContext({ viewport: { width: 1280, height: 900 } }).then(c => c.newPage());
  await page.route('**/rest/v1/**', rt => rt.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/auth/**', rt => rt.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.route('https://cdn.jsdelivr.net/npm/**', rt => {
    const k = Object.keys(LIBS).find(x => rt.request().url().includes(x));
    try { return rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(LIBDIR, LIBS[k])) }); }
    catch (e) { return rt.fulfill({ status: 404, body: 'not found' }); }
  });
  await page.addInitScript(() => { try { localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} });
  await page.goto('file://' + path.resolve(__dirname, '../../order-admin.html'));
  await page.waitForTimeout(700);

  // 架空の請求書。行数で高さを変える（14行＝A4 1枚を超えて縮める処理が動く／3行＝縮めない）
  const measure = (nLines) => page.evaluate(async (nLines) => {
    await invLoadPdfLibs();
    const lines = [];
    for (let i = 0; i < nLines; i++) lines.push({ name: `11/${i + 1}納品 イノシシロース`, qty: 1.25, unit: 'kg', price: 3518, amount: 4398, tax: 8 });
    const p = { type: '請求書', name: 'テスト精肉店', honorific: '様', address: '千葉県架空市1-2-3', subject: '2026年11月分', date: '2026-12-04', due: '2027-01-31',
      issuer: { issuer_name: '架空商事', postal: '000-0000', address: '架空県架空市', tel: '000-0000-0000', email: 'test@example.com', reg_number: 'T0000000000000' },
      bank: '架空銀行 本店 普通 0000000', lines };
    const html = invPrintHtml(p, 'INV-TEST-001', {});
    // html2canvas を包んで、描く直前の紙面の状態と描いた画像を受け取る
    const orig = window.html2canvas; let info = null;
    window.html2canvas = async (el, opts) => {
      const d = el.ownerDocument, w = d.defaultView;
      const nameEl = d.querySelector('.to .name');
      const rg = d.createRange(); rg.selectNodeContents(nameEl.firstChild);
      const sr = el.getBoundingClientRect(), tr = rg.getBoundingClientRect();
      const canvas = await orig(el, opts);
      const sc = canvas.width / sr.width;
      // 宛名の文字列の帯（上下は少し内側。下線を拾わない）で、濃い画素の右端を探す
      const y0 = Math.round((tr.top - sr.top + tr.height * 0.25) * sc), y1 = Math.round((tr.bottom - sr.top - tr.height * 0.25) * sc);
      const x0 = Math.round((tr.left - sr.left) * sc), xMax = Math.round(sr.width * 0.55 * sc);
      const ctx = canvas.getContext('2d'); const img = ctx.getImageData(x0, y0, xMax - x0, y1 - y0).data;
      let inkRight = -1; const W = xMax - x0;
      for (let y = 0; y < y1 - y0; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 4; if (img[k] < 110 && img[k + 1] < 110 && img[k + 2] < 110 && x > inkRight) inkRight = x; }
      info = { zoom: w.getComputedStyle(el).zoom, inlineZoom: el.style.zoom, textW: tr.width * sc, inkW: inkRight + 1, sheetH: sr.height };
      return canvas;
    };
    try { const blob = await invRenderPdfBlob(html); info.pdfBytes = blob.size; }
    finally { window.html2canvas = orig; }
    return info;
  }, nLines);

  const tall = await measure(14);
  results.push(['明細14行: PDF作成時は紙面を縮めない（zoom なし）', !tall.inlineZoom && (tall.zoom === '1' || tall.zoom === 'normal'), JSON.stringify({ zoom: tall.zoom, inline: tall.inlineZoom })]);
  results.push(['明細14行: 宛名のインクが文字の幅からはみ出さない（重なっていない）', tall.inkW > tall.textW * 0.8 && tall.inkW <= tall.textW * 1.06 + 6, `ink=${tall.inkW.toFixed(0)}px text=${tall.textW.toFixed(0)}px`]);
  results.push(['明細14行: PDF ができる', tall.pdfBytes > 10000, tall.pdfBytes]);
  const short = await measure(3);
  results.push(['明細3行: 宛名のインクが文字の幅どおり', short.inkW > short.textW * 0.8 && short.inkW <= short.textW * 1.06 + 6, `ink=${short.inkW.toFixed(0)}px text=${short.textW.toFixed(0)}px`]);

  // 印刷（ブラウザの印刷機能）のほうは、これまでどおり A4 1枚に縮める処理が動く
  const printZoom = await page.evaluate(async () => {
    const lines = []; for (let i = 0; i < 30; i++) lines.push({ name: `行${i}`, qty: 1, unit: 'kg', price: 1000, amount: 1000, tax: 8 });
    const html = invPrintHtml({ type: '請求書', name: 'テスト', date: '2026-12-04', issuer: {}, lines }, 'INV-TEST-002', {});
    const ifr = document.createElement('iframe'); ifr.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px'; document.body.appendChild(ifr);
    const d = ifr.contentDocument; d.open(); d.write(html); d.close();
    await new Promise(r => setTimeout(r, 300));
    const z = d.querySelector('.sheet').style.zoom; ifr.remove(); return z;
  });
  results.push(['印刷画面では長い請求書を縮める処理がそのまま動く', !!printZoom && Number(printZoom) < 1, printZoom]);

  let fail = 0;
  for (const [name, ok, detail] of results) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}  (${detail})`); if (!ok) fail++; }
  console.log(`${results.length - fail}/${results.length} passed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
