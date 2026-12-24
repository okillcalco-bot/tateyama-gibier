// 惣菜・小売ライン（deli-line.html）: 1袋ずつ量って登録し、個体までつながった袋とラベルができること（2026-12-25）
//
//   ここで測ること（商品・個体・作業者・JANはすべて架空。はかりはシリアル通信の偽物）
//     1. スキャナ（キーボード）だけで商品と原料が入る。QRのURL・記号が化けたURL・8桁・JAN
//     2. 使えない原料は止める（加工済・出荷済・獣種違い・検査結果なし・二重）
//     3. はかり: 通信の速さを自動で探す。揺れているあいだ・軽い袋・載せたままの2回目は登録できない
//     4. 登録で、原料→加工済、線（個体→まとまり→袋）、完成の記録、店頭在庫＋1、BASEへの反映
//     5. ラベル: 80×110mm・はみ出さない・JANと袋のQRが読み戻せる
//     6. 通信が切れても、袋が2件にならない。続きの記録は赤い帯に残り、送り直せて、二重に足さない
//     7. 取り消すと在庫も店頭在庫も戻る。全部取り消したら原料も戻せる
//     8. スキャナの Enter で、直前に押したボタンがもう一度押されない
//    10. 区分（TGC・アルコ惣菜・アルコ食肉製品）: 商品が区分ごとに並び、同じ袋を区分をまたいで使えない。区分の無い商品は作れない
//    11. アルコの商品にあけた原料は、スタートメンバー価格でTGCからアルコへ売った記録がつく（注文・明細・出荷・合計）。取り消しで0円に戻る。TGCの商品では売らない
//    12. ラベルの産地: 館山市だけ→千葉県館山市産、南房総市だけ→千葉県南房総市産、両方→千葉県産。混ぜる前に聞く。開き直して刷り直しても同じ
//     9. 1280×800 で「登録」まで見える。スマホ幅でも横にはみ出さない
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path'), fs = require('fs');
const JSB = process.env.JSBARCODE_JS || path.join(process.env.INV_PDF_LIBDIR || '', 'jsbarcode/dist/JsBarcode.all.min.js');
const ZXJS = process.env.ZXING_JS || path.join(path.dirname(path.dirname(path.dirname(JSB))), '@zxing/library/umd/index.min.js');
const cd = b => String((10 - [...b].reduce((s, c, i) => s + (+c) * (i % 2 ? 3 : 1), 0) % 10) % 10);
const J = c => { const b = '457020341' + c; return b + cd(b); };
const RAW = '猪肉（千葉県館山産）、玉ねぎ、まいたけ、しょうゆ、酒、みりん、はちみつ、りんごペースト、豆板醤、コチュジャン、しょうが、一味、オイスターソース（一部に小麦・大豆・りんごを含む）';
const SHOT = process.env.SHOT_DIR;

function db() {
  const lab = (n, city, rad) => ({ label_id: 'TGC-99-T' + n, species: 'イノシシ', capture_city: city, radiation_result: rad, deleted_at: null });
  const inv = (id, code, o) => ({ id, ident_code: 'TGC-99-X-' + id, scan_code: code, part_name: 'モモ', process_type: 'モモ', weight: 2.5, weight_kg: 2.5, species: 'イノシシ', individual_id: 'TGC-99-T001', individual_code: 'TGC-99-T001', grade: '上', status: '在庫', tier: 2, deleted_at: null, ...o });
  return {
    products: [{ id: 'pa', name: 'テスト味付け肉 甘辛 250g', stock_qty: 5, base_item_id: '77', category: '小売', deleted_at: null }, { id: 'pb', name: 'テスト味付け肉 甘辛 120g', stock_qty: null, base_item_id: null, category: '小売', deleted_at: null },
      { id: 'pc', name: 'テスト表示なし 100g', stock_qty: 0, category: '小売', deleted_at: null }, { id: 'pd', name: '味付けミンチ 山さんが 210g', stock_qty: 0, category: '小売', deleted_at: null }, { id: 'pe', name: 'テスト区分なし 100g', stock_qty: 0, category: '小売', deleted_at: null }],
    app_settings: [{ key: 'product_barcodes', value: { map: { pa: J('901'), pb: J('902'), pc: J('903'), pd: J('904'), pe: J('905') } } },
      { key: 'product_labels', value: { maker: { name: 'テスト合同会社', addr: 'テスト県テスト市本町1-1', tel: '000-0000-0000' }, factory: { name: 'テスト工房', addr: 'テスト県テスト市二丁目2-2' },
        items: { pa: { title: 'テスト味付け肉（甘辛味）', kind: '味付け肉', raw: RAW, amount: '250g', months: 6, line: 'tgc' }, pb: { title: 'テスト味付け肉（甘辛味）', kind: '味付け肉', raw: RAW, months: 6, line: 'tgc' },
          pd: { title: '山さんが', kind: '惣菜半製品', raw: RAW, months: 6 }, pe: { title: 'テスト', kind: 'テスト', raw: RAW, months: 6 } } } }],
    staff: [{ name: 'テスト作業者', is_active: true, deleted_at: null }],
    individuals: [lab('001', '館山市', '検出下限値以下'), lab('002', '南房総市', '検出下限値以下'), lab('003', '館山市', null), lab('004', '館山市', '検出下限値以下')],
    inventory: [inv('m1', '20000001'), inv('m2', '20000002', { individual_id: 'TGC-99-T002', individual_code: 'TGC-99-T002' }), inv('m3', '20000003', { individual_id: 'TGC-99-T003', individual_code: 'TGC-99-T003' }),
      inv('m4', '20000004', { status: '加工済' }), inv('m5', '20000005', { status: '出荷済' }), inv('m6', '20000006', { species: 'シカ', individual_id: null, individual_code: 'TGC-99-S001' }),
      inv('m7', '20000007', { individual_id: null, individual_code: 'TGC-MIB-1', part_name: 'ミンチ肉（粗挽き）', tier: 3 })],
    processing_log: [{ parent_ident_code: 'a', child_ident_code: 'TGC-MIB-1', individual_id: 'TGC-99-T001' }, { parent_ident_code: 'b', child_ident_code: 'TGC-MIB-1', individual_id: 'TGC-99-T004' }],
    orders: [], order_items: [], shipments: [], documents: [], document_orders: [], customers: [{ id: 'c-alco', name: 'アルコ' }],
    price_master: [{ species: 'イノシシ', part_name: 'モモ', grade: '上', price_standard: 3000, price_startmember: 2800 }, { species: 'イノシシ', part_name: 'モモ', grade: '並', price_standard: 2600, price_startmember: 2100 },
      { species: 'イノシシ', part_name: 'ミンチ肉', grade: '並', price_standard: 2500, price_startmember: 1800 }],
    product_movements: [], baseCalls: [], seq: 30000000,
  };
}
// PostgREST のごく一部（eq / is / not.is / like / in / order / limit）
function rest(D, req, net) {
  const u = new URL(req.url()), t = u.pathname.split('/rest/v1/')[1], m = req.method();
  if (t === 'rpc/staff_lookup_customer_id') return (D.customers.find(c => c.name === req.postDataJSON().p_name) || {}).id || null;
  if (t.startsWith('rpc/')) { D.baseCalls.push(req.postDataJSON()); return net.baseNg ? { error: 'not_connected' } : { ok: true }; }
  const conds = [...u.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset'].includes(k));
  const ok = r => conds.every(([k, v]) => { const x = r[k] === undefined ? null : r[k];
    if (v.startsWith('eq.')) return String(x) === v.slice(3);
    if (v === 'is.null') return x == null; if (v === 'not.is.null') return x != null;
    if (v.startsWith('like.')) return new RegExp('^' + v.slice(5).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(String(x));
    if (v.startsWith('in.')) return v.slice(4, -1).split(',').map(s => s.replace(/"/g, '')).includes(String(x));
    throw new Error('テストの偽DBが知らない条件: ' + k + '=' + v); });
  if (m === 'GET') { let r = D[t].filter(ok); const o = u.searchParams.get('order'); if (o) { const [c, d] = o.split('.'); r = [...r].sort((a, b) => (a[c] > b[c] ? 1 : -1) * (d === 'desc' ? -1 : 1)); }
    return r.slice(0, Number(u.searchParams.get('limit') || 1000)); }
  if (m === 'POST') { const rows = [].concat(req.postDataJSON()).map(r => ({ id: 'n' + (++D.seq), created_at: new Date().toISOString(), deleted_at: null, ...r, ...(t === 'inventory' ? { scan_code: String(++D.seq) } : {}) }));
    if (t === 'orders' && rows.some(r => D.orders.some(x => x.order_code === r.order_code))) return { __s: 409, code: '23505', message: 'duplicate key' };
    if (t === 'inventory' && rows.some(r => D.inventory.some(x => x.ident_code === r.ident_code))) return { __s: 409, code: '23505', message: 'duplicate key' };
    D[t].push(...rows); return rows; }
  if (m === 'PATCH') { const r = D[t].filter(ok); r.forEach(x => Object.assign(x, req.postDataJSON())); return r; }
}

const results = [];
const report = extra => { let ok = 0; results.forEach(([n, c, g]) => { console.log((c ? '✅' : '❌') + ' ' + n + (c ? '' : '  → ' + String(g).slice(0, 700))); if (c) ok++; });
  if (extra) console.log('❌ 途中で止まった: ' + extra); console.log(`\n${ok}/${results.length} passed`); process.exit(ok === results.length && !extra ? 0 : 1); };
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ck = (n, c, g) => results.push([n, !!c, typeof g === 'string' ? g : JSON.stringify(g)]);
  const errors = [];
  const open = async (D, net, o = {}) => {
    const ctx = await browser.newContext({ viewport: o.vp || { width: 1280, height: 800 } }); const page = await ctx.newPage(); page.setDefaultTimeout(4000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ serial, baudOk }) => {
      try { localStorage.setItem('deli_operator', 'テスト作業者'); } catch (_) {}
      if (!serial) { try { delete Navigator.prototype.serial; } catch (_) {} return; }
      // はかりの偽物。baudOk のときだけ読める行を返す。Q を受けたら今の重さを返す
      const S = window.__scale = { g: 0, st: 'ST', opened: [], port: null, dead: false };
      const mk = () => { let ctl, baud = 0;
        const port = { readable: null, writable: null,
          async open(op) { baud = op.baudRate; S.opened.push(baud); port.readable = new ReadableStream({ start(c) { ctl = c; }, cancel() { ctl = null; } });
            port.writable = new WritableStream({ write(b) { if (S.dead || !ctl) return; const q = new TextDecoder().decode(b); if (q !== 'Q\r\n') return;
              const s = baud === baudOk ? `${S.st},${S.g < 0 ? '-' : '+'}${Math.abs(S.g).toFixed(0).padStart(7, '0')}  g\r\n` : '\u0007\u0015\u0003x';
              const e = new TextEncoder().encode(s); ctl.enqueue(e.slice(0, 5)); ctl.enqueue(e.slice(5)); } }); },
          async close() { port.readable = port.writable = null; } };
        S.unplug = () => { try { ctl.error(new Error('gone')); } catch (_) {} ctl = null; }; return port; };
      S.port = mk();
      Object.defineProperty(Navigator.prototype, 'serial', { configurable: true, get: () => ({ requestPort: async () => S.port, getPorts: async () => [], addEventListener() {} }) });
    }, { serial: o.serial !== false, baudOk: o.baud || 9600 });
    await page.route('**/*', async rt => {
      const url = rt.request().url();
      if (url.startsWith('file:')) return rt.continue();
      if (/jsbarcode/.test(url)) return rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(JSB, 'utf8') });
      if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, body: '' });
      const key = `${rt.request().method()} ${url.split('/rest/v1/')[1].split('?')[0]}`;
      net.log.push(key);
      if (net.fail && net.fail.test(key)) return rt.abort();
      if (net.once && net.once.test(key)) { net.once = null; return rt.abort(); }   // 1回だけ失敗
      if (net.lost && net.lost.test(key)) { net.lost = null; rest(D, rt.request(), net); return rt.abort(); }   // 届いたのに返事だけ失われた
      const r = rest(D, rt.request(), net);
      return rt.fulfill({ status: r && r.__s || 200, contentType: 'application/json', body: JSON.stringify(r) });
    });
    await page.goto('file://' + path.resolve(__dirname, '../../deli-line.html')); await page.waitForTimeout(400);
    await page.evaluate(() => { window.__printed = []; const ap = Node.prototype.appendChild;
      Node.prototype.appendChild = function (c) { const r = ap.call(this, c); if (c && c.id === 'sku-label-frame') c.contentWindow.print = () => window.__printed.push(c.contentDocument.documentElement.outerHTML); return r; }; });
    return page;
  };
  const say = p => p.$eval('#say', e => e.className + '|' + e.textContent);
  const scan = async (p, code, end = 'Enter') => { await p.keyboard.type(code); await p.keyboard.press(end); await p.waitForTimeout(180); };
  const put = async (p, g, s = 'ST') => { await p.evaluate(([g, s]) => { window.__scale.g = g; window.__scale.st = s; }, [g, s]); await p.waitForTimeout(950); };
  const go = p => p.$eval('#go', e => ({ off: e.disabled, j: document.getElementById('w-judge').textContent, w: document.getElementById('w-now').innerText.replace(/\s+/g, '') }));
  const pick = async (p, v) => { await p.click(`dialog[open] .btn:has-text("${v}")`); await p.waitForTimeout(250); };

  // ── 1. 読み取り
  let D = db(), net = { log: [] }, p = await open(D, net);
  ck('1) 表示の登録がある商品だけを選べる', JSON.stringify(await p.$$eval('.pbtn', b => b.map(x => x.textContent))) === JSON.stringify(['テスト味付け肉 甘辛 120g', 'テスト味付け肉 甘辛 250g', '味付けミンチ 山さんが 210g']), await p.textContent('#prod'));
  ck('10) 商品が区分ごとに並ぶ（「味付けミンチ 山さんが」はアルコの惣菜）', /TGC（味付け肉）.*甘辛 120g.*甘辛 250g.*アルコ（惣菜）.*山さんが/s.test(await p.textContent('#prod')), await p.textContent('#prod'));
  await scan(p, J('905')); ck('10) 区分の決まっていない商品は作れない', /ng\|.*どれか決まっていない/.test(await say(p)), await say(p));
  await scan(p, J('901')); ck('1) JANを読むと商品が決まる', /ok\|商品: テスト味付け肉 甘辛 250g/.test(await say(p)), await say(p));
  await scan(p, J('903')); ck('1) 表示の登録が無い商品は理由を出す', /ng\|.*登録されていない/.test(await say(p)), await say(p));
  await scan(p, '4900000000000'); ck('1) 知らないJANは理由を出す', /ng\|.*登録のない商品/.test(await say(p)), await say(p));
  await scan(p, 'https://tateyama-gibier.vercel.app/s.html?c=20000001'); ck('1) 袋のQR（URL）で原料が入る', /ok\|原料: モモ 2\.50kg（T001）/.test(await say(p)), await say(p));
  await scan(p, 'https+--tateyama/gibier.vercel.app-s.html_c^20000007', 'Tab'); ck('1) キー配列の違いで記号が化けたURLでも入る（末尾がTabでも）。混ざった袋は個体が全部出る', /ok\|原料: ミンチ肉（粗挽き） 2\.50kg（T001・T004）/.test(await say(p)), await say(p));
  // ── 2. 使えない原料
  for (const [c, re, n] of [['20000001', /もう原料に入って/, '二重'], ['20000004', /もう加工に使った袋/, '加工済'], ['20000005', /「出荷済」.*事務所へ/, '出荷済'], ['20000003', /検査の結果がまだ/, '検査結果なし'], ['20000006', /原材料は「猪」ですが、この袋はシカです/, '獣種ちがい'], ['29999999', /在庫表にない/, '無い番号']]) {
    await scan(p, c); const s = await say(p); ck(`2) ${n}は止めて理由を出す`, s.startsWith('ng|') && re.test(s) && (await p.$$('.mat')).length === 2, s); }
  // ── 3. はかり
  const g0 = await go(p); ck('3) はかりが無いうちは登録できない', g0.off && /はかりをつなぐか/.test(g0.j), g0);
  await p.click('#scale-btn'); await p.waitForTimeout(3600);
  ck('3) 通信の速さを自動で見つけてつながる', /はかりにつながりました/.test(await say(p)) && JSON.stringify(await p.evaluate(() => window.__scale.opened)) === '[2400,9600]', await p.evaluate(() => window.__scale.opened));
  await put(p, 0); ck('3) 何も載っていない', (await go(p)).off && /載せてください/.test((await go(p)).j), await go(p));
  await put(p, 252, 'US'); { const s = await go(p); ck('3) 揺れているあいだは登録できない', s.off && /落ち着く/.test(s.j) && s.w === '252g', s); }
  await put(p, 244); { const s = await go(p); ck('3) 244gは不足で登録できない（250gの差は5gまで）', s.off && /あと 6g 足りません/.test(s.j), s); }
  await put(p, 246); { const s = await go(p); ck('3) 246gは認められた差の中（登録できる）', !s.off && /4g 軽め/.test(s.j), s); }
  await put(p, 520); { const s = await go(p); ck('3) 2袋ぶんの重さは止める', s.off && /重すぎます/.test(s.j), s); }
  await put(p, 253); { const s = await go(p); ck('3) 253gは登録できる', !s.off && /ちょうどよい/.test(s.j), s); }
  if (SHOT) await p.screenshot({ path: SHOT + '/deli-ready.png' });
  // ── 4. 登録
  await p.click('#go'); await p.waitForTimeout(900);
  const packs = () => D.inventory.filter(x => /^TGC-DL-/.test(x.ident_code) && !x.deleted_at);
  const k = packs()[0] || {}; const batch = k.individual_code;
  ck('4) 袋が1件でき、実際の重さ・商品名・まとまりの番号が入る', packs().length === 1 && k.weight_kg === .253 && k.part_name === 'テスト味付け肉 甘辛 250g' && k.tier === 3 && k.status === '在庫' && k.individual_id === null && /^TGC-DLB-\d{8}-001$/.test(batch) && /^TGC-DL-\d{8}-001$/.test(k.ident_code) && k.grade === '上' && k.processed_by === 'テスト作業者', k);
  ck('11) TGCの商品では、アルコへ売った記録をつけない', D.orders.length === 0 && D.order_items.length === 0, D.orders);
  ck('4) 原料は2袋とも加工済', ['m1', 'm7'].every(i => D.inventory.find(x => x.id === i).status === '加工済'), D.inventory.slice(0, 7).map(x => x.status));
  const L = D.processing_log.filter(x => x.child_ident_code === batch);
  ck('4) 線: 原料→まとまりに、全部の個体が入る（物語ページの引き方で2頭）', [...new Set(L.map(x => x.individual_id).filter(Boolean))].sort().join() === 'TGC-99-T001,TGC-99-T004', L);
  ck('4) 線: 原料の重さは袋につき1回だけ（合計5.0kg）', L.reduce((s, x) => s + (x.weight || 0), 0) === 5, L.map(x => x.weight));
  ck('4) 線: まとまり→袋', D.processing_log.some(x => x.parent_ident_code === batch && x.child_ident_code === k.ident_code && x.result_weight_kg === .253), '');
  const mv = D.product_movements;
  ck('4) 完成の記録（センター・原料の重さ入り）と店頭在庫＋1', mv.length === 1 && mv[0].movement_type === '完成' && mv[0].qty === 1 && mv[0].destination === 'センター' && /TGC（味付け肉） 原料 イノシシ肉 5\.00kg/.test(mv[0].note) && mv[0].note.includes(batch) && D.products[0].stock_qty === 6, [mv, D.products[0].stock_qty]);
  ck('4) BASEにも新しい数を送る', D.baseCalls.length === 1 && D.baseCalls[0].p_stock === 6 && D.baseCalls[0].p_item_id === '77', D.baseCalls);
  // 載せたまま2回目
  { const s = await go(p); ck('3) 同じ袋を載せたままでは2回登録できない', s.off && /次の袋に載せかえて/.test(s.j), s); }
  // ── 8. スキャナの Enter
  await put(p, 0); await put(p, 251); await p.click('#go'); await p.waitForTimeout(700); await put(p, 0); await put(p, 255);
  const n8 = packs().length; await scan(p, '20000004'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  ck('8) 登録を押したあとに読んでも、Enterで勝手に登録されない', packs().length === n8 && n8 === 2, [n8, packs().length]);
  ck('8) ラベルを刷ったすぐあとでも、次の読み取りが届く', /20000004.*もう加工に使った袋/.test(await say(p)), await say(p));
  ck('4) 2袋目は同じまとまり。完成の記録は行を増やさず数だけ2に、店頭在庫は7', packs()[1].individual_code === batch && mv.length === 1 && mv[0].qty === 2 && D.products[0].stock_qty === 7 && D.baseCalls.slice(-1)[0].p_stock === 7, [mv, D.products[0]]);
  ck('4) 画面に今日の袋が出る', (await p.$$('.pk')).length === 2 && /2袋/.test(await p.textContent('#cnt')), await p.textContent('#packs'));

  // ── 5. ラベル
  const html = (await p.evaluate(() => window.__printed))[0] || '';
  { const z = await (await browser.newContext({ deviceScaleFactor: 3 })).newPage(); await z.setContent(html.replace(/<html[^>]*>/, '<html>')); await z.waitForTimeout(200);
    const g = await z.evaluate(() => { const mm = v => v / (96 / 25.4), l = document.querySelector('.lb.lg'), r = l.getBoundingClientRect(), b = s => { const e = l.querySelector(s).getBoundingClientRect(); return { l: mm(e.left - r.left), r: mm(e.right - r.left), t: mm(e.top - r.top), b: mm(e.bottom - r.top) }; };
      return { n: document.querySelectorAll('.lb').length, w: mm(r.width), h: mm(r.height), over: l.scrollHeight > l.clientHeight + 1 || l.scrollWidth > l.clientWidth + 1, pm: b('.pm svg'), qr: b('.qr svg'), qrb: b('.qr'), note: b('.note'), svg: b('.fb .bc svg'), pt: parseFloat(getComputedStyle(l.querySelector('.qr .c')).fontSize) * .75 }; });
    ck('5) 1枚・80×110mm・はみ出しなし', g.n === 1 && Math.abs(g.w - 80) < .5 && Math.abs(g.h - 110) < .5 && !g.over, g);
    ck('5) 識別マーク→QR→JANが横に並び、重ならない。QRは余白込み20mm・文字5.5pt以上', g.pm.r < g.qrb.l && g.qrb.r < g.svg.l && g.qrb.t > g.note.b && g.qr.r - g.qr.l >= 19.5 && g.qrb.b <= 107.2 && g.pt >= 5.49, g);
    if (SHOT) await z.locator('.lb').screenshot({ path: SHOT + '/deli-label.png' });
    if (fs.existsSync(ZXJS)) { await z.addScriptTag({ content: fs.readFileSync(ZXJS, 'utf8') });
      const dec = async (sel, w) => { await z.evaluate(([s]) => { const e = document.querySelector(s); e.style.padding = '3mm'; e.style.background = '#fff'; }, [sel]); const s = (await z.locator(sel).first().screenshot()).toString('base64');
        return z.evaluate(async b => { try { return (await new ZXing.BrowserMultiFormatReader().decodeFromImageUrl('data:image/png;base64,' + b)).getText(); } catch (e) { return 'ERR ' + e; } }, s); };
      const a = await dec('.fb .bc'), q = await dec('.qr'); ck('5) JANとQRが読み戻せる', a === J('901') && q === 'https://tateyama-gibier.vercel.app/s.html?c=' + k.scan_code, [a, q]);
    } else ck('5) ZXingが無いので未実行', false, ZXJS); await z.context().close(); }

  // ── 原料を変えると、まとまりが分かれる・産地の確かめ
  await scan(p, '20000002'); ck('2) 途中で原料を読むと、混ぜるか入れ替えるかを聞く', await p.isVisible('dialog[open]'), await say(p));
  ck('12) 産地が混ざることも知らせる', /産地が混ざります。混ぜるとラベルは「千葉県産」.*いまは「千葉県館山市産」、この袋だけなら「千葉県南房総市産」/s.test(await p.textContent('#dlg-text')), await p.textContent('#dlg-text'));
  await p.keyboard.type(J('902')); await p.keyboard.press('Enter'); await p.waitForTimeout(150); ck('8) 確認中に読んでも、確認のボタンは押されない', await p.isVisible('dialog[open]'), '');
  await pick(p, '入れ替える'); ck('2) 入れ替えると原料は1袋になる', (await p.$$('.mat')).length === 1 && /T002/.test(await p.textContent('#mats')), await p.textContent('#mats'));
  ck('12) 入れ替えると、産地もその袋だけの市になる', /ラベルの産地: 千葉県南房総市産/.test(await p.textContent('#mats')), await p.textContent('#mats'));
  await p.click('#go'); await p.waitForTimeout(900);
  const prints = await p.evaluate(() => window.__printed);
  ck('12) 館山市だけのまとまりは「千葉県館山市産」、南房総市だけは「千葉県南房総市産」と刷る', prints[0].includes('猪肉（千葉県館山市産）') && prints[prints.length - 1].includes('猪肉（千葉県南房総市産）'), prints.map(h => (h.match(/猪肉（[^）]*）/) || [])[0]));
  const b2 = packs().slice(-1)[0]; ck('4) 新しい原料は別のまとまり（002）になり、前の袋に混ざらない', packs().length === 3 && /-002$/.test(b2.individual_code) && D.processing_log.filter(x => x.child_ident_code === batch).every(x => x.individual_id !== 'TGC-99-T002'), b2);

  // ── 6. 通信
  await put(p, 0); await put(p, 254); net.lost = /^POST inventory/; const n6 = packs().length; await p.click('#go'); await p.waitForTimeout(1800);
  ck('6) 返事だけ失われても、袋は1件だけ', packs().length === n6 + 1 && /ok\|/.test(await say(p)), [packs().length - n6, await say(p)]);
  await put(p, 0); await put(p, 254); net.fail = /^POST inventory/; const s6 = D.products[0].stock_qty, n7 = packs().length; await p.click('#go'); await p.waitForTimeout(1500);
  ck('6) 登録できなかったら、理由を出し、在庫も店頭在庫も増えない。ラベルも出ない', packs().length === n7 && D.products[0].stock_qty === s6 && /ng\|登録できませんでした/.test(await say(p)), await say(p));
  net.fail = /^(PATCH products|POST processing_log)/; const pr = (await p.evaluate(() => window.__printed.length)); await p.click('#go'); await p.waitForTimeout(1200);
  ck('6) 袋だけ保存できて続きが送れないと、赤い帯が残る', packs().length === n7 + 1 && await p.isVisible('#debt') && /店頭在庫 \+1・個体とのつながり/.test(await p.textContent('#debt-text')) && (await p.evaluate(() => window.__printed.length)) === pr + 1, await p.textContent('#debt-text'));
  if (SHOT) await p.screenshot({ path: SHOT + '/deli-debt.png' });
  net.fail = null; net.lost = /^PATCH products/; await p.click('#debt-btn'); await p.waitForTimeout(600); await p.click('#debt-btn'); await p.waitForTimeout(900);
  const last = packs().slice(-1)[0];
  ck('6) 送り直すと帯が消え、店頭在庫は1だけ増える（返事が失われても二重に足さない）', !(await p.isVisible('#debt')) && D.products[0].stock_qty === s6 + 1 && D.processing_log.filter(x => x.child_ident_code === last.ident_code).length === 1, [D.products[0].stock_qty, s6]);
  net.baseNg = true; await put(p, 0); await put(p, 254); await p.click('#go'); await p.waitForTimeout(900);
  ck('6) BASEに送れなかったら画面に残す', await p.isVisible('#debt') && /BASE.*接続が切れています/.test(await p.textContent('#debt-text')), await p.textContent('#debt-text')); net.baseNg = false;

  // ── 7. 取り消し
  const s7 = D.products[0].stock_qty, n9 = packs().length; await p.click('[data-del="0"]'); await p.waitForTimeout(150); await pick(p, '取り消す'); await p.waitForTimeout(700);
  ck('7) 取り消すと在庫から外れ、店頭在庫と完成の数も1つ戻る', packs().length === n9 - 1 && D.products[0].stock_qty === s7 - 1 && D.product_movements.reduce((s, x) => s + x.qty, 0) === packs().length, [packs().length, D.product_movements.map(x => x.qty)]);
  // 受信機を抜く
  await p.evaluate(() => window.__scale.unplug()); await p.waitForTimeout(400); { const s = await go(p); ck('3) 受信機が抜けたら、前の重さを使わず知らせる', s.off && s.w === '---g' && /ng\|はかりとの接続が切れました/.test(await say(p)), [s, await say(p)]); }

  // 開き直し
  await p.context().close(); p = await open(D, net, { serial: false });
  ck('4) 開き直しても今日の袋が出る', (await p.$$('.pk')).length === packs().length, String(packs().length));
  await p.click('[data-pid=pd]'); await scan(p, '20000001'); ck('10) TGCの商品にあけた袋は、アルコの惣菜には使えない', /ng\|20000001.*TGCの商品にあけた袋です。アルコの商品には、別の袋/.test(await say(p)) && (await p.$$('.mat')).length === 0, await say(p));
  await p.click('#prod-change'); await p.click('[data-pid=pa]'); await scan(p, '20000001'); ck('2) 今日あけた袋の続きは使える', /ok\|原料/.test(await say(p)) && /使用中/.test(await p.textContent('#mats')), await say(p));
  // 手入力（はかりが無くても作れる）
  await p.click('#scale-btn'); ck('3) はかりをつなげないブラウザでは理由を出す', /ng\|このブラウザでは/.test(await say(p)), await say(p));
  await p.click('#man-btn'); await p.fill('#man', '250'); const w0 = D.processing_log.length; await p.keyboard.press('Enter'); await p.click('#go'); await p.waitForTimeout(900);
  const pm = packs().slice(-1)[0]; ck('3) 手で入れた重さでも登録でき、欄は空に戻る', pm.weight_kg === .25 && (await p.inputValue('#man')) === '', pm);
  ck('4) 続きの袋では、原料の重さを2回数えない', D.processing_log.slice(w0).reduce((s, x) => s + (x.weight || 0), 0) === 0, D.processing_log.slice(w0));
  await p.focus('#man'); await p.keyboard.type('20000005'); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
  ck('8) 重さの欄にカーソルがあるまま袋を読んでも、重さにならない', /ng\|20000005/.test(await say(p)) && (await p.inputValue('#man')) === '', await say(p));
  await scan(p, J('904')); ck('10) 区分の違う商品に変えると、あけた袋を外して知らせる', /ng\|商品: 味付けミンチ 山さんが 210g。20000001 はTGCの商品にあけた袋なので外しました。アルコ用の袋/.test(await say(p)) && (await p.$$('.mat')).length === 0, await say(p));
  const LN = await p.evaluate(() => ['味付け肉 うま辛 250g', '味付けミンチ つくね串 200g', '味付けミンチ ミニバーグ 200g', '味付けミンチ 山さんが 210g', '猪肉まん', '猪餃子', '猪コロッケ', '猪もつ煮', '猪ソーセージ', '猪の燻製', '猪生ハム', '猪ジャーキー', 'イノシシ スライス2mm 300g'].map(n => productLineOf(n)).concat(productLineOf('イノシシジャーキー キューブ 50g', { kind: '犬用おやつ' }), productLineOf('なんでも', { line: 'souzai' }), productLineOf('味付け肉', { line: '打ち間違い' })));
  ck('10) 区分の決め方', LN.join() === 'tgc,tgc,tgc,souzai,souzai,souzai,souzai,souzai,shokuniku,shokuniku,shokuniku,shokuniku,,pet,souzai,', LN);
  // 全部取り消して原料を戻す
  D = db(); net = { log: [] }; await p.context().close(); p = await open(D, net, { serial: false });
  await p.click('[data-pid=pa]'); await scan(p, '20000001'); await p.click('#man-btn'); await p.fill('#man', '250'); await p.click('#go'); await p.waitForTimeout(800);
  await p.click('[data-del="0"]'); await p.waitForTimeout(150); await pick(p, '取り消す'); await p.waitForTimeout(600); await pick(p, '在庫に戻す'); await p.waitForTimeout(300);
  ck('7) 全部取り消したら、原料も在庫に戻せる', D.inventory.find(x => x.id === 'm1').status === '在庫' && D.products[0].stock_qty === 5 && (await p.$$('.mat')).length === 0, D.inventory.find(x => x.id === 'm1'));
  // 線の記録ができないときは、原料も戻る
  await scan(p, '20000001'); await p.fill('#man', '250'); net.fail = /^POST processing_log/; await p.click('#go'); await p.waitForTimeout(700); net.fail = null;
  ck('6) 最初の線の記録ができないと、袋を作らず原料を在庫に戻す', D.inventory.find(x => x.id === 'm1').status === '在庫' && D.inventory.filter(x => /^TGC-DL-/.test(x.ident_code) && !x.deleted_at).length === 0 && /ng\|登録できませんでした/.test(await say(p)), await say(p));
  // ほかの画面が先に使った
  D.inventory.find(x => x.id === 'm1').status = '出荷済'; await p.click('#go'); await p.waitForTimeout(600);
  ck('2) 読んだあとに、ほかの画面で使われていたら止める', /ng\|原料 20000001 は、ほかの画面で/.test(await say(p)) && D.inventory.find(x => x.id === 'm1').status === '出荷済', await say(p));

  // ── 12. 産地が混ざるとき・刷り直し
  D = db(); net = { log: [] }; await p.context().close(); p = await open(D, net, { serial: false });
  await p.click('[data-pid=pa]'); await scan(p, '20000001'); await scan(p, '20000002');
  ck('12) 作り始める前でも、産地が混ざるなら聞く', await p.isVisible('dialog[open]') && /混ぜる（千葉県産になる）/.test(await p.textContent('#dlg-btns')), '');
  await pick(p, 'やめる'); ck('12) やめると原料は変わらない', (await p.$$('.mat')).length === 1 && /千葉県館山市産/.test(await p.textContent('#mats')), '');
  await scan(p, '20000007'); ck('12) 同じ市の袋なら聞かない', !(await p.isVisible('dialog[open]')) && (await p.$$('.mat')).length === 2, '');
  await scan(p, '20000002'); await pick(p, '混ぜる'); await p.click('#man-btn'); await p.fill('#man', '250'); await p.click('#go'); await p.waitForTimeout(900);
  ck('12) 両方入れると「千葉県産」と刷る', (await p.evaluate(() => window.__printed.slice(-1)[0])).includes('猪肉（千葉県産）') && /ラベルの産地: 千葉県産/.test(await p.textContent('#mats')), '');
  await p.context().close(); p = await open(D, net, { serial: false }); await p.click('[data-re="0"]'); await p.waitForTimeout(500);
  ck('12) 開き直して刷り直しても同じ産地', (await p.evaluate(() => window.__printed.slice(-1)[0] || '')).includes('猪肉（千葉県産）'), await say(p));
  D.processing_log.filter(x => x.individual_id === 'TGC-99-T002').forEach(x => { x.individual_id = 'TGC-99-T001'; }); await p.context().close(); p = await open(D, net, { serial: false }); await p.click('[data-re="0"]'); await p.waitForTimeout(500);
  ck('12) 刷り直しの産地は、そのまとまりの原料から決まる', (await p.evaluate(() => window.__printed.slice(-1)[0] || '')).includes('猪肉（千葉県館山市産）'), await say(p));

  // ── 11. アルコの商品（肉をアルコへ売ってから作る）
  D = db(); net = { log: [] }; await p.context().close(); p = await open(D, net, { serial: false });
  const inv = id => D.inventory.find(x => x.id === id), live = () => D.order_items.filter(x => x.weight_kg > 0), dl = () => D.inventory.filter(x => /^TGC-DL-/.test(x.ident_code) && !x.deleted_at);
  await scan(p, '20000001'); await p.click('[data-pid=pd]'); await p.waitForTimeout(150);
  ck('11) あける前に、いくらでアルコへ売るかが見える（上ランク・スタートメンバー）', /アルコへ売る 2,800円\/kg × 2\.50kg = 7,000円/.test(await p.textContent('#mats')), await p.textContent('#mats'));
  await p.click('#man-btn'); await p.fill('#man', '210'); await p.click('#go'); await p.waitForTimeout(1000);
  const o1 = D.orders[0] || {}, i1 = D.order_items[0] || {};
  ck('11) 注文が1枚できる（アルコ・発送済・スタートメンバー・合計7,000円）', D.orders.length === 1 && /^DIR-\d{8}-ALCO$/.test(o1.order_code) && o1.customer_id === 'c-alco' && o1.customer_name === 'アルコ' && o1.status === '発送済' && o1.price_rank === 'startmember' && o1.total_amount === 7000 && /^\d{4}-\d\d-\d\d$/.test(o1.delivery_date), o1);
  ck('11) 明細は在庫とつながり、単価・金額が入る', D.order_items.length === 1 && i1.inventory_id === 'm1' && i1.order_id === o1.id && i1.weight_kg === 2.5 && i1.unit_price === 2800 && i1.subtotal === 7000 && i1.price_rank_applied === 'startmember', i1);
  ck('11) 出荷も1件。原料の袋は出荷済（TGCの在庫から出た）', D.shipments.length === 1 && D.shipments[0].order_id === o1.id && inv('m1').status === '出荷済', [D.shipments, inv('m1').status]);
  ck('11) 商品の袋ができ、個体までつながる。金額も知らせる', dl().length === 1 && D.processing_log.some(x => x.child_ident_code === dl()[0].individual_code && x.individual_id === 'TGC-99-T001') && /2\.50kg をアルコへ売った記録もつけました（7,000円）/.test(await say(p)), await say(p));
  await p.fill('#man', '210'); await p.click('#go'); await p.waitForTimeout(800);
  ck('11) 同じ袋の2袋目では、もう売らない', dl().length === 2 && D.order_items.length === 1 && D.orders[0].total_amount === 7000, [dl().length, D.order_items.length]);
  await scan(p, '20000007'); await pick(p, '入れ替える'); await p.fill('#man', '210'); await p.click('#go'); await p.waitForTimeout(1000);
  ck('11) 次の原料も、同じ日の同じ注文に足す。「ミンチ肉（粗挽き）」はミンチ肉の単価', D.orders.length === 1 && live().length === 2 && live()[1].unit_price === 1800 && D.orders[0].total_amount === 7000 + 4500 && D.shipments.length === 1, [live(), D.orders]);
  if (SHOT) await p.screenshot({ path: SHOT + '/deli-alco.png' });
  await p.click('#prod-change'); await p.click('[data-pid=pa]'); await p.waitForTimeout(150);
  ck('11) アルコが買った肉は、TGCの商品に変えると外れる', /アルコに売った袋なので外しました。TGC用の袋/.test(await say(p)) && (await p.$$('.mat')).length === 0, await say(p));
  await scan(p, '20000001'); ck('11) アルコが買った肉を読んでも、TGCの商品には使えない', /ng\|20000001.*アルコに売った肉です/.test(await say(p)), await say(p));
  // 全部取り消し
  await p.click('#prod-change'); await p.click('[data-pid=pd]'); await scan(p, '20000007'); ck('11) アルコの商品なら、あけた袋の続きを使える', /ok\|原料/.test(await say(p)) && /アルコが買った肉（4,500円）/.test(await p.textContent('#mats')), await p.textContent('#mats'));
  D = db(); net = { log: [] }; await p.context().close(); p = await open(D, net, { serial: false });
  await p.click('[data-pid=pd]'); await scan(p, '20000001'); await p.click('#man-btn'); await p.fill('#man', '210'); await p.click('#go'); await p.waitForTimeout(900);
  await p.click('[data-del="0"]'); await p.waitForTimeout(150); await pick(p, '取り消す'); await p.waitForTimeout(600); await pick(p, '在庫に戻す'); await p.waitForTimeout(600);
  ck('11) 全部取り消して原料を戻すと、売った記録は0円になり、在庫に戻る', D.inventory.find(x => x.id === 'm1').status === '在庫' && D.orders[0].total_amount === 0 && D.order_items.every(x => x.subtotal === 0 && x.inventory_id === null), [D.orders, D.order_items]);
  await scan(p, '20000001'); await p.fill('#man', '210'); await p.click('#go'); await p.waitForTimeout(900);
  ck('11) もう一度使うと、同じ注文に付け直す（二重にならない）', D.orders.length === 1 && D.orders[0].total_amount === 7000 && D.order_items.filter(x => x.weight_kg > 0).length === 1, [D.orders, D.order_items.length]);
  // 途中の失敗・書類のあと・先に売ってあった袋・単価なし・顧客なし
  for (const [n, re] of [['明細', /^POST order_items/], ['線', /^POST processing_log/], ['合計', /^PATCH orders/]]) {
    D = db(); net = { log: [] }; await p.context().close(); p = await open(D, net, { serial: false });
    await p.click('[data-pid=pd]'); await scan(p, '20000001'); await p.click('#man-btn'); await p.fill('#man', '210'); net.once = re; await p.click('#go'); await p.waitForTimeout(1000);
    const bad = D.inventory.find(x => x.id === 'm1').status, sum = D.order_items.reduce((s, x) => s + (x.subtotal || 0), 0);
    ck(`11) ${n}の保存に失敗したら、袋を作らず、売った記録も残さず、原料を在庫に戻す`, bad === '在庫' && sum === 0 && D.inventory.filter(x => /^TGC-DL-/.test(x.ident_code)).length === 0 && /ng\|登録できませんでした/.test(await say(p)), [bad, sum, await say(p)]);
  }
  D = db(); net = { log: [] }; await p.context().close(); p = await open(D, net, { serial: false });
  { const t = new Date(), c = `DIR-${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}-ALCO`;
    D.orders.push({ id: 'old', order_code: c, customer_name: 'アルコ', status: '発送済', total_amount: 99 }, { id: 'ex', order_code: 'DIR-X', customer_name: 'アルコ', status: '発送済' }, { id: 'ot', order_code: 'DIR-Y', customer_name: 'テスト食堂', status: '発送済' });
    D.document_orders.push({ id: 'd1', order_id: 'old' }); D.order_items.push({ id: 'z1', order_id: 'ot', inventory_id: 'm5', subtotal: 10, weight_kg: 1 }); }
  await p.click('[data-pid=pd]'); await scan(p, '20000005'); ck('11) ほかの店へ出荷済の袋は使えない', /ng\|20000005.*出荷済/.test(await say(p)), await say(p));
  D.order_items[0].order_id = 'ex'; await scan(p, '20000005'); ck('11) 先に出荷登録でアルコへ売ってあった袋は使える', /ok\|原料/.test(await say(p)) && /アルコが買った肉（10円）/.test(await p.textContent('#mats')), await say(p));
  await scan(p, '20000001'); await p.click('#man-btn'); await p.fill('#man', '210'); await p.click('#go'); await p.waitForTimeout(1000);
  ck('11) 書類を出したあとの注文には足さず、-2 を作る。先に売った袋は二重に売らない', D.orders.find(x => x.id === 'old').total_amount === 99 && D.orders.some(x => /-ALCO-2$/.test(x.order_code) && x.total_amount === 7000) && D.order_items.filter(x => x.inventory_id === 'm5').length === 1, D.orders);
  D = db(); D.price_master = []; net = { log: [] }; await p.context().close(); p = await open(D, net, { serial: false });
  await p.click('[data-pid=pd]'); await scan(p, '20000001'); await p.click('#man-btn'); await p.fill('#man', '210'); await p.click('#go'); await p.waitForTimeout(250);
  ck('11) 単価の無い部位は、0円で記録することを先に確かめる', await p.isVisible('dialog[open]') && /単価が決まっていません/.test(await p.textContent('#dlg-text')), await p.textContent('#dlg-text'));
  await pick(p, 'このまま登録'); await p.waitForTimeout(900); ck('11) 単価の無い明細は、単価なしと分かる形で残る', D.order_items.length === 1 && D.order_items[0].unit_price === null && /単価なし/.test(D.order_items[0].price_source), D.order_items);
  D = db(); D.customers = []; net = { log: [] }; await p.context().close(); p = await open(D, net, { serial: false });
  await p.click('[data-pid=pd]'); await scan(p, '20000001'); await p.click('#man-btn'); await p.fill('#man', '210'); await p.click('#go'); await p.waitForTimeout(700);
  ck('11) 顧客台帳にアルコが無ければ、作らずに知らせる', /ng\|取引先「アルコ」が顧客台帳に見つからない/.test(await say(p)) && D.inventory.find(x => x.id === 'm1').status === '在庫' && D.orders.length === 0, await say(p));

  // ── 9. 画面の大きさ
  D = db(); for (const [n, vp] of [['1280×800', { width: 1280, height: 800 }], ['スマホ', { width: 390, height: 844 }]]) {
    await p.context().close(); p = await open(D, { log: [] }, { serial: false, vp }); await p.click('[data-pid=pa]'); await scan(p, '20000001');
    const m = await p.evaluate(() => { const g = document.getElementById('go').getBoundingClientRect(); return { x: document.documentElement.scrollWidth - innerWidth, gb: g.bottom, ih: innerHeight, small: [...document.querySelectorAll('button')].filter(b => b.offsetParent && (b.offsetHeight < 44)).map(b => b.textContent) }; });
    ck(`9) ${n}: 横にはみ出さない・ボタンは44px以上${vp.width > 900 ? '・「登録」まで見える' : ''}`, m.x <= 0 && !m.small.length && (vp.width < 900 || m.gb <= m.ih), m);
    if (SHOT) await p.screenshot({ path: `${SHOT}/deli-${vp.width}.png` }); }

  // QRの作り方が業務アプリと同じ・計量法の差
  const idx = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8'), lib = fs.readFileSync(path.resolve(__dirname, '../../product-label.js'), 'utf8');
  const cut = s => { const i = s.indexOf('function makeQRSVG('); let d = 0, j = s.indexOf('{', i); for (; ; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) return s.slice(i, j + 1); } };
  const pcut = s => s.slice(s.indexOf('function directShipPartBase(name)'), s.indexOf("return pm['price_' + rank] ?? pm.price_standard ?? null;"));
  ck('11) 単価の計算は index.html と同じ', pcut(idx).length > 1000 && pcut(idx) === pcut(fs.readFileSync(path.resolve(__dirname, '../../alco-sale.js'), 'utf8')), '');
  ck('5) QRの作り方は index.html と同じ', cut(idx) === cut(lib), '');
  ck('3) 計量法の差（50g=2g・70g=2g・120g=2.4g・300g=6g・600g=10g・2kg=20g）', JSON.stringify(await p.evaluate(() => [50, 70, 120, 300, 600, 2000].map(n => Math.round(tolG(n) * 10) / 10))) === '[2,2,2.4,6,10,20]', '');
  ck('3) はかりの行の読み方（kg・g小数・マイナス・上限超え・読めない行）', JSON.stringify(await p.evaluate(() => ['ST,+00000.25kg', 'ST,+00123.4  g', 'US,-0012  g', 'OL,+9999999E+19', 'garbage', 'ST,+00123.4'].map(l => { const r = scaleParse(l); return r && [r.g, r.stable, r.over]; }))) === '[[250,true,false],[123.4,true,false],[-12,false,false],[null,false,true],null,null]', '');
  ck('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  report();
})().catch(e => report(e.stack));
