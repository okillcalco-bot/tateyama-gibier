// 買取: 振込をまとめる人（2026-12-03 沖「Aさんの振込にBさんの分も含めて。通知文でわかるようにして」）
//
//   ここで測ること（捕獲者・個体はすべて架空）
//     1. 算出ルールの payee_merge で、捕獲者Bの個体が支払先Aにまとまる（Bの支払先・通知書は出ない）
//     2. 期間外の個体はまとめない（開始日・終了日）
//     3. 個体ごとの支払先（purchase_payee）が入っていればそちらが優先
//     4. Aの通知書に「うち B様の捕獲分 n頭・金額を含みます」と、Bの個体番号の一覧が出る
//     5. 算出ルールの画面で読み書きできる（保存すると payee_merge に入る）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const RULES = { boar:{ female_rank_unit:{'並':100,'上':200,'極上':300}, male_unit:100, yield_ranks:[{rank:'A',min_pct:30,ratio:1,label:'3割以上'},{rank:'B',min_pct:20,ratio:0.5,label:'2〜3割'},{rank:'C',min_pct:10,ratio:0.3,label:'1〜2割'},{rank:'D',min_pct:0,ratio:0,label:'1割未満'}], weight_floor:true, min_weight_kg:20 }, deer:{unit:100,use_yield:true}, small:{price:1000,species:['キョン']}, pickup_fee:3000, source:'テスト',
  payee_merge:[{ hunter:'架空次郎', payee:'架空太郎', from:'', to:'2026-09-15', note:'振込をまとめる' }] };
const HUNTERS = [{ id:'h1', name:'架空太郎', city:'館山市' }, { id:'h2', name:'架空次郎', city:'館山市' }, { id:'h3', name:'架空三郎', city:'館山市' }];
const I = (n, hunter, date, extra) => Object.assign({ id:'x'+n, label_id:'TGC-08-T9'+String(n).padStart(2,'0'), species:'イノシシ', capture_date:date, capture_city:'館山市', capture_area:'宮下', hunter_name:hunter, sex:'オス', weight_total:40.5, meat_rank:'並', stopkill_pickup:false, intake_method:'持込', processing_done_at:'2026-09-30T00:00:00Z', buyback_amount:null }, extra||{});
const INDS = [I(1,'架空太郎','2026-06-01'), I(2,'架空次郎','2026-06-05'), I(3,'架空次郎','2026-07-10'), I(4,'架空次郎','2026-09-20'), I(5,'架空次郎','2026-06-20',{ purchase_payee:'架空三郎' }), I(6,'架空三郎','2026-08-01')];
const INV = INDS.map(i => ({ individual_id:i.label_id, weight:14, weight_kg:14 }));
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await b.newContext(); await ctx.addInitScript(() => sessionStorage.setItem('tg_role_v1','admin'));
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  const writes = [];
  await page.route('**/*', r => {
    const u = decodeURIComponent(r.request().url()), m = r.request().method();
    if (u.startsWith('file:')) return r.continue();
    const J = x => r.fulfill({ status:200, contentType:'application/json', body:JSON.stringify(x) });
    if (m !== 'GET') { if (/app_settings/.test(u)) writes.push(r.request().postDataJSON()); return J([]); }
    if (/app_settings.*buyback_notice_topics/.test(u)) return J([]);
    if (/app_settings/.test(u)) return J([{ key:'buyback_rules', value:RULES }]);
    if (/\/hunters/.test(u)) return J(HUNTERS);
    if (/\/individuals/.test(u)) return J(INDS);
    if (/\/inventory/.test(u)) return J(INV);
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../buyback.html')); await page.waitForTimeout(600);
  await page.selectOption('#fYear','8'); await page.selectOption('#fHalf','H1');
  await page.evaluate(() => { TOPICS.blocks = []; fillPeriod(); return runCalc(); }); await page.waitForTimeout(600);
  const out = []; const T = (n, ok, got) => out.push([n, !!ok, got == null ? '' : String(got)]);
  const r = await page.evaluate(() => D.result.payees.map(p => ({ payee:p.payee, labels:p.items.map(i => i.label.slice(-3)), pay:p.pay })));
  const A = r.find(p => p.payee === '架空太郎'), B = r.find(p => p.payee === '架空次郎'), C = r.find(p => p.payee === '架空三郎');
  T('1. 次郎の個体（期間内2頭）が太郎にまとまる', A && A.labels.join() === '901,902,903', JSON.stringify(r));
  T('2. 期間外（9/20）の次郎の個体は次郎のまま', B && B.labels.join() === '904', JSON.stringify(B));
  T('3. 個体の支払先（三郎）が入っていればそちらが優先', C && C.labels.includes('905') && C.labels.includes('906'), JSON.stringify(C));
  const html = await page.evaluate(() => { let o = ''; const w = window.open; window.open = () => ({ document:{ write:h => { o += h; }, close(){} } }); document.getElementById('nOne').value = '架空太郎'; printNotices(); window.open = w; return o; });
  const amt = await page.evaluate(() => { const p = D.result.payees.find(x => x.payee === '架空太郎'); return p.items.filter(i => i.hunter === '架空次郎').reduce((s, i) => s + i.price, 0); });
  T('4. 太郎の通知書に「うち 架空次郎様の捕獲分 2頭・金額を含みます」', html.includes(`うち 架空次郎様の捕獲分 2頭・${amt.toLocaleString()}円`), amt);
  T('4. 次郎の個体番号の一覧が出る', /架空次郎様の捕獲分（2頭）：T902・T903/.test(html), (html.match(/架空次郎様の捕獲分（[^<]*/) || [''])[0]);
  T('4. 太郎の通知書に三郎の分は出ない', !/架空三郎様の捕獲分/.test(html), '');
  await page.evaluate(() => showTab('rules'));
  const ta = await page.inputValue('#r_merge');
  T('5. 算出ルールの画面に出る', ta === '架空次郎,架空太郎,,2026-09-15,振込をまとめる', ta);
  await page.fill('#r_merge', '架空次郎,架空太郎,,2026-09-15,振込をまとめる\n架空三郎,架空太郎,2026-04-01,,テスト');
  await page.evaluate(() => rulesSave()); await page.waitForTimeout(300);
  const saved = (writes.find(w => w && w.value && w.value.payee_merge) || {}).value;
  T('5. 保存すると payee_merge に入る', saved && saved.payee_merge.length === 2 && saved.payee_merge[1].hunter === '架空三郎' && saved.payee_merge[1].from === '2026-04-01', JSON.stringify(saved && saved.payee_merge));
  T('JSエラーなし', errs.length === 0, errs.join(' / '));
  let pass = 0; for (const [n, ok, g] of out) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (g ? '  [' + g.slice(0, 200) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${out.length} passed`); await b.close(); process.exit(pass === out.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
