// 書類・帳票「TGCとアルコの売上の内訳」（2026-12-24 沖「肉もアルコに売ってから、その売り上げがアルコに入る形にして」）
//
//   ここで測ること（架空の商品・架空の店）
//     1. 原料の肉（アルコあての注文）はTGCの売上。部位と単価ごとに kg と金額をまとめる。取り消した行（0kg）は数えない
//     2. 味付け肉・生の肉の小売パックはTGC、山さんが・ソーセージ・犬用ジャーキーはアルコ
//     3. 出店の取り消しは引く。商品ではない行（出店売上）は数えない
//     4. TGC計・アルコ計・アルコの差引（商品の売上−原料）が合う
//     5. 区分の決まらない商品・単価の無い原料・値段の無い商品は、黙って入れずに知らせる
//     6. 月の範囲は日本時間。店の名前を文字として出す（HTMLとして解釈しない）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, typeof got === 'string' ? got : JSON.stringify(got)]);
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); } catch (e) {} window.alert = () => {}; });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  const P = [['p1', '味付け肉 テスト味 250g', 1000], ['p2', '味付けミンチ 山さんが 210g', 1000], ['p3', 'イノシシ スライス2mm 300g', 1500], ['p4', 'イノシシジャーキー キューブ 50g', 800], ['p5', '猪ソーセージ 100g', 900], ['p6', 'なぞの商品 100g', 700], ['p7', '猪肉まん 2個', null]]
    .map(([id, name, price]) => ({ id, name, price }));
  const M = (product_id, movement_type, qty, destination) => ({ product_id, product_name: 'x', movement_type, qty, destination });
  const MV = [M('p1', '店頭販売', 3, 'テスト<b>道の駅</b>'), M('p1', '店頭販売', 2, 'テスト直売所'), M('p2', '店頭販売', 4, 'テスト直売所'), M('p2', '出店販売', 3, 'テスト市'), M('p2', '出店取消', 3, 'テスト市'), M('p2', '出荷', 1, 'テスト通販'),
    M('p3', '店頭販売', 2, 'テスト直売所'), M('p4', '店頭販売', 1, 'テスト直売所'), M('p5', '店頭販売', 2, 'テスト直売所'), M('p6', '店頭販売', 1, 'テスト直売所'), M('p7', '店頭販売', 1, 'テスト直売所'), M(null, '出荷', 60, 'テスト市')];
  const IT = [{ order_id: 'o1', part_name: 'ミンチ肉（粗挽き）', weight_kg: 1, unit_price: 1800, subtotal: 1800 }, { order_id: 'o1', part_name: 'ミンチ肉（粗挽き）', weight_kg: 0.5, unit_price: 1800, subtotal: 900 },
    { order_id: 'o2', part_name: '味肉用', weight_kg: 2, unit_price: null, subtotal: null }, { order_id: 'o1', part_name: 'モモ', weight_kg: 0, unit_price: 2100, subtotal: 0 }];
  const urls = [];
  await page.route('**/*', rt => { const url = decodeURIComponent(rt.request().url()); if (url.startsWith('file:')) return rt.continue();
    if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    const R = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) }); urls.push(url);
    if (/\/product_movements\?movement_type=in/.test(url)) return R(MV);
    if (/\/products\?/.test(url)) return R(P);
    if (/\/app_settings\?key=eq\.product_labels/.test(url)) return R([{ value: { items: { p4: { kind: '犬用おやつ' } } } }]);
    if (/\/orders\?customer_name=eq\.アルコ/.test(url)) return R([{ id: 'o1', order_code: 'DIR-T-ALCO' }, { id: 'o2', order_code: 'DIR-T2-ALCO' }]);
    if (/\/order_items\?order_id=in\.\(o1,o2\)/.test(url)) return R(IT);
    return R([]); });
  await page.goto('file://' + path.resolve(__dirname, '../../index.html')); await page.waitForTimeout(700);
  const d = await page.evaluate(async () => { const def = DOC_DEFS.find(x => x.key === 'tgc_alco_sales'); const data = await def.gen('2026-12'); return { cat: def.cat, data, html: docHtml(def, data, true) }; });
  const R = d.data.rows, row = re => R.find(r => re.test(r[2])) || [], tot = re => (R.find(r => re.test(r[0])) || [])[4];
  T('経理・税理士の帳票にある', d.cat === '経理・税理士', d.cat);
  T('1) 原料の肉はTGCの売上。同じ部位・単価はまとめる', R.filter(r => /ミンチ肉/.test(r[2])).length === 1 && row(/ミンチ肉/).join('|') === 'TGC|原料の肉|ミンチ肉（粗挽き） @1,800円/kg|1.50kg|¥2,700|アルコ', row(/ミンチ肉/));
  T('1) 取り消した行（0kg）は出ない', !R.some(r => /モモ/.test(r[2])), R);
  T('2) 味付け肉・生の肉はTGC', row(/味付け肉/)[0] === 'TGC' && row(/味付け肉/)[1] === '味付け肉' && row(/スライス/)[0] === 'TGC' && row(/スライス/)[1] === '肉（小売）', [row(/味付け肉/), row(/スライス/)]);
  T('2) 山さんが・ソーセージ・犬用ジャーキー・肉まんはアルコ', row(/山さんが/).slice(0, 2).join() === 'アルコ,惣菜' && row(/ソーセージ/).slice(0, 2).join() === 'アルコ,食肉製品' && row(/ジャーキー/).slice(0, 2).join() === 'アルコ,ペットフード' && row(/肉まん/).slice(0, 2).join() === 'アルコ,惣菜', R);
  T('3) 出店の取り消しを引く（4+3−3+1=5袋）', row(/山さんが/)[3] === '5袋' && row(/山さんが/)[4] === '¥5,000' && !/テスト市/.test(row(/山さんが/)[5]), row(/山さんが/));
  T('3) 商品ではない行は数えない', !R.some(r => /60/.test(r[3])), R);
  T('4) TGC計 = 2,700+5,000+3,000', tot(/^TGC 計/) === '¥10,700', tot(/^TGC 計/));
  T('4) アルコ計 = 5,000+1,800+800、差引 = −2,700', tot(/^アルコ 計/) === '¥7,600' && tot(/^アルコ 差引/) === '¥4,900', [tot(/^アルコ 計/), tot(/^アルコ 差引/)]);
  T('5) 区分の無い商品はどちらの計にも入れず、最後に出して知らせる', R[R.length - 1][0] === '（未定）' && /なぞの商品/.test(R[R.length - 1][2]) && /区分の決まっていない商品/.test(d.data.note), R[R.length - 1]);
  T('5) 単価の無い原料・値段の無い商品を知らせる', /単価なし・要確認/.test(row(/味肉用/)[2]) && /単価の無い原料が0円/.test(d.data.note) && /「猪肉まん 2個」は値段が登録されていない/.test(d.data.note), d.data.note);
  T('6) 月の範囲は日本時間', urls.some(u => /product_movements/.test(u) && u.includes('2026-12-01T00:00:00+09:00') && u.includes('2026-12-31T23:59:59+09:00')) && urls.some(u => /\/orders\?/.test(u) && u.includes('delivery_date=gte.2026-12-01') && u.includes('delivery_date=lte.2026-12-31') && u.includes('status=neq.キャンセル')), urls.filter(u => /product_movements|orders/.test(u)));
  T('6) 店の名前をHTMLとして解釈しない', d.html.includes('テスト&lt;b&gt;道の駅') && !d.html.includes('<b>道の駅'), '');
  T('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  let pass = 0; results.forEach(([n, ok, g]) => { console.log((ok ? '✅' : '❌') + ' ' + n + (ok ? '' : '  → ' + g)); if (ok) pass++; });
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})();
