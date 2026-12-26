// 送り状データ（ヤマト B2クラウド・佐川 e飛伝Ⅲ）（2026-12-26 沖「送り状を出せるようにして欲しい」）
//
//   これまで: 注文から開くと住所が空、並びは独自、区分は「冷凍」「発払い」という言葉のまま、文字コードもUTF-8で、
//   どちらのソフトにもそのままは取り込めなかった。
//
//   ここで測ること（名前・住所・電話・コードはすべて架空）
//     1. 項目の数と位置（ヤマト97・佐川74）、区分の値、日付の形
//     2. 長い住所・名前の分け方、印刷できない文字、足りない欄は止めて理由を出す
//     3. 画面: 注文のお届け先 → 顧客台帳 の順で住所が入る。取りに来た分・番号ずみの分は出ない
//     4. 出てきたファイルを Shift_JIS で読み直すと、行数と中身が合う。直していない行があれば1件も出さない
//     5. 読み込み失敗を「荷物なし」に見せない／スマホの幅ではみ出さない／ページエラーなし
//     6. 受発注管理のボタンはこの画面を開く
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path'), fs = require('fs');
const W = require('../../waybill-core.js');
const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : typeof got === 'string' ? got : JSON.stringify(got)]);
const ORG = { org_name: '架空センター', org_address: '千葉県架空市北1-1', org_phone: '0400-00-0000', org_postal: '290-0000' };
const V = o => Object.assign({ code: 'DIR-20261225-101112', name: '架空食堂', honorific: '御中', postal: '', address: '〒100-0001 東京都千代田区架空1-2-3', building: '', phone: '03-0000-0000', temp: '冷凍', pay: '元払い', count: 1, shipDate: '2026-12-26', deliveryDate: '2026-12-27', time: '0812', item: '冷凍ジビエ肉' }, o);
const at = (r, n) => r.row[n - 1], Y = (o, b) => W.build('ヤマト', V(o), ORG, { yamatoBill: b == null ? '123456789012' : b }), S = o => W.build('佐川', V(o), ORG);
const parse = t => t.split('\r\n').filter(Boolean).map(l => { const o = []; let c = '', q = false; for (let i = 0; i < l.length; i++) { const x = l[i]; if (q) { if (x === '"') { if (l[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"') q = true; else if (x === ',') { o.push(c); c = ''; } else c += x; } o.push(c); return o; });

(async () => {
  // 1. 並びと値
  const pos = (L, n, i) => L.indexOf(n) + 1 === i;
  T('1. ヤマト97項目・佐川74項目', W.YAMATO.length === 97 && W.SAGAWA.length === 74, [W.YAMATO.length, W.SAGAWA.length]);
  T('1. ヤマトの位置（時間帯7・会社14・発行枚数38・投函予定87）', pos(W.YAMATO, '配達時間帯', 7) && pos(W.YAMATO, 'お届け先会社・部門１', 14) && pos(W.YAMATO, '発行枚数', 38) && pos(W.YAMATO, '投函予定メール利用区分', 87));
  T('1. 佐川の位置（荷札品名11=41・クール44・配達日45・元着58・出荷日61）', pos(W.SAGAWA, '荷札品名１１', 41) && pos(W.SAGAWA, 'クール便指定', 44) && pos(W.SAGAWA, '配達日', 45) && pos(W.SAGAWA, '元着区分', 58) && pos(W.SAGAWA, '出荷日', 61));
  const y = Y({ count: 3 });
  T('1. ヤマト: 発払0・冷凍1・日付は / 区切り・3枚・請求先と運賃01', y.ok && at(y, 2) === '0' && at(y, 3) === '1' && at(y, 5) === '2026/12/26' && at(y, 6) === '2026/12/27' && at(y, 7) === '0812' && at(y, 38) === '3' && at(y, 40) === '123456789012' && at(y, 42) === '01', y);
  T('1. ヤマト: 住所から郵便番号を分ける', at(y, 11) === '100-0001' && at(y, 12) === '東京都千代田区架空1-2-3' && at(y, 16) === '架空食堂' && at(y, 18) === '御中', [at(y, 11), at(y, 12)]);
  const y2 = Y({ temp: '冷蔵', pay: '着払い' }, '');
  T('1. ヤマト: 冷蔵2・着払5は請求先コードが要らない', y2.ok && at(y2, 3) === '2' && at(y2, 2) === '5' && at(y2, 40) === '' && at(y2, 42) === '', y2.errors);
  T('1. ヤマト: 元払いは請求先コードが無ければ止める', !Y({}, '').ok);
  const s = S({ count: 4, time: '1416' });
  T('1. 佐川: 冷凍003・元払1・時間14・日付は続き数字・4個', s.ok && at(s, 44) === '003' && at(s, 58) === '1' && at(s, 46) === '14' && at(s, 45) === '20261227' && at(s, 61) === '20261226' && at(s, 42) === '4', s);
  T('1. 佐川: 冷蔵002・常温001・着払2・午前中01', at(S({ temp: '冷蔵' }), 44) === '002' && at(S({ temp: '常温' }), 44) === '001' && at(S({ pay: '着払い' }), 58) === '2' && at(S({}), 46) === '01');
  T('1. 佐川: 管理番号は16字まで・別の注文と重ならない', at(s, 10) === '20261225-101112' && W.sagawaCode('DIR-20261225-101112-2') !== W.sagawaCode('DIR-20261225-101112') && W.sagawaCode('DIR-20261225-101112-2').length <= 16, [at(s, 10), W.sagawaCode('DIR-20261225-101112-2')]);
  // 2. 長さ・文字・不足
  const long = '東京都架空区長い町の名前がつづく架空の町一丁目北123-45-678 架空ロイヤルハイツ東棟1203', yl = Y({ address: '〒1000001 ' + long }), sl = S({ address: '〒1000001 ' + long });
  T('2. 長い住所: 建物名の欄へ送り、1字も落とさない', yl.ok && W.width(at(yl, 12)) <= 64 && W.width(at(yl, 13)) <= 32 && (at(yl, 12) + at(yl, 13)).replace(/\s/g, '') === long.replace(/\s/g, ''), [at(yl, 12), at(yl, 13), yl.errors]);
  T('2. 佐川は3行に分け、番地の途中で切らない', sl.ok && [5, 6, 7].every(n => W.width(at(sl, n)) <= 32) && [5, 6, 7].map(n => at(sl, n)).join('').replace(/\s/g, '') === long.replace(/\s/g, '') && [5, 6, 7].some(n => at(sl, n).includes('123-45-678')), [5, 6, 7].map(n => at(sl, n)));
  const full = '東京都' + 'あ'.repeat(20) + '1-2-3 ' + 'い'.repeat(20), yf = Y({ address: '〒1000001 ' + full }), sf = S({ address: '〒1000001 ' + full });
  T('2. ぎりぎり入る長さは、詰めて全部入れる', yf.ok && sf.ok && (at(yf, 12) + at(yf, 13)).replace(/\s/g, '') === full.replace(/\s/g, '') && [5, 6, 7].map(n => at(sf, n)).join('').replace(/\s/g, '') === full.replace(/\s/g, ''), [yf.errors, sf.errors, at(yf, 12), at(yf, 13)]);
  T('2. 長すぎる住所は切り捨てずに止める', !Y({ address: '〒1000001 東京都' + 'あ'.repeat(60) }).ok && !S({ address: '〒1000001 東京都' + 'あ'.repeat(60) }).ok);
  const yn = Y({ name: '架空フードサービス株式会社レストラン事業部第二課' });
  T('2. 長い名前は会社名の欄へ', yn.ok && at(yn, 14) === '架空フードサービス株式会社レストラン事業部第二課' && at(yn, 16) === 'ご担当者' && at(yn, 18) === '様', [at(yn, 14), at(yn, 16), yn.errors]);
  for (const [n, o, re] of [['住所', { address: '' }, /住所がありません/], ['電話', { phone: '' }, /電話番号がありません/], ['電話の桁', { phone: '03-000' }, /桁/], ['郵便番号', { address: '東京都千代田区架空1' }, /郵便番号/], ['名前', { name: '' }, /名前/], ['希望日が前', { deliveryDate: '2026-12-25' }, /より前/], ['個数0', { count: 0 }, null]]) {
    const e = Y(o).errors.join(); if (re) T('2. ' + n + 'の不足・誤りを言う', re.test(e), e);
  }
  T('2. 印刷できない文字は名指しで止める', /「𠮷」/.test(Y({ name: '𠮷田食堂' }).errors.join()) && Y({ name: '髙﨑食堂〜本店' }).ok, Y({ name: '髙﨑食堂〜本店' }).errors);
  T('2. 全角の郵便番号・電話・ダッシュも読む', at(Y({ address: '〒１００－０００１　東京都千代田区架空１－２' , phone: '０９０－００００－００００' }), 11) === '100-0001' && at(Y({ phone: '０９０－００００－００００' }), 9) === '090-0000-0000');

  // 3〜5. 画面
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const cust = (n, o) => Object.assign({ name: n, address: '〒1000001 東京都千代田区架空1-1', building: '', phone: '0300000000', honorific: '御中', default_carriers: null }, o);
  const ord = (id, o) => Object.assign({ id, order_code: 'DIR-20261225-1000' + id.slice(-2), status: '発送済', customer_name: '注文の名前', delivery_date: null, delivery_time_zone: '0000', delivery_address: null, delivery_name: null, delivery_phone: null, customers: cust('架空食堂') }, o);
  const net = { fail: false,
    orders: [ord('o01', { status: '受注', order_code: 'ORD-0001', delivery_time_zone: '1618', delivery_address: '大阪府大阪市架空区2-2', delivery_postal: '530-0001', delivery_name: '贈り先 花子', delivery_phone: '0600000000', customers: cust('注文した人') })],
    shipments: [
      { id: 's1', shipment_date: today, carrier: 'ヤマト', is_cool: true, package_count: 2, notes: '直販', orders: ord('o11', { customers: cust('一号店') }) },
      { id: 's2', shipment_date: today, carrier: '佐川', is_cool: true, package_count: 1, notes: '着払い・送料なし', orders: ord('o12', { customers: cust('二号店', { honorific: '様' }) }) },
      { id: 's3', shipment_date: today, carrier: null, is_cool: null, package_count: null, notes: '取りに来た', orders: ord('o13') },
      { id: 's4', shipment_date: today, carrier: 'ヤマト', is_cool: true, package_count: 1, notes: '送り状番号: 1234-5678-9012', orders: ord('o14') },
      { id: 's5', shipment_date: today, carrier: '佐川', is_cool: true, package_count: 1, notes: '', orders: ord('o15', { customers: cust('住所なし商店', { address: null, phone: null }) }) }] };
  const open = async (file, vp) => {
    const ctx = await browser.newContext({ viewport: vp || { width: 390, height: 844 }, acceptDownloads: true });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} window.alert = () => {}; window.confirm = () => true; window.prompt = () => null;
      const ck = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl = this.download; return ck.call(this); }; });
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message)); const writes = [];
    await page.route('**/*', rt => {
      const q = rt.request(), url = decodeURIComponent(q.url()), m = q.method(); if (url.startsWith('file:')) return rt.continue();
      const J = (x, st) => rt.fulfill({ status: st || 200, contentType: 'application/json', body: JSON.stringify(x) });
      if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
      const t = url.split('/rest/v1/')[1].split('?')[0];
      if (m !== 'GET' && !/^rpc\//.test(t)) { writes.push(m + ' ' + t); return J([]); }
      if (t === 'org_settings') return J(Object.entries(ORG).map(([key, value]) => ({ key, value })));
      if (t === 'orders' && /customers\(/.test(url)) return net.fail ? J({ message: 'テスト用の通信失敗' }, 503) : J(/id=eq\./.test(url) ? net.orders.filter(o => url.includes('id=eq.' + o.id)) : net.orders);
      if (t === 'shipments' && /customers\(/.test(url)) return J(net.shipments);
      return J([]);
    });
    await page.goto('file://' + path.resolve(__dirname, '../../' + file)); await page.waitForTimeout(900); return { ctx, page, errors, writes };
  };
  const { ctx, page, errors, writes } = await open('index.html');
  await page.evaluate(() => document.querySelector('[data-tab="shipping"]').click()); await page.waitForTimeout(500);
  T('3. 出荷タブの上のほうにボタンがある', await page.evaluate(() => { const b = document.getElementById('wb-open'); return b && b.getBoundingClientRect().width > 0 && b.closest('#panel-shipping'); }));
  await page.click('#wb-open'); await page.waitForTimeout(700);
  const names = () => page.evaluate(() => WB.rows.map(r => r.name)), txt = () => page.evaluate(() => document.getElementById('wb-box').innerText);
  T('3. 注文1＋送る出荷3が並ぶ（取りに来た・番号ずみは出ない）', JSON.stringify(await names()) === JSON.stringify(['贈り先 花子', '一号店', '二号店', '住所なし商店']), await names());
  T('3. 出していない分の数を言う', /番号がもう入っている 1件/.test(await txt()) && /取りに来た・持って行った 1件/.test(await txt()));
  const rows = await page.evaluate(() => WB.rows);
  T('3. 注文のお届け先が台帳より先', rows[0].address === '大阪府大阪市架空区2-2' && rows[0].phone === '0600000000' && rows[0].time === '1618' && rows[0].honorific === '様', rows[0]);
  T('3. お届け先が無ければ台帳から', /東京都千代田区架空1-1/.test(rows[1].address) && rows[1].count === 2 && rows[1].honorific === '御中', rows[1]);
  T('3. 着払いは備考から', rows[2].pay === '着払い' && rows[1].pay === '元払い');
  T('3. 住所の無い行は赤で理由を出す', await page.evaluate(() => /住所がありません/.test(document.querySelector('[data-key="ss5"] [role=alert]').innerText)));
  // 4. ファイル
  let dl = 0; page.on('download', () => dl++);
  await page.click('#wb-s'); await page.waitForTimeout(300);
  T('4. 佐川: 直していない行があれば1件も出さない', dl === 0 && /まだ出していません/.test(await txt()) && /住所なし商店/.test(await page.evaluate(() => document.getElementById('wb-err').innerText)), dl);
  await page.click('#wb-y'); await page.waitForTimeout(300);
  T('4. ヤマト: 請求先コードが無ければ出さずに言う', dl === 0 && /請求先コード/.test(await page.evaluate(() => document.getElementById('wb-err').innerText)));
  await page.fill('#wb-bill', '１２３-456789'); await page.dispatchEvent('#wb-bill', 'change'); await page.waitForTimeout(100);
  const get = async sel => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.click(sel)]); return { name: await page.evaluate(() => window.__dl), rows: parse(new TextDecoder('shift_jis', { fatal: true }).decode(fs.readFileSync(await d.path()))) }; };
  const fy = await get('#wb-y');
  T('4. ヤマトのファイル: 見出し＋2件・全行97項目・Shift_JIS', fy.rows.length === 3 && fy.rows.every(r => r.length === 97) && fy.rows[0][0] === 'お客様管理番号' && /^ヤマト送り状_\d{8}_\d{4}_2件\.csv$/.test(fy.name), [fy.name, fy.rows.map(r => r.length)]);
  T('4. ヤマトの中身: 住所・電話・2枚・請求先・差出人', fy.rows[1][11] === '大阪府大阪市架空区2-2' && fy.rows[1][10] === '530-0001' && fy.rows[1][6] === '1618' && fy.rows[2][15] === '一号店' && fy.rows[2][37] === '2' && fy.rows[2][39] === '123456789' && fy.rows[2][24] === ORG.org_name, fy.rows[2]);
  T('4. 出した行は「出力ずみ」になり印が外れる', await page.evaluate(() => WB.rows.filter(r => r.done).length === 2 && WB.rows.filter(r => r.sel && r.carrier === 'ヤマト').length === 0) && /データ出力ずみ/.test(await txt()));
  await page.evaluate(() => { wbEdit(3, 'address', '〒1000002 東京都架空区9-9'); wbEdit(3, 'phone', '0311112222'); });
  const fs_ = await get('#wb-s');
  T('4. 佐川のファイル: 直したら出る・全行74項目・着払2', fs_.rows.length === 3 && fs_.rows.every(r => r.length === 74) && fs_.rows[1][57] === '2' && fs_.rows[2][57] === '1' && fs_.rows[2][4] === '東京都架空区9-9' && fs_.rows[2][3] === '100-0002', fs_.rows);
  T('4. データベースには何も書かない', !writes.filter(w => /orders|shipments|customers/.test(w)).length, writes);
  await page.evaluate(() => waybillOpenBatch()); await page.waitForTimeout(600);
  T('4. 開き直しても「出力ずみ」が残り、二重に出にくい', await page.evaluate(() => WB.rows.every(r => r.done && !r.sel)));
  // 5. 見た目・失敗
  await page.evaluate(() => { WB.rows.forEach(r => { r.open = true; }); wbRender(); });
  const over = await page.evaluate(() => { const b = document.getElementById('wb-box').getBoundingClientRect(); return [...document.querySelectorAll('#wb-box *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > b.right + 1 || r.left < b.left - 1); }).length + (document.getElementById('waybillModal').scrollWidth > innerWidth ? 100 : 0); });
  T('5. スマホの幅ではみ出さない（届け先を開いた状態）', over === 0, over);
  if (process.env.SHOT) { await page.evaluate(() => { WB.rows.forEach((r, i) => { r.open = i === 0; r.sel = true; r.done = null; }); wbRender(); }); await page.screenshot({ path: process.env.SHOT }); }
  net.fail = true; await page.evaluate(() => waybillOpenBatch()); await page.waitForTimeout(600);
  T('5. 読み込み失敗を「荷物なし」に見せない', /読み込めませんでした/.test(await txt()) && !/荷物はありません/.test(await txt())); net.fail = false;
  await page.evaluate(() => { customersRegData = [{ id: 'c9', code: 'C009', name: '台帳だけの店', address: '〒1000003 東京都架空区3', phone: '0300000003', honorific: '御中' }]; waybillOpenFromCustomer('c9'); }); await page.waitForTimeout(400);
  T('3. 顧客台帳からも1件で開ける', (await names()).join() === '台帳だけの店');
  await page.evaluate(() => waybillOpenFromOrder('o01')); await page.waitForTimeout(500);
  T('3. 注文のボタンからはその1件', (await names()).join() === '贈り先 花子', await names());
  T('5. ページエラーなし', !errors.length, errors); await ctx.close();
  // 6. 受発注管理から
  const a = await open('order-admin.html', { width: 1200, height: 800 });
  const oa = await a.page.evaluate(() => ({ fn: typeof openWaybill, old: typeof window.generateB2CSVFromOrders, btn: !!document.querySelector('[onclick="openWaybill()"]') }));
  T('6. 受発注管理のボタンは業務アプリの画面を開く', oa.fn === 'function' && oa.old === 'undefined' && oa.btn, oa); await a.ctx.close();
  const h = await open('index.html?tab=shipping&waybill=o01'); await h.page.waitForTimeout(1200);
  T('6. 引き継いだ注文の送り状が開く', await h.page.evaluate(() => WB.rows.length === 1 && WB.rows[0].name === '贈り先 花子' && !/waybill=/.test(location.href)) && !h.errors.length, h.errors); await h.ctx.close();
  await browser.close();
  let ng = 0; results.forEach(([n, ok, g]) => { if (!ok) ng++; console.log((ok ? '✅ ' : '❌ ') + n + (ok ? '' : '  → ' + String(g).slice(0, 400))); });
  console.log(`\n${results.length - ng}/${results.length} 合格`); process.exit(ng ? 1 : 0);
})();
