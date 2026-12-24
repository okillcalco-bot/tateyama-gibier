// 大きい紙（80×110mm・TM-C3500）の商品ラベル: 食品表示＋JANを1枚で刷る（2026-12-24）
//
//   ここで測ること（架空の商品・架空の事業者・架空のJAN）
//     1. 「小／大」を選べる。はじめは小。選んだ大きさは端末に覚える。納品の画面には出ない
//     2. 大で刷ると、名称・原材料名・内容量・賞味期限・保存方法・製造者・製造所・注意書き・JANが1枚に入る
//     3. 実寸80×110mm・はみ出さない・重ならない・本文7.5pt以上・識別マーク6mm以上
//     4. JANは基本寸法（左右の余白込み37.29mm以上・バー22.85mm）。読み戻すと同じ13桁
//     5. 表示の登録が無い商品・入りきらない商品は刷らずに、商品名つきで理由を出す
//     6. 「完成を記録」からも大で刷れる。小はこれまでどおり40×60mm
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const fs = require('fs');
const JSB = process.env.JSBARCODE_JS || path.join(process.env.INV_PDF_LIBDIR || '', 'jsbarcode/dist/JsBarcode.all.min.js');
const ZXJS = process.env.ZXING_JS || path.join(path.dirname(path.dirname(path.dirname(JSB))), '@zxing/library/umd/index.min.js');
const cd = b => String((10 - [...b].reduce((s, c, i) => s + (+c) * (i % 2 ? 3 : 1), 0) % 10) % 10);
const J = c => { const b = '457020341' + c; return b + cd(b); };
const RAW = '猪肉（テスト県産）、玉ねぎ、まいたけ、しょうゆ、酒、みりん、はちみつ、りんごペースト、豆板醤、コチュジャン、しょうが、一味、オイスターソース、にんにく、こしょう、白いりごま、ごま油、みそ（一部に小麦・ごま・大豆・豚肉・りんごを含む）';

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await browser.newContext();
  const errors = [], alerts = [], posts = [];
  const P = [ { id: 'pa', name: 'テスト味付け肉 甘辛 250g', stock_qty: 5, price: 1000 },
              { id: 'pb', name: 'テストスライス 300g', stock_qty: 5, price: 1500 },
              { id: 'pd', name: 'テスト長い表示 200g', stock_qty: 5, price: 1000 } ];
  const settings = {
    product_barcodes: { map: { pa: J('901'), pb: J('902'), pd: J('903') } },
    product_labels: { maker: { name: 'テスト合同会社', addr: 'テスト県テスト市本町1-1', tel: '000-0000-0000' },
      factory: { name: 'テスト工房', addr: 'テスト県テスト市二丁目2-2' },
      items: { pa: { title: 'テスト味付け肉（甘辛味）', kind: 'テスト味付け肉', raw: RAW, months: 6, extra: [['原産国', 'テスト国']] },
               pd: { title: 'テスト長い表示', kind: 'テスト', raw: RAW.repeat(5), months: 6 } } } };
  const setup = async page => {
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => { alerts.push(d.message()); d.accept(); });
    await page.route('https://cdn.jsdelivr.net/**', rt => /jsbarcode/.test(rt.request().url()) && fs.existsSync(JSB)
      ? rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(JSB, 'utf8') }) : rt.fulfill({ status: 404, body: '' }));
    await page.route('**/rest/v1/**', rt => {
      const url = decodeURIComponent(rt.request().url()); const m = rt.request().method();
      const R = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
      if (m === 'GET' && /\/retail_outlets\b/.test(url)) return R([{ id: 'o1', name: 'テスト道の駅' }]);
      if (m === 'GET' && /\/products\b/.test(url)) return R(P.map(x => ({ ...x, unit: '袋' })));
      if (m === 'GET' && /\/staff\b/.test(url)) return R([{ name: 'テスト職員' }]);
      if (m === 'GET' && /\/app_settings\b/.test(url)) { const k = (url.match(/key=eq\.([\w_]+)/) || [])[1]; return R(settings[k] ? [{ value: settings[k] }] : []); }
      if (m === 'POST' && /\/product_movements\b/.test(url)) { posts.push(rt.request().postDataJSON()); return R([{ id: 'm1' }]); }
      return R([{ id: 'x' }]);
    });
    await page.goto('file://' + path.resolve(__dirname, '../../outlet.html')); await page.waitForTimeout(500);
    await page.evaluate(() => { window.__printed = []; const _ap = Node.prototype.appendChild;
      Node.prototype.appendChild = function (c) { const r = _ap.call(this, c); if (c && c.id === 'sku-label-frame') { try { c.contentWindow.print = () => window.__printed.push(c.contentDocument.documentElement.outerHTML); } catch (e) {} } return r; }; });
  };
  let page = await ctx.newPage(); await setup(page);
  const results = []; const ck = (n, c, g) => results.push([n, c, g]);
  const printed = () => page.evaluate(() => window.__printed);
  const row = () => page.evaluate(() => ({ shown: getComputedStyle(document.getElementById('f-size-row')).display !== 'none', v: document.getElementById('f-size').value }));

  // 1) 選択欄
  await page.evaluate(() => pick('テスト道の駅')); await page.waitForTimeout(150);
  await page.evaluate(() => openForm('納品')); await page.waitForTimeout(200);
  const r0 = await row(); await page.evaluate(() => closeForm());
  await page.evaluate(() => pick('__center__')); await page.waitForTimeout(150);
  await page.evaluate(() => openForm('ラベル')); await page.waitForTimeout(250);
  const r1 = await row();
  ck('1) 納品では出ない・ラベル印刷では出て、はじめは小', !r0.shown && r1.shown && r1.v === 'small', JSON.stringify([r0, r1]));
  await page.selectOption('#f-size', 'large');

  // 2) 大で刷る
  await page.fill('.f-qty[data-pid="pa"]', '2'); await page.evaluate(() => saveForm()); await page.waitForTimeout(600);
  const html = (await printed())[0] || '';
  ck('2) 選んだ枚数が大きい紙で刷られる', (html.match(/class="lb full lg"/g) || []).length === 2 && html.includes('size: 80mm 110mm'), String((html.match(/class="lb full lg"/g) || []).length));
  ck('2) 表示の項目がすべて入る', ['テスト味付け肉（甘辛味）', '名称', '原材料名', 'りんごを含む', '内容量', '250g', '賞味期限', '保存方法', '−18℃以下', '製造者', 'テスト合同会社', 'テスト県テスト市本町1-1', 'TEL 000-0000-0000', '製造所', 'テスト工房', '原産国', 'テスト国', '中心まで十分加熱してください', J('901'), 'プラ'].every(t => html.includes(t)), '');

  // 3) 実寸・4) 読み戻し
  const zctx = await browser.newContext({ deviceScaleFactor: 2 }); const zp = await zctx.newPage();
  await zp.setContent(html.replace(/<html[^>]*>/, '<html>')); await zp.waitForTimeout(200);
  const g = await zp.evaluate(() => { const mm = v => v / (96 / 25.4); const l = document.querySelector('.lb.lg'); const r = l.getBoundingClientRect();
    const b = s => { const e = l.querySelector(s).getBoundingClientRect(); return { t: mm(e.top - r.top), b: mm(e.bottom - r.top), l: mm(e.left - r.left), r: mm(e.right - r.left) }; };
    const minPt = Math.min(...[...l.querySelectorAll('th, td, .note, .t')].map(e => parseFloat(getComputedStyle(e).fontSize) * 0.75));
    return { w: mm(r.width), h: mm(r.height), over: l.scrollHeight > l.clientHeight + 1 || l.scrollWidth > l.clientWidth + 1, t: b('.t'), tb: b('.tb'), note: b('.note'), pm: b('.pm svg'), svg: b('.bc svg'), code: b('.bct'), minPt }; });
  ck('3) 80×110mm・はみ出しなし', Math.abs(g.w - 80) < .5 && Math.abs(g.h - 110) < .5 && !g.over, JSON.stringify(g));
  ck('3) 商品名→表→注意書き→バーコード→番号の順で重ならず、余白3mmの内側', g.t.b <= g.tb.t + .1 && g.tb.b <= g.note.t + .1 && g.note.b <= g.svg.t + .1 && g.svg.b <= g.code.t + .3 && g.code.b <= 107.2 && g.svg.r <= 77.2 && g.pm.l >= 2.8 && g.pm.r <= g.svg.l, JSON.stringify(g));
  ck('3) 本文7.5pt以上・識別マーク6mm以上', g.minPt >= 7.49 && g.pm.b - g.pm.t >= 6 && g.pm.r - g.pm.l >= 6, JSON.stringify([g.minPt, g.pm]));
  ck('4) JANは基本寸法（余白込み37.29mm以上・バー22.85mm）', g.svg.r - g.svg.l >= 37.29 && Math.abs(g.svg.b - g.svg.t - 22.85) < .2, JSON.stringify(g.svg));
  if (fs.existsSync(ZXJS)) {
    await zp.addScriptTag({ content: fs.readFileSync(ZXJS, 'utf8') });
    const shot = await zp.locator('.lb.lg .bc').first().screenshot();
    const dec = await zp.evaluate(async b64 => { try { return (await new ZXing.BrowserMultiFormatReader().decodeFromImageUrl('data:image/png;base64,' + b64)).getText(); } catch (e) { return 'ERR ' + e; } }, shot.toString('base64'));
    ck('4) 読み戻すと同じ13桁', dec === J('901'), dec);
  } else ck('4) ZXingが無いので未実行', false, ZXJS);
  const pdf = await zp.pdf({ preferCSSPageSize: true });
  ck('3) 2枚を印刷すると用紙も2枚（白紙が混ざらない）', (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length === 2, '');

  // 5) 刷らずに止める
  const stop = async (pid, re) => { const n0 = (await printed()).length, a0 = alerts.length;
    await page.evaluate(() => openForm('ラベル')); await page.waitForTimeout(250); await page.fill(`.f-qty[data-pid="${pid}"]`, '1');
    await page.evaluate(() => saveForm()); await page.waitForTimeout(500);
    return (await printed()).length === n0 && alerts.slice(a0).some(a => re.test(a)); };
  ck('5) 表示の登録が無い商品は大で刷らず、理由を出す', await stop('pb', /登録されていない.*テストスライス/), JSON.stringify(alerts));
  ck('5) 入りきらない商品は刷らず、紙の大きさと商品名を出す', await stop('pd', /80×110mmに入りきりません.*テスト長い表示/), JSON.stringify(alerts));

  // 6) 完成を記録・覚えた大きさ・小に戻す
  await page.close(); page = await ctx.newPage(); await setup(page);
  await page.evaluate(() => pick('__center__')); await page.waitForTimeout(150);
  await page.evaluate(() => openForm('完成')); await page.waitForTimeout(300);
  const r2 = await row(); ck('1) 開き直しても大を覚えている', r2.shown && r2.v === 'large', JSON.stringify(r2));
  await page.selectOption('#f-staff', 'テスト職員'); await page.fill('.f-qty[data-pid="pa"]', '3');
  await page.evaluate(() => saveForm()); await page.waitForTimeout(900);
  const h2 = (await printed())[0] || '';
  ck('6) 完成を記録すると、大で3枚刷られる', posts.length >= 1 && (h2.match(/class="lb full lg"/g) || []).length === 3, `${posts.length}/${(h2.match(/class="lb full lg"/g) || []).length}`);
  await page.evaluate(() => openForm('ラベル')); await page.waitForTimeout(250); await page.selectOption('#f-size', 'small');
  await page.fill('.f-qty[data-pid="pa"]', '1'); await page.evaluate(() => saveForm()); await page.waitForTimeout(500);
  const h3 = (await printed()).pop() || '';
  ck('6) 小はこれまでどおり40×60mm', h3.includes('size: 40mm 60mm') && !h3.includes('lb full lg'), '');
  ck('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  let pass = 0; results.forEach(([n, c, gg]) => { console.log((c ? '✅' : '❌') + ' ' + n + (c ? '' : '  → ' + gg)); if (c) pass++; });
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})();
