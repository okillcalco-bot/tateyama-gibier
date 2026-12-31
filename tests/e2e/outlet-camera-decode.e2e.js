// 道の駅納品のカメラ: 本物の読み取り部品（ZXing）に、疑似カメラでラベルの画像を見せて読めるか（2026-12-25・#473）
//
//   きっかけ
//     実際のラベルには袋のQRと商品のJANが並んでいる。全部の種類を探す設定だと JAN を先に拾い、
//     「袋のQRを映してください」が出続けて袋を1つも数えられなかった（読み取りを差し替えたテストでは気づけなかった）。
//   ここで測ること（番号・商品は架空）
//     1. 袋モード: QRだけ／QRとJANが並んでいても、袋の番号を読んで1袋と数える。映し続けても増えない
//     2. 商品モード: JANだけ／並んでいても、JANを1回だけ読んで止まる（+1）
//     3. 合わないラベルを映し続けたら、5秒でどうすればよいかを出す（黙って待たせない）
//   読み取り部品は INV_PDF_LIBDIR（jsbarcode と @zxing/library を入れた node_modules）から読む。無ければ失敗にする（未実行を合格にしない）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const root = path.resolve(__dirname, '../..'), LIB = process.env.INV_PDF_LIBDIR || '';
const ZX = path.join(LIB, '@zxing/library/umd/index.min.js'), JSB = path.join(LIB, 'jsbarcode/dist/JsBarcode.all.min.js');
if (!fs.existsSync(ZX) || !fs.existsSync(JSB)) { console.log('❌ 読み取り部品が無いので未実行（INV_PDF_LIBDIR に jsbarcode と @zxing/library）\n\n0/1 passed'); process.exit(1); }
const exe = process.env.CHROME || '/opt/pw-browsers/chromium', JAN = '4900000000009', BAG = '10000783';
const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-'));
  // ── ラベルの画像 → 疑似カメラの動画（Y4M） ──
  const b0 = await chromium.launch({ executablePath: exe }); const p0 = await b0.newPage({ viewport: { width: 640, height: 480 } });
  await p0.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await p0.goto('file://' + path.join(root, 'order.html'));
  const qr = await p0.evaluate(c => makeQRSVG('https://tateyama-gibier.vercel.app/s.html?c=' + c, 40), BAG);
  const videos = {};
  for (const [name, q, j] of [['QRだけ', 1, 0], ['JANだけ', 0, 1], ['QRとJANが並ぶ', 1, 1]]) {
    await p0.setContent(`<body style="margin:0;background:#ddd"><div style="position:absolute;left:60px;top:60px;width:520px;height:360px;background:#fff;display:flex;align-items:center;justify-content:space-around;filter:blur(.7px)">${q ? `<div id="q">${qr}</div>` : ''}${j ? '<svg id="j"></svg>' : ''}</div></body>`);
    if (q) await p0.evaluate(() => { document.querySelector('#q svg').style.cssText = 'width:200px;height:200px'; });
    if (j) { await p0.addScriptTag({ content: fs.readFileSync(JSB, 'utf8') }); await p0.evaluate(c => JsBarcode('#j', c, { format: 'EAN13', width: 2, height: 120 }), JAN); }
    const png = (await p0.screenshot()).toString('base64');
    const y = Buffer.from(await p0.evaluate(async src => { const im = new Image(); im.src = 'data:image/png;base64,' + src; await im.decode(); const c = document.createElement('canvas'); c.width = 640; c.height = 480; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, 640, 480).data; let s = ''; for (let i = 0; i < d.length; i += 4) s += String.fromCharCode(Math.round(.299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2])); return btoa(s); }, png), 'base64');
    const frame = Buffer.concat([Buffer.from('FRAME\n'), y, Buffer.alloc(320 * 240 * 2, 128)]);
    videos[name] = path.join(dir, Object.keys(videos).length + '.y4m');
    fs.writeFileSync(videos[name], Buffer.concat([Buffer.from('YUV4MPEG2 W640 H480 F10:1 Ip A1:1 C420jpeg\n'), frame, frame]));
  }
  await b0.close();
  // ── 納品の画面で読む ──
  const run = async (img, sku, wait) => {
    const b = await chromium.launch({ executablePath: exe, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + videos[img]] });
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, permissions: ['camera'] }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    await p.route('**/*', r => {
      const u = decodeURIComponent(r.request().url()), J = x => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
      const lib = (u.match(/\/(product-label|retail-bags|label-mismatch|outlet-stock-ask)\.js/) || [])[1]; if (lib) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(root, lib + '.js'), 'utf8') });
      if (u.startsWith('http://localhost')) return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(root, 'outlet.html'), 'utf8') });
      if (/zxing/.test(u)) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(ZX, 'utf8') });
      if (/jsbarcode/.test(u)) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(JSB, 'utf8') });
      if (/\/products\?/.test(u)) return J([{ id: 'p1', name: '架空ミンチ 250g', stock_qty: 20, category: '小売' }]);
      if (/\/retail_outlets/.test(u)) return J([{ name: '架空の駅' }]);
      if (/\/inventory\?/.test(u) && u.includes(BAG)) return J([{ id: 'inv1', scan_code: BAG, ident_code: 'X-1', status: '在庫', part_name: 'ミンチ', process_type: '架空ミンチ 250g', weight_kg: 0.25, tier: 3 }]);
      return J([]);
    });
    await p.goto('http://localhost/outlet.html'); await p.waitForTimeout(400);
    await p.evaluate(async () => { current = '架空の駅'; await load(); document.getElementById('outlet-area').style.display = 'block'; await openForm('納品'); window.__h = []; const o = scanHandle; scanHandle = async c => { __h.push(c); return o(c); }; });
    await p.evaluate(s => scanCamToggle(s), sku);
    const t0 = Date.now(); while (Date.now() - t0 < 12000 && !(await p.evaluate(() => __h.length))) { if (wait && Date.now() - t0 > wait) break; await p.waitForTimeout(150); }
    if (!wait) await p.waitForTimeout(3200);   // 映し続ける
    const r = await p.evaluate(() => ({ codes: __h, packs: scanPacks.length, qty: document.querySelector('.f-qty').value, cam: !!scanCam, list: document.getElementById('scan-list').innerText.replace(/\s+/g, ' ') }));
    await b.close(); return Object.assign(r, { errs });
  };
  const [a, c, d, e, f, g] = await Promise.all([run('QRだけ', false), run('QRとJANが並ぶ', false), run('JANだけ', true), run('QRとJANが並ぶ', true), run('JANだけ', false, 7000), run('QRだけ', true, 7000)]);
  T('1. 袋モード: QRだけのラベルで1袋', a.codes[0] === BAG && a.packs === 1 && a.qty === '1', JSON.stringify(a));
  T('1. 袋モード: QRとJANが並んでいても、袋の番号を読んで1袋（映し続けても増えない・JANの警告を出さない）', c.codes.length >= 1 && c.codes.every(x => x === BAG) && c.packs === 1 && c.qty === '1' && !/商品コード/.test(c.list), JSON.stringify(c));
  T('2. 商品モード: JANを1回だけ読んで止まる', d.codes.join() === JAN && !d.cam, JSON.stringify(d));
  T('2. 商品モード: QRとJANが並んでいても、JANを1回だけ読む', e.codes.join() === JAN && !e.cam, JSON.stringify(e));
  T('3. 袋モードでJANだけを映し続けたら、数えずに、次にすることを出す', f.codes.length === 0 && f.packs === 0 && /QRの無い袋は「商品バーコードで＋1」/.test(f.list), JSON.stringify(f));
  T('3. 商品モードでQRだけを映し続けたら、数えずに、次にすることを出す', g.codes.length === 0 && /商品バーコードを読めていません/.test(g.list), JSON.stringify(g));
  T('ページエラーなし', [a, c, d, e, f, g].every(x => !x.errs.length), [a, c, d, e, f, g].flatMap(x => x.errs).join(' / '));
  fs.rmSync(dir, { recursive: true, force: true });
  let pass = 0; for (const [n, ok, got] of results) { console.log((ok ? '✅ ' : '❌ ') + n + (!ok && got ? '  → ' + got.slice(0, 400) : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
