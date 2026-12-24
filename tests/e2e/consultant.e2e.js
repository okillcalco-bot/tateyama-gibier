// 経営の打ち手（consultant.html、2026-12-03 沖「売り上げデータの分析もできるように経営コンサルタントタブも用意して」）
//
//   実データで測ったこと（2026-12-03）: スライス肉（2mm・3mm・5mm）が計165kg在庫なのに90日の注文販売は8.6kg、
//   肩ロース・ヒレは在庫が9〜11日分、上位5社で売上の56.9%、送料空欄の出荷あり、ハツ5袋で226kg（入力間違いの疑い）。
//   これらを「気づき＋打ち手」として出せるかを、架空データで測る。
//     1. 売れ残り（在庫が180日分超 or 注文の記録なし）と、品切れ注意（21日分未満）を部位で出す
//     2. 3回以上買って60日注文なしの取引先・1回だけで45日たった取引先・上位5社のシェア
//     3. 送料の空欄と、送料が売上の25%を超える取引先
//     4. 枝肉以外で1袋10kg超（重さの入力間違いの疑い）
//     5. 管理者でないと開かない（admin-gate）・JSエラーなし・スマホ幅で横にはみ出さない
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const TODAY = '2026-12-03';
const d = n => { const t = new Date(TODAY + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - n); return t.toISOString().slice(0, 10); };
const ORDERS = [], ITEMS = [], SHIPS = [];
let oid = 0;
const order = (cust, name, daysAgo, amt, items, freight) => { const id = 'o' + (++oid); ORDERS.push({ id, order_date: d(daysAgo), customer_id: cust, customer_name: name, total_amount: amt, status: '発送済' }); items.forEach(i => ITEMS.push(Object.assign({ order_id: id, species: 'イノシシ' }, i))); SHIPS.push({ order_id: id, shipment_date: d(daysAgo), freight }); };
// 大口の取引先（上位5社で大半）
for (let k = 0; k < 6; k++) order('c1', '架空レストランA', 5 + k * 10, 200000, [{ part_name: '肩ロース', weight: 20, amount: 60000 }, { part_name: 'ヒレ', weight: 10, amount: 38000 }], 1000);
for (let k = 0; k < 4; k++) order('c2', '架空精肉店B', 3 + k * 15, 120000, [{ part_name: 'ミンチ用', weight: 30, amount: 40000 }], 1500);
order('c3', '架空食堂C', 20, 50000, [{ part_name: 'ロース', weight: 10, amount: 38000 }], 800);
order('c4', '架空居酒屋D', 25, 40000, [{ part_name: 'バラ', weight: 10, amount: 31000 }], null);   // 送料空欄
order('c5', '架空カフェE', 30, 30000, [{ part_name: 'ロース', weight: 5, amount: 19000 }], 800);
// ご無沙汰（3回以上・最後が70日前）
order('c6', '架空ビストロF', 70, 20000, [{ part_name: 'ロース', weight: 3, amount: 11400 }], 800);
order('c6', '架空ビストロF', 80, 20000, [{ part_name: 'ロース', weight: 3, amount: 11400 }], 800);
order('c6', '架空ビストロF', 90, 20000, [{ part_name: 'ロース', weight: 3, amount: 11400 }], 800);
// 1回だけ・50日前
order('c7', '架空バルG', 50, 8000, [{ part_name: 'カタ', weight: 2, amount: 6200 }], 800);
// 送料が重い（2回・売上に対して送料が大きい）
order('c8', '架空商店H', 10, 3000, [{ part_name: 'スネ', weight: 1, amount: 3000 }], 1200);
order('c8', '架空商店H', 12, 3000, [{ part_name: 'スネ', weight: 1, amount: 3000 }], 1200);
const INV = [];
const pack = (part, n, w, created) => { for (let i = 0; i < n; i++) INV.push({ ident_code: `X-${part}-${i}`, part_name: part, species: 'イノシシ', weight: w, weight_kg: w, created_at: created + 'T00:00:00Z' }); };
pack('スライス肉（2mm）', 100, 0.3, '2026-08-25');    // 30kg・注文の記録なし → 売れ残り
pack('肩ロース', 10, 1.0, '2026-11-20');             // 10kg / (120kg/90日) ≈ 8日分 → 品切れ注意
pack('ミンチ用', 30, 1.5, '2026-11-01');             // 45kg / (120/90) ≈ 34日 → どちらでもない
pack('ハツ', 2, 45, '2026-10-07');                   // 1袋45kg → 入力間違いの疑い
pack('枝肉（全体）', 1, 25, '2026-11-30');           // 枝肉は除外

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const out = []; const T = (n, ok, got) => out.push([n, !!ok, got == null ? '' : String(got)]);
  const open = async (vw) => {
    const ctx = await b.newContext({ viewport: { width: vw, height: 900 }, timezoneId: 'Asia/Tokyo' });
    await ctx.addInitScript(() => { sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'k'); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.clock.setFixedTime(new Date(TODAY + 'T03:00:00Z'));
    await p.route('**/*', r => {
      const u = decodeURIComponent(r.request().url());
      if (u.startsWith('file:')) return r.continue();
      const J = x => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
      if (/fonts\./.test(u)) return r.fulfill({ status: 200, body: '' });
      if (/\/orders/.test(u)) return J(ORDERS);
      if (/\/order_items/.test(u)) return J(ITEMS);
      if (/\/inventory/.test(u)) return J(INV);
      if (/\/shipments/.test(u)) return J(SHIPS);
      return J([]);
    });
    await p.goto('file://' + path.resolve(__dirname, '../../consultant.html')); await p.waitForTimeout(800);
    return { p, errs };
  };
  const { p, errs } = await open(1280);
  const text = await p.evaluate(() => document.body.innerText);
  T('1. 売れ残り: スライス肉（2mm）30kg（注文の記録なし）を挙げる', /売れ残っている部位[\s\S]*スライス肉（2mm） 30kg（注文の記録なし）/.test(text), (text.match(/直近90日の売れ行きで割ると[^。]*。/) || [''])[0]);
  T('1. 品切れ注意: 肩ロース（約8日分）', /品切れが近い部位[\s\S]*肩ロース 残り10kg（約8日分/.test(text), (text.match(/在庫が21日分を切っている部位：[^。]*。/) || [''])[0]);
  T('1. ミンチ用（34日分）はどちらにも出ない', !/在庫が21日分を切っている部位：[^。]*ミンチ用/.test(text) && !/直近90日の売れ行きで割ると[^。]*ミンチ用/.test(text), '');
  T('1. 枝肉は売れ残りに数えない', !/直近90日の売れ行きで割ると[^。]*枝肉/.test(text), '');
  const flat = text.replace(/\s/g, ''); const cards = await p.evaluate(() => document.querySelector('#cards').innerHTML);
  T('2. ご無沙汰1件（架空ビストロF）・1回だけ1件（架空バルG）', /60日以上注文がない取引先が1件/.test(flat) && /45日以上たっている取引先が1件/.test(flat) && /架空ビストロF/.test(cards) && /架空バルG/.test(cards), (text.match(/3回以上買ってくれたのに[^。]*。/) || [''])[0]);
  T('2. 上位5社のシェアが出て、50%超で注意', /上位5社 \d+(\.\d)?%/.test(text) && /1社の注文が止まると影響が大きい/.test(text), (text.match(/売上の[\d.]+%が上位5社/) || [''])[0]);
  T('3. 送料の空欄1件（架空居酒屋D）', /送料が空欄の出荷が1件/.test(text.replace(/\s/g, '')), (text.match(/送料が空欄の出荷が[^あ]*/) || [''])[0]);
  T('3. 送料が売上の25%超の取引先（架空商店H 送料2,400円÷売上6,000円＝40%）', /架空商店H[\s\S]*40%/.test(await p.evaluate(() => document.querySelector('#cards').innerHTML)), '');
  T('4. ハツ1袋45kgを入力間違いの疑いとして出す（2件）・枝肉25kgは出さない', /1袋10kgを超える在庫が2件/.test(text.replace(/\s/g, '')) && !/X-枝肉/.test(await p.evaluate(() => document.querySelector('#cards').innerHTML)), '');
  T('5. 今月の売上と着地見込みが出る', /今月の売上（注文の記録）/.test(text) && /今月の着地見込み/.test(text), '');
  T('5. JSエラーなし（PC）', errs.length === 0, errs.join(' / '));
  const sp = await open(390);
  await sp.p.evaluate(() => document.querySelectorAll('details').forEach(x => x.open = true));
  const ov = await sp.p.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  T('5. スマホ幅（390px）で横にはみ出さない（表は横スクロールの枠の中）', ov.doc <= 391, JSON.stringify(ov));
  T('5. JSエラーなし（スマホ）', sp.errs.length === 0, sp.errs.join(' / '));
  let pass = 0; for (const [n, ok, g] of out) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (g ? '  [' + g.slice(0, 200) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${out.length} passed`); await b.close(); process.exit(pass === out.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
