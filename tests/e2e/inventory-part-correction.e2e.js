// ラベルの部位の訂正と、精肉の「骨付き」の戻し忘れ防止（2026-12-07 沖）
//   「この日の精肉が『骨付き』が入ったままだったみたいだから出荷するときに訂正するようにして。
//    骨付きロースを1本出したと思うから訂正を忘れてたんだと思う」
//   実測: 個体1頭（12/4）で、骨付きロースの次から12パックが「骨付き ○○」で登録されていた。
//
//   ここで測ること（在庫・取引先はすべて架空）
//     1. 訂正リスト（app_settings.inventory_part_corrections）にあるパックを注文なし出荷で読むと、部位名が正しい名前になる
//     2. ラベルと違うことを消えない警告で知らせる（貼り替えの案内）
//     3. 出荷の明細は正しい部位名で入り、単価は骨付きの値引き（−300円）をしない。単価の出どころに訂正の旨を書く
//     4. 訂正リストに無いパックはそのまま
//     5. 訂正リストを読めないときは黙らず知らせ、ラベルの部位のまま扱う
//     6. 精肉: 骨付きで1パック登録したあと別の部位を選ぶと「骨付き」が OFF に戻る。同じ部位を続けるとき・部位を選ぶ前に ON にしたときは ON のまま
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

const INV = {
  'X-MOT': { id: 'inv-mot', ident_code: 'TGC-08-T999-MOT', part_name: '骨付き モモ（シンタマ）', weight: 0.48, species: 'イノシシ', individual_id: 'TGC-08-T999', status: '在庫', grade: '並' },
  'X-RO': { id: 'inv-ro', ident_code: 'TGC-08-T999-RO', part_name: '骨付き ロース', weight: 2.0, species: 'イノシシ', individual_id: 'TGC-08-T999', status: '在庫', grade: '並' },
};
const FIX = { list: [{ inventory_id: 'inv-mot', ident_code: 'TGC-08-T999-MOT', from: '骨付き モモ（シンタマ）', to: 'モモ（シンタマ）', reason: 'テスト' }] };
const PM = [
  { id: 'a', species: 'イノシシ', part_name: 'モモ', grade: '並', price_standard: 3250 },
  { id: 'b', species: 'イノシシ', part_name: 'ロース', grade: '並', price_standard: 3800 },
];

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.addInitScript(() => {
    try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {}
    window.alert = () => {}; window.confirm = () => true;
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const net = { fixFail: false }; const posted = [];
  await page.route('**/*', rt => {
    const req = rt.request(); const url = decodeURIComponent(req.url()); const m = req.method();
    if (url.startsWith('file:')) return rt.continue();
    if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    const J = (x, s) => rt.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(x) });
    const table = url.split('/rest/v1/')[1].split('?')[0];
    if (/rpc\/staff_lookup_customer_id/.test(url)) return J('cust-1');
    if (/rpc\//.test(url)) return J(null);
    if (m !== 'GET') { posted.push({ table, m, body: req.postData() }); if (table === 'orders' && m === 'POST') return J([{ id: 'ord-1' }]); return J([]); }
    if (table === 'app_settings' && /inventory_part_corrections/.test(url)) return net.fixFail ? J({ message: 'テスト用の失敗' }, 503) : J([{ value: FIX }]);
    if (table === 'inventory') { const k = Object.keys(INV).find(k => url.includes(INV[k].ident_code)); return J(k ? [Object.assign({}, INV[k])] : []); }
    if (table === 'price_master') return J(PM);
    if (table === 'customers') return J([{ id: 'cust-1', name: '架空食堂', price_rank: 'standard', notes: '' }]);
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../index.html'));
  await page.waitForTimeout(900);

  // 1〜2
  await page.evaluate(async () => { shipDirectItems = []; document.getElementById('ship-direct-code').value = 'TGC-08-T999-MOT'; await shipDirectScan(); });
  await page.waitForTimeout(300);
  const it = await page.evaluate(() => shipDirectItems.map(i => ({ p: i.part_name, l: i._labelPart })));
  T('1. 訂正リストのパックは正しい部位名で入る', it.length === 1 && it[0].p === 'モモ（シンタマ）' && it[0].l === '骨付き モモ（シンタマ）', JSON.stringify(it));
  const warn = await page.evaluate(() => document.body.innerText);
  T('2. ラベルと違うことを知らせ、貼り替えを案内する', /ラベルは「骨付き モモ（シンタマ）」ですが、正しい部位は「モモ（シンタマ）」/.test(warn) && /ラベルを貼り替えて/.test(warn), '');

  // 4
  await page.evaluate(async () => { document.getElementById('ship-direct-code').value = 'TGC-08-T999-RO'; await shipDirectScan(); });
  await page.waitForTimeout(300);
  const it2 = await page.evaluate(() => shipDirectItems.map(i => i.part_name));
  T('4. 訂正リストに無いパック（本当の骨付きロース）はそのまま', it2[1] === '骨付き ロース', JSON.stringify(it2));

  // 3
  posted.length = 0;
  await page.evaluate(async () => { await recordDirectShipment(shipDirectItems.slice(), '架空食堂', {}); });
  await page.waitForTimeout(300);
  const oi = posted.filter(p => p.table === 'order_items').flatMap(p => JSON.parse(p.body));
  const mot = oi.find(x => x.inventory_id === 'inv-mot'), ro = oi.find(x => x.inventory_id === 'inv-ro');
  T('3. 明細は正しい部位名で入る', mot && mot.part_name === 'モモ（シンタマ）', mot && mot.part_name);
  T('3. 単価は骨付きの値引きをしない（モモ並 3,250円）', mot && mot.unit_price === 3250 && mot.amount === Math.round(0.48 * 3250), mot && `${mot.unit_price} / ${mot.amount}`);
  T('3. 単価の出どころに訂正の旨を書く', mot && /ラベルの部位「骨付き モモ（シンタマ）」は誤り/.test(mot.price_source || ''), mot && mot.price_source);
  T('4. 本当の骨付きロースは 3,800−300＝3,500円のまま', ro && ro.unit_price === 3500, ro && ro.unit_price);

  // 5
  net.fixFail = true;
  await page.evaluate(async () => { invPartFixCache = { at: 0, list: [] }; shipDirectItems = []; document.getElementById('ship-direct-code').value = 'TGC-08-T999-MOT'; await shipDirectScan(); });
  await page.waitForTimeout(300);
  const it3 = await page.evaluate(() => shipDirectItems.map(i => i.part_name));
  const body3 = await page.evaluate(() => document.body.innerText);
  T('5. 訂正リストを読めないと知らせ、ラベルの部位のまま', it3[0] === '骨付き モモ（シンタマ）' && /部位の訂正リストを読めませんでした/.test(body3), JSON.stringify(it3));
  net.fixFail = false;

  // 6
  const pm = await page.evaluate(() => {
    const a = PM_PARTS[0].id, b = PM_PARTS[1].id, out = {};
    pmSelectedPart = null; pmBoneIn = true; pmBoneUsedPartId = null;
    pmSelectPart(a); out.beforeRegister = pmBoneIn;           // 部位を選ぶ前に ON → ON のまま
    pmBoneUsedPartId = a;                                      // 骨付きで a を1パック登録した
    pmSelectPart(a); out.samePart = pmBoneIn;                  // 同じ部位を続ける → ON のまま
    pmSelectPart(b); out.otherPart = pmBoneIn;                 // 別の部位 → OFF
    out.btn = document.getElementById('pmBoneBtn').textContent;
    return out;
  });
  T('6. 部位を選ぶ前に ON にしたときは ON のまま', pm.beforeRegister === true, JSON.stringify(pm));
  T('6. 骨付きで登録した部位を続けるときは ON のまま', pm.samePart === true, '');
  T('6. 骨付きで登録したあと別の部位を選ぶと OFF に戻る（ボタンの表示も）', pm.otherPart === false && /OFF/.test(pm.btn), pm.btn);
  T('ページエラーなし', errors.length === 0, errors.join(' | '));

  let fail = 0;
  for (const [n, ok, got] of results) { console.log(`${ok ? 'PASS' : 'FAIL'} : ${n}${got ? '  [' + got + ']' : ''}`); if (!ok) fail++; }
  console.log(`${results.length - fail}/${results.length} passed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
