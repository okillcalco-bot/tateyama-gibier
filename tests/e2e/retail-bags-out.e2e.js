// 小売の商品を数だけで出したとき、在庫表の古い袋も同じ数だけ「出荷済」になる（2026-12-25）
//
//   きっかけ: 納品では商品の数だけを記録し、袋の番号は読まないことが多い。出した袋が在庫表に「在庫」で残り続け、
//   店頭在庫 86袋に対して在庫表は 596袋になっていた。
//
//   ここで測ること（店・商品・袋はすべて架空）
//     1. 商品名から在庫表の袋を正しく探す（厚みとグラム・ミンチ・ブロック・惣菜ラインの商品）。袋の無い商品は触らない
//     2. 道の駅の画面で納品5のうち1袋を読んだ → 読んだ袋1と、古い袋4が出荷済。新しい袋は残る
//     3. 業務アプリの手入力の納品でも、古い袋から同じ数だけ出荷済
//     4. 袋の更新に失敗しても、納品の記録は残り、画面で知らせる
//     5. 道の駅の画面から刷るラベルの産地は「千葉県産」（どの個体の肉か分からないため）。「国産」はそのまま
//     6. 加工処理で館山と南房総の原料が混ざると、その場で知らせる
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path'), fs = require('fs');
const JSB = process.env.JSBARCODE_JS || path.join(process.env.INV_PDF_LIBDIR || '', 'jsbarcode/dist/JsBarcode.all.min.js');
const cd = b => String((10 - [...b].reduce((s, c, i) => s + (+c) * (i % 2 ? 3 : 1), 0) % 10) % 10);
const J13 = c => { const b = '457020341' + c; return b + cd(b); };

function store() {
  const inv = []; const add = (n, part, kg, tier, o) => { for (let i = 0; i < n; i++) inv.push({ id: `${o.k}${i + 1}`, scan_code: String(10000000 + inv.length + 1), part_name: part, process_type: part, weight_kg: kg, weight: kg, tier, status: '在庫', deleted_at: null,
    processed_at: `2026-1${i < 6 ? 0 : 1}-${String(10 + i).padStart(2, '0')}T00:00:00Z`, individual_code: o.b || 'TGC-SLB-1', ...o.x }); };
  add(8, 'スライス肉（2mm）', 0.3, 3, { k: 's2_' }); add(3, 'スライス肉（2mm）', 0.1, 3, { k: 's1_' }); add(4, 'スライス肉（3mm）', 0.25, 3, { k: 's3_' }); add(3, 'ミンチ肉（粗挽き）', 0.25, 3, { k: 'm_' });
  add(2, 'ロース [小売]', 0.17, 2, { k: 'r_' }); add(2, '肩ロース [小売]', 0.2, 2, { k: 'k_' }); add(2, 'ロース', 1.2, 2, { k: 'x_' }); add(3, '味付け肉 テスト味 250g', 0.253, 3, { k: 'd_', b: 'TGC-DLB-20261225-001' });
  return { inv, moves: [], prods: [['p2', 'イノシシ スライス2mm 300g', 20], ['p3', 'イノシシ 小間切れ3mm 250g', 20], ['pm', 'イノシシ ミンチ 250g', 20], ['pr', 'イノシシ ロースブロック 170g', 20], ['pd', '味付け肉 テスト味 250g', 20], ['pj', 'テストジャーキー 50g', 20]].map(([id, name, stock_qty]) => ({ id, name, stock_qty, price: 1000, unit: '袋', category: '小売' })) };
}
function api(D, net) {
  return rt => {
    const q = rt.request(), m = q.method(), u = new URL(q.url()), t = u.pathname.split('/rest/v1/')[1];
    const R = (x, s) => rt.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (net.fail && net.fail.test(`${m} ${t} ${q.postData() || ''}`)) return R({ message: 'x' }, 503);
    if (t === 'inventory') {
      const ok = r => [...u.searchParams].filter(([k]) => !['select', 'order', 'limit'].includes(k)).every(([k, v]) => { const x = r[k];
        if (v.startsWith('eq.')) return k === 'weight_kg' ? Number(x) === Number(v.slice(3)) : String(x) === v.slice(3); if (v === 'is.null') return x == null;
        if (v.startsWith('like.')) return new RegExp('^' + v.slice(5).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(String(x)); if (v.startsWith('in.')) return v.slice(4, -1).split(',').includes(String(x)); return true; });
      let r = D.inv.filter(ok);
      if (m === 'PATCH') { r.forEach(x => Object.assign(x, q.postDataJSON())); return R(r); }
      if (/processed_at\.asc/.test(u.search)) r = [...r].sort((a, b) => a.processed_at < b.processed_at ? -1 : 1);
      return R(r.slice(0, Number(u.searchParams.get('limit') || 1000)));
    }
    if (t === 'product_movements' && m === 'POST') { D.moves.push(...[].concat(q.postDataJSON())); return R([{}]); }
    if (t === 'products') { if (m === 'PATCH') { const p = D.prods.find(x => u.search.includes('eq.' + x.id)); Object.assign(p, q.postDataJSON()); return R([p]); } return R(D.prods.map(x => ({ ...x }))); }
    if (t === 'retail_outlets') return R([{ id: 'o1', name: 'テスト道の駅', delivery_notes: '' }]);
    if (t === 'staff') return R([{ name: 'テスト職員' }]);
    if (t === 'app_settings') { const k = (u.search.match(/key=eq\.([\w_]+)/) || [])[1];
      if (k === 'product_barcodes') return R([{ value: { map: { p2: J13('901'), pd: J13('902'), pj: J13('903') } } }]);
      if (k === 'product_labels') { const it = raw => ({ title: 'テスト', kind: 'テスト', raw, months: 6 }); return R([{ value: { maker: { name: 'テスト合同会社' }, items: { pd: it('猪肉（千葉県館山産）、しょうゆ'), pj: it('ニホンイノシシ（国産）') } } }]); }
      return R([]); }
    return R([]);
  };
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const out = []; const ck = (n, c, g) => out.push([n, !!c, typeof g === 'string' ? g : JSON.stringify(g)]);
  const errors = [], alerts = [];
  const open = async (file, D, net) => {
    const ctx = await browser.newContext(); const p = await ctx.newPage();
    await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); } catch (e) {} });
    p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => { alerts.push(d.message()); d.accept(); });
    await p.route('**/*', rt => { const url = rt.request().url(); if (url.startsWith('file:')) return rt.continue(); if (/jsbarcode/.test(url)) return rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(JSB, 'utf8') });
      return /\/rest\/v1\//.test(url) ? api(D, net)(rt) : rt.fulfill({ status: 200, body: '' }); });
    await p.goto('file://' + path.resolve(__dirname, '../../' + file)); await p.waitForTimeout(500); return p;
  };
  const gone = D => D.inv.filter(x => x.status === '出荷済').map(x => x.id).sort().join();

  // 1) 商品名 → 袋
  let D = store(), net = {}, p = await open('outlet.html', D, net);
  const q = await p.evaluate(async () => { const o = {}; for (const n of ['イノシシ スライス2mm 300g', 'イノシシ 小間切れ3mm 250g', 'イノシシ ミンチ 250g', 'イノシシ ロースブロック 170g', 'イノシシ 肩ロースブロック 200g', '味付け肉 テスト味 250g', 'イノシシ なぞの商品 100g', '']) { const r = retailBagQuery(n); o[n] = r && (await sb('GET', 'inventory', null, '?' + r + '&status=eq.' + encodeURIComponent('在庫'))).map(x => x.id.split('_')[0]); } return o; });
  const want = { 'イノシシ スライス2mm 300g': 's2,8', 'イノシシ 小間切れ3mm 250g': 's3,4', 'イノシシ ミンチ 250g': 'm,3', 'イノシシ ロースブロック 170g': 'r,2', 'イノシシ 肩ロースブロック 200g': 'k,2', '味付け肉 テスト味 250g': 'd,3' };
  ck('1) 商品名から袋を正しく探す（100gの袋や、小売でないロースは混ざらない）', Object.entries(want).every(([n, w]) => q[n] && [...new Set(q[n])].join() + ',' + q[n].length === w), q);
  ck('1) 袋の無い商品は触らない', q['イノシシ なぞの商品 100g'] === null && q[''] === null, q);

  // 2) 道の駅の画面
  await p.evaluate(() => pick('テスト道の駅')); await p.waitForTimeout(150); await p.evaluate(() => openForm('納品')); await p.waitForTimeout(300); await p.selectOption('#f-staff', 'テスト職員');
  const code = D.inv.find(x => x.id === 's2_8').scan_code;   // いちばん新しい袋を読む
  await p.fill('#scan-in', code); await p.press('#scan-in', 'Enter'); await p.waitForTimeout(300);
  await p.fill('.f-qty[data-pid="p2"]', '5'); await p.fill('.f-qty[data-pid="pd"]', '2'); await p.fill('.f-qty[data-pid="pj"]', '1');
  await p.evaluate(() => saveForm()); await p.waitForTimeout(800);
  ck('2) 読んだ袋1つと、古い袋から4つ。商品名の袋も古い2つ', gone(D) === 'd_1,d_2,s2_1,s2_2,s2_3,s2_4,s2_8', gone(D));
  ck('2) 納品の記録と店頭在庫は、これまでどおり', D.moves.filter(x => x.movement_type === '納品').map(x => x.qty).join() === '5,2,1' && D.prods[0].stock_qty === 15, [D.moves.map(x => x.qty), D.prods[0]]);
  ck('2) 何袋を出荷済にしたかを出す', /古い袋 6袋も出荷済み/.test(await p.evaluate(() => document.body.innerText)), '');
  // 4) 袋の更新だけ失敗
  net.fail = /^PATCH inventory/; const a0 = alerts.length, m0 = D.moves.length, g0 = gone(D);
  await p.evaluate(() => openForm('納品')); await p.waitForTimeout(300); await p.selectOption('#f-staff', 'テスト職員'); await p.fill('.f-qty[data-pid="p2"]', '2'); await p.evaluate(() => saveForm()); await p.waitForTimeout(700); net.fail = null;
  ck('4) 袋の更新に失敗しても納品は記録し、知らせる', D.moves.length === m0 + 1 && gone(D) === g0 && alerts.slice(a0).some(x => /袋を、在庫表で「出荷済」にできませんでした/.test(x)), alerts.slice(a0));
  // 5) ラベルの産地
  const html = await p.evaluate(() => { const L = { items: { pd: { title: 'x', raw: '猪肉（千葉県館山産）、しょうゆ', months: 6 }, pj: { title: 'y', raw: 'ニホンイノシシ（国産）', months: 6 } } }; productCodes = { pd: '4570203419016', pj: '4570203419016' };
    const l = ['pd', 'pj'].map(id => ({ product: products.find(x => x.id === id), n: 1 })); return [skuLabelHtml(l, L), skuLabelHtmlLarge(l, L), labelOriginOf(['館山市', '館山市']), labelOriginOf(['南房総市']), labelOriginOf(['館山市', '南房総市']), labelOriginOf(['館山市', '']), labelOriginOf([])]; });
  ck('5) 道の駅の画面のラベルは小も大も「千葉県産」。「国産」はそのまま', html.slice(0, 2).every(h => h.includes('猪肉（千葉県産）、しょうゆ') && h.includes('ニホンイノシシ（国産）') && !h.includes('館山産')), '');
  ck('5) 産地の決め方（館山だけ・南房総だけ・両方・不明あり・なし）', html.slice(2).join() === '千葉県館山市産,千葉県南房総市産,千葉県産,千葉県産,千葉県産', html.slice(2));
  await p.context().close();

  // 3) 業務アプリの手入力の納品
  D = store(); net = {}; p = await open('index.html', D, net);
  await p.evaluate(async () => { await loadProducts(); outletMoveOpen('納品'); }); await p.waitForTimeout(500);
  await p.evaluate(() => { const s = document.getElementById('om-staff'); if (![...s.options].some(o => o.value === 'テスト職員')) s.add(new Option('テスト職員', 'テスト職員')); s.value = 'テスト職員'; document.getElementById('om-outlet').value = 'テスト道の駅'; document.querySelector('.om-qty[data-pid="p3"]').value = 3; });
  await p.evaluate(() => outletMoveSave()); await p.waitForTimeout(700);
  ck('3) 手入力の納品でも、古い袋から同じ数だけ', D.moves.length === 1 && D.moves[0].qty === 3 && gone(D) === 's3_1,s3_2,s3_3', [D.moves, gone(D)]);
  net.fail = /^PATCH inventory/; await p.evaluate(() => retailBagsOutSafe([{ name: 'イノシシ ミンチ 250g', qty: 1 }])); await p.waitForTimeout(200);
  ck('4) 業務アプリでも失敗を画面に残す', /在庫表の袋を「出荷済」にできませんでした: イノシシ ミンチ 250g/.test(await p.evaluate(() => document.body.innerText)), '');
  // 6) 加工処理
  const kk = await p.evaluate(() => { const t = () => document.getElementById('kk-materials-total').textContent, M = (id, l) => ({ id, ident_code: l, individual_id: l, weight: 1, species: 'イノシシ', part_name: 'ミンチ用' });
    kkMaterials = [M(1, 'TGC-99-T001'), M(2, 'TGC-99-T002')]; kkRenderMaterials(); const a = t(); kkMaterials.push(M(3, 'TGC-99-M001')); kkRenderMaterials(); return [a, t()]; });
  ck('6) 館山だけなら館山産、混ざると千葉県産と知らせる', /産地 館山産$/.test(kk[0]) && /産地 千葉県産（⚠ 館山と南房総が混ざっています/.test(kk[1]), kk);
  ck('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  let n = 0; out.forEach(([a, c, g]) => { console.log((c ? '✅' : '❌') + ' ' + a + (c ? '' : '  → ' + String(g).slice(0, 600))); if (c) n++; });
  console.log(`\n${n}/${out.length} passed`); process.exit(n === out.length ? 0 : 1);
})();
