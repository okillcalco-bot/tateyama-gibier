// 買取金の通知書に「毎回入れるお知らせ」＋ A4・1枚の振込表（buyback.html、2026-12-02）
//
//   きっかけ: 沖「上半期の捕獲状況・豚熱の状況・LINE公式アカウントへの登録を促す。毎回入れたいネタをデータから
//   入れられるようにしたい。ページ数は少ないほどいい」「買取金額を振り込むための表をA4で1枚だけ。文字が小さくてもOK。
//   誰にいくら振り込むか。銀行ごとにソートできて、金額がいくらかすぐわかる。チェックも容易」
//
//   ここで測ること（実際にPDFにして測る。捕獲者・銀行・口座はすべて架空）
//     1. 既定の文面（豚熱が【 】のまま・LINEのURLなし）では印刷させず、理由を画面に出す
//     2. 直すと印刷でき、{受入頭数}{獣種別}{月別}{支払先}{あなたの頭数} に計算結果が入る（{ } が残らない）
//     3. お知らせを入れても通知書は1枚か2枚（本文に明細を入れるかは印刷画面で高さを測って決める）。1枚目が割れない・余白を守る
//        長い文面（豚熱の文）でも割れない（2026-12-02: 決め打ちの6頭では5・6頭の人が2枚目に割れた）
//     4. LINEのQRを読み取ると入れたURLになる
//     5. 振込表: 93人・20銀行が A4 1枚（左右2段・6.5pt以上）。全員の名前と金額、銀行の見出しは1回だけ（件数・小計つき）、小計の和＝合計
//        金額は他の列より大きい文字。口座未登録は最後に赤で。金額順に並べ替えもできる
//     6. 保存は app_settings の buyback_notice_topics へ
const pw = (() => { try { return require('/opt/node22/lib/node_modules/playwright'); } catch (e) { return require('playwright'); } })();
const { chromium } = pw;
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const RULES = { boar:{ female_rank_unit:{'並':100,'上':200,'極上':300}, male_unit:100, yield_ranks:[{rank:'A',min_pct:30,ratio:1,label:'3割以上'},{rank:'B',min_pct:20,ratio:0.5,label:'2〜3割'},{rank:'C',min_pct:10,ratio:0.3,label:'1〜2割'},{rank:'D',min_pct:0,ratio:0,label:'1割未満'}], weight_floor:true, min_weight_kg:20 }, deer:{unit:100,use_yield:true}, small:{price:1000,species:['キョン','アライグマ','ハクビシン','タヌキ','ノウサギ']}, pickup_fee:3000, source:'テスト' };
// 支払先 93人・銀行 20（架空）。先頭9人は頭数で組み方が変わる境目、残りは1〜6頭
const NS = [1, 5, 6, 7, 12, 13, 30, 31, 79];
const HUNTERS = [], INDS = [];
for (let k = 0; k < 93; k++) {
  const name = `架空捕獲者${String(k + 1).padStart(2, '0')}`;
  const noAcc = k === 92;   // 1人だけ口座未登録
  HUNTERS.push({ id: 'h' + k, name, furigana: 'かくうほかくしゃ' + (k + 1), payee_no: k + 1, city: k % 3 ? '館山市' : '南房総市',
    bank_name: noAcc ? null : `テスト第${(k % 20) + 1}銀行`, bank_branch: noAcc ? null : (k % 30 === 0 ? `架空第${(k % 4) + 1}支店（店番号${100 + k}）出張所テスト分室` : `架空${(k % 4) + 1}支店`), account_type: '普通',
    account_number: noAcc ? null : String(9000000 + k), account_holder: k % 3 === 0 ? `カクウホカクシャタロウ${k + 1}` : `ｶｸｳ ﾎｶｸｼｬ${k + 1}` });
  const n = k < NS.length ? NS[k] : 1 + (k % 6);
  for (let i = 1; i <= n; i++) INDS.push({ id: `x${k}_${i}`, label_id: `TGC-08-T${String(k + 1).padStart(2, '0')}${String(i).padStart(3, '0')}`,
    species: i % 7 === 0 ? 'キョン' : (i % 11 === 0 ? 'シカ' : (i % 13 === 0 ? 'アライグマ' : (i % 17 === 0 ? 'ハクビシン' : (i % 19 === 0 ? 'ノウサギ' : 'イノシシ')))), capture_date: `2026-${String(4 + (i % 6)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
    capture_city: k % 3 ? '館山市' : '南房総市', capture_area: '宮下', hunter_name: name, sex: i % 2 ? 'オス' : 'メス', weight_total: 30 + (i % 50) + 0.5,
    meat_rank: i % 3 ? '並' : '上', stopkill_pickup: false, intake_method: '持込', processing_done_at: '2026-09-30T00:00:00Z', buyback_amount: null });
}
const INV = INDS.map(i => ({ individual_id: i.label_id, weight: 12, weight_kg: 12 }));
const LINE_URL = 'https://lin.ee/TestOnly0';

const MEASURE = `
import pymupdf, json, sys
d = pymupdf.open(sys.argv[1]); mm = 25.4/72; out = []
for p in d:
    W, H = p.rect.width, p.rect.height
    blocks = [b for b in p.get_text('blocks') if b[4].strip()]
    spans = []
    for b in p.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            for x in l['spans']:
                if x['text'].strip(): spans.append({'y0': x['bbox'][1]*mm, 'size': x['size'], 'text': x['text']})
    out.append({'left': min(b[0] for b in blocks)*mm, 'top': min(b[1] for b in blocks)*mm, 'right': (W-max(b[2] for b in blocks))*mm, 'bottom': (H-max(b[3] for b in blocks))*mm, 'text': p.get_text(), 'spans': spans} if blocks else {'left':999,'top':999,'right':999,'bottom':999,'text':'','spans':[]})
print(json.dumps(out))
`;

(async () => {
  const outDir = process.env.DOC_TEST_OUT || require('os').tmpdir();
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await browser.newContext(); await ctx.addInitScript(() => sessionStorage.setItem('tg_role_v1', 'admin'));
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const writes = [];
  await page.route('**/*', r => {
    const u = decodeURIComponent(r.request().url()), m = r.request().method();
    if (u.startsWith('file:')) return r.continue();
    if (/fonts\./.test(u)) return r.fulfill({ status: 200, body: '' });
    const J = x => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (m !== 'GET') { if (/app_settings/.test(u)) writes.push({ m, u, b: r.request().postDataJSON() }); return J([]); }
    if (/app_settings.*buyback_notice_topics/.test(u)) return J([]);
    if (/app_settings/.test(u)) return J([{ key: 'buyback_rules', value: RULES }]);
    if (/\/hunters/.test(u)) return J(HUNTERS);
    if (/\/individuals/.test(u)) return J(/capture_date=gte\.2025/.test(u) ? INDS.slice(0, 400).map(i => ({ label_id: i.label_id.replace('-08-', '-07-'), species: i.species })) : INDS);
    if (/\/inventory/.test(u)) return J(INV);
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../buyback.html'));
  await page.waitForTimeout(700);
  await page.selectOption('#fYear', '8'); await page.selectOption('#fHalf', 'H1');
  await page.evaluate(() => { fillPeriod(); return runCalc(); });
  await page.waitForTimeout(800);

  const results = []; const T = (n, ok, got) => results.push([n, ok, got == null ? '' : String(got)]);
  const capture = fn => page.evaluate(fn => { let out = '', opened = 0; const orig = window.open; window.open = () => { opened++; return { document: { write: h => { out += h; }, close(){} } }; }; try { eval(fn); } finally { window.open = orig; } return { out, opened }; }, fn);
  const measure = f => JSON.parse(execFileSync('python3', ['-c', MEASURE, f], { encoding: 'utf8', maxBuffer: 1 << 28 }));
  const render = async (name, html, opt) => {
    const hp = path.join(outDir, name + '.html'); fs.writeFileSync(hp, html);
    const p2 = await ctx.newPage(); await p2.addInitScript(() => { window.print = () => {}; }); await p2.route('**/fonts.*', r => r.fulfill({ status: 200, body: '' }));
    await p2.goto('file://' + hp); await p2.waitForTimeout(300);
    const a = path.join(outDir, name + '.pdf');
    await p2.pdf(Object.assign({ path: a, format: 'A4', preferCSSPageSize: true, printBackground: true }, opt || {}));
    const attrs = await p2.evaluate(() => ({ fs: document.body.getAttribute('data-fs'), over: document.body.getAttribute('data-over') }));
    return { pages: measure(a), p2, attrs };
  };

  // 1. 既定の文面では印刷させない
  const st0 = await page.evaluate(() => topicsProblems());
  const c0 = await capture(`document.getElementById('nZero').checked = true; printNotices();`);
  const msg0 = await page.evaluate(() => document.getElementById('statusBar') ? document.getElementById('statusBar').textContent : document.body.innerText);
  T('1. 既定の文面（豚熱が【 】・LINEのURLなし）では印刷画面を開かない', c0.opened === 0, c0.opened);
  T('1. 理由（未記入・LINEのURL）を出す', st0.some(x => /未記入/.test(x)) && st0.some(x => /URL/.test(x)) && /お知らせ/.test(msg0), JSON.stringify(st0));
  const prev0 = await page.evaluate(() => document.getElementById('tpPreview').innerText);
  T('1. 編集欄の下にも「印刷できません」と出る', /印刷できません/.test(prev0), prev0.slice(0, 80));

  // 2. 直すと印刷でき、差し込みが入る
  await page.evaluate(url => {
    TOPICS.blocks[1].body = '12月1日現在、架空の状況です。\n捕獲・運搬のあとは、長靴や車両のタイヤ・荷台の消毒にご協力ください。';
    tpRender(); document.getElementById('tpLineUrl').value = url; tpPreview();
  }, LINE_URL);
  const st1 = await page.evaluate(() => topicsProblems());
  T('2. 直すと問題なし', st1.length === 0, JSON.stringify(st1));
  const c1 = await capture(`document.getElementById('nZero').checked = true; printNotices();`);
  T('2. 印刷画面を開く', c1.opened === 1, c1.opened);
  const total = INDS.length;
  T('2. {受入頭数} にセンター全体の頭数', c1.out.includes(`センターで受け入れた個体は ${total.toLocaleString()}頭`), total);
  T('2. {支払先}{あなたの頭数} はその人の分（79頭の人）', c1.out.includes('架空捕獲者09様からは 79頭'), '');
  T('2. {月別} は4月から順', /月別では 4月\d+・5月\d+・6月\d+・7月\d+・8月\d+・9月\d+/.test(c1.out), (c1.out.match(/月別では [^。]*/) || [''])[0]);
  T('2. 差し込みの { } が残らない', !/\{[^{}<>\n]{1,20}\}/.test(c1.out.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<script>[\s\S]*?<\/script>/g, '')), '');
  const pv = await page.evaluate(() => { const v = topicVars(D.result.payees[0]); return [v['前年同期'], v['前年比']]; });
  T('2. {前年同期}{前年比} は前年の同じ期間から', pv[0] === '400頭' && pv[1] === Math.round(total / 400 * 100) + '%', JSON.stringify(pv));

  // 3. お知らせを入れてもページ数は増やさない
  const n = await render('buyback-topics-notice', c1.out);
  const who = []; let cur = '?';
  n.pages.forEach(pg => { const m = pg.text.match(/架空捕獲者\d\d(?=\s*様)/); if (m) cur = m[0]; who.push(cur); });
  const cnt = {}; who.forEach(w => cnt[w] = (cnt[w] || 0) + 1);
  // 本文に入れるか別紙にするかは印刷画面で高さを測って決める。少ない人は1枚、13頭以上は2枚、その間は「選んだ組み方のページ数どおり（割れない）」
  const domPages = async (p2, name) => p2.evaluate(nm => [...document.querySelectorAll('.pg')].filter(x => x.textContent.includes(nm + '　様')).length, name);
  for (const [k, num] of NS.entries()) {
    const nm = `架空捕獲者${String(k + 1).padStart(2, '0')}`; const dp = await domPages(n.p2, nm);
    const want = num <= 5 ? 1 : (num >= 13 ? 2 : dp);
    T(`3. ${num}頭の人は ${want}枚（組み方 ${dp}枚と一致）`, cnt[nm] === want && dp === want, `PDF ${cnt[nm]}枚・組み方 ${dp}枚`);
  }
  T('3. 高さを測った後に、組み方の候補（.fitpick）が残らない', await n.p2.evaluate(() => document.querySelectorAll('.fitpick, .fit-a, .fit-b').length === 0), '');
  const firstPages = n.pages.filter((pg, i) => /捕獲個体買取金のご通知/.test(pg.text));
  T('3. お知らせは全員の1枚目に入る（3つとも）', firstPages.length === 93 && firstPages.every(pg => /お知らせ/.test(pg.text) && /捕獲状況/.test(pg.text) && /豚熱/.test(pg.text) && /LINE公式アカウント/.test(pg.text)), firstPages.length);
  T('3. 全ページ余白 18mm 以上（既定の印刷）', Math.min(...n.pages.map(m => Math.min(m.left, m.top, m.right, m.bottom))) >= 18, Math.min(...n.pages.map(m => Math.min(m.left, m.top, m.right, m.bottom))).toFixed(1));
  const tpSize = Math.min(...firstPages.flatMap(pg => pg.spans.filter(s => /ご協力ありがとうございました|友だち追加をお願いします/.test(s.text)).map(s => s.size)));
  T('3. お知らせの文字は 9pt 以上', tpSize >= 9, tpSize.toFixed(1));

  // 3'. 長い文面（2026-12-02 の豚熱の文と同じ長さ）でも、1枚目がはみ出さない
  const LONG = '12月1日、県は南房総市で野生イノシシの豚熱感染を初めて確認し、感染確認区域は館山市の一部にも及びます（館山市内で陽性が出たわけではありません）。同日14時52分以降に区域内で捕獲したイノシシは、販売・譲渡を控えるよう県が求めています。持ち込む前に区域図で捕獲場所をご確認ください。判断がつかない場合は、持ち込む前に捕獲日時と場所をセンターへご連絡ください。現場では泥落としと器具・車両の消毒にご協力をお願いします。\n区域図：https://www.pref.chiba.lg.jp/chikusan/press/2026/documents/20261201inoshishi.jpg';
  await page.evaluate(v => { TOPICS.blocks[1].body = v; }, LONG);
  const cL = await capture(`document.getElementById('nZero').checked = true; printNotices();`);
  const nL = await render('buyback-topics-notice-long', cL.out);
  const whoL = []; let curL = '?';
  nL.pages.forEach(pg => { const m = pg.text.match(/架空捕獲者\d\d(?=\s*様)/); if (m) curL = m[0]; whoL.push(curL); });
  const cntL = {}; whoL.forEach(w => cntL[w] = (cntL[w] || 0) + 1);
  let splitL = [];
  for (const [k, num] of NS.entries()) { const nm = `架空捕獲者${String(k + 1).padStart(2, '0')}`; const dp = await domPages(nL.p2, nm); if (cntL[nm] !== dp) splitL.push(`${num}頭: PDF ${cntL[nm]}枚・組み方 ${dp}枚`); }
  T("3'. 長い文面でも1頭の人は1枚", cntL['架空捕獲者01'] === 1, cntL['架空捕獲者01']);
  T("3'. 長い文面でも通知書が2枚目に割れない（全員、組み方どおりの枚数）", splitL.length === 0, splitL.join(' / '));
  T("3'. 長い文面でも全ページ余白 18mm 以上", Math.min(...nL.pages.map(m => Math.min(m.left, m.top, m.right, m.bottom))) >= 18, Math.min(...nL.pages.map(m => Math.min(m.left, m.top, m.right, m.bottom))).toFixed(1));
  await nL.p2.close();

  // 4. QR を読み取ると LINE の URL
  await n.p2.setViewportSize({ width: 900, height: 1200 });
  const qr = n.p2.locator('.tpq svg').first();
  const png = path.join(outDir, 'buyback-topics-qr.png');
  await qr.screenshot({ path: png, scale: 'device' });
  let decoded = '';
  try { decoded = execFileSync('python3', ['-c', 'import zxingcpp,sys\nfrom PIL import Image\nr=zxingcpp.read_barcodes(Image.open(sys.argv[1]).convert("L").resize((600,600)))\nprint(r[0].text if r else "")', png], { encoding: 'utf8' }).trim(); } catch (e) { decoded = 'ERR ' + e.message.slice(0, 120); }
  T('4. QRを読むと LINE のURL', decoded === LINE_URL, decoded);
  await n.p2.close();

  // 5. 振込表 A4・1枚
  const b = await capture(`printBank();`);
  T('5. 振込表を開く', b.opened === 1, b.opened);
  const bk = await render('buyback-bank-sheet', b.out);
  const bt = bk.pages.map(p => p.text).join('\n');
  T('5. 93人・20銀行で A4 1枚', bk.pages.length === 1 && !bk.attrs.over, `${bk.pages.length}枚 fs=${bk.attrs.fs}`);
  T('5. 文字は 6.5pt 以上（自動で縮めた値。2段組み・長い支店名と全角の口座名義を含む）', Number(bk.attrs.fs) >= 6.5, bk.attrs.fs);
  const missingNames = HUNTERS.filter(h => !bt.includes(h.name)).map(h => h.name);
  T('5. 全員の名前が載る', missingNames.length === 0, missingNames.join(','));
  const banks = Array.from({ length: 20 }, (_, i) => `テスト第${i + 1}銀行`);
  const bankCounts = banks.map(x => (bt.match(new RegExp(x + '\\d+件', 'g')) || []).length);
  T('5. 銀行名は見出し行に1回だけ（件数・小計つき。行ごとに繰り返さない）', bankCounts.every(c => c === 1), bankCounts.join(','));
  const sums = await page.evaluate(() => { const g = bankGroups(bankList('bank')); return { sub: g.reduce((s, x) => s + x.sum, 0), total: D.result.payees.filter(p => p.pay > 0).reduce((s, p) => s + p.pay, 0), last: g[g.length - 1].name }; });
  T('5. 小計の和＝合計（表にも「一致」と出る）', sums.sub === sums.total && /合計と一致/.test(bt) && bt.includes(sums.total.toLocaleString()), JSON.stringify(sums));
  T('5. 口座未登録は最後のまとまり', sums.last === '口座未登録' && /口座未登録 1人/.test(bt), sums.last);
  const sp = bk.pages[0].spans;
  const amtSize = Math.max(...sp.filter(s => /^\d{1,3}(,\d{3})+$|^\d{3,}$/.test(s.text.trim()) && !/^9\d{6}$/.test(s.text.trim())).map(s => s.size));
  const nameSize = Math.max(...sp.filter(s => /^架空捕獲者/.test(s.text.trim())).map(s => s.size));
  T('5. 金額は名前より大きい文字', amtSize > nameSize, `金額${amtSize.toFixed(1)} 名前${nameSize.toFixed(1)}`);
  T('5. 振込済・確認のチェック欄（□）が全員分＋銀行ごと', (bt.match(/□/g) || []).length >= 93 * 2 + 21, (bt.match(/□/g) || []).length);
  const cut = await bk.p2.evaluate(() => [...document.querySelectorAll('#sheet td.amt, #sheet td.num')].filter(c => c.scrollWidth > c.clientWidth + 1).map(c => c.textContent));
  T('5. 金額・口座番号が欄からはみ出して切れていない', cut.length === 0, cut.slice(0, 5).join(','));
  const clipped = await bk.p2.evaluate(() => [...document.querySelectorAll('#sheet tr.r td:not(.w), #sheet tr.gh td')].filter(c => c.scrollWidth > c.clientWidth + 1).map(c => c.textContent));
  T('5. 折り返さない欄（種・番号・金額など）で文字が欠けていない', clipped.length === 0, clipped.slice(0, 5).join(','));
  const longBr = await bk.p2.evaluate(() => { const td = [...document.querySelectorAll('#sheet td.w')].find(c => /出張所テスト分室/.test(c.textContent)); return td ? { full: td.textContent.includes('出張所テスト分室'), w: td.scrollWidth <= td.clientWidth + 1 } : null; });
  T('5. 長い支店名（22文字）は折り返して全部見える', longBr && longBr.full && longBr.w, JSON.stringify(longBr));
  await bk.p2.close();
  const amtOrder = await page.evaluate(() => { document.getElementById('bkSort').value = 'amount'; renderBank(); const r = bankList('amount').map(x => x.p.pay); return r.every((v, i) => i === 0 || r[i - 1] >= v); });
  const b2 = await capture(`printBank();`);
  T('5. 金額の大きい順にも並べ替えられる（画面・印刷とも）', amtOrder && /並び 金額の大きい順/.test(b2.out), amtOrder);
  const scr = await page.evaluate(() => { document.getElementById('bkSort').value = 'bank'; renderBank(); return document.querySelectorAll('#bankBody tr.bk-grp').length; });
  T('5. 画面の振込一覧も銀行ごとに小計行', scr === 21, scr);

  // 7. 告知文（受入状況及び受入の詳細）は A4 1枚（2026-12-02 沖「2枚に渡るので1枚で収まるようにして」。実データは獣種6・市2）
  const an = await capture(`printAnnouncement();`);
  const anr = await render('buyback-announcement', an.out);
  const anM = Math.min(...anr.pages.map(m => Math.min(m.left, m.top, m.right, m.bottom)));
  const anSize = Math.max(...anr.pages[0].spans.filter(s => /買取価格は、獣種/.test(s.text)).map(s => s.size));
  T('7. 告知文は A4 1枚（獣種6・市2）', anr.pages.length === 1 && !anr.attrs.over, `${anr.pages.length}枚 fs=${anr.attrs.fs}`);
  T('7. 告知文の本文は 10pt 以上・余白 18mm 以上', anSize >= 10 && anM >= 18, `本文${anSize.toFixed(1)}pt 余白${anM.toFixed(1)}mm`);
  await anr.p2.close();

  // 6. 保存先
  await page.evaluate(() => tpSave()); await page.waitForTimeout(300);
  const w = writes.filter(x => /buyback_notice_topics/.test(x.u) || (x.b && x.b.key === 'buyback_notice_topics'));
  T('6. app_settings の buyback_notice_topics に保存（URL・3項目）', w.length >= 1 && w.some(x => (x.b.value || {}).line_url === LINE_URL && (x.b.value.blocks || []).length === 3), JSON.stringify(w.map(x => x.m)));
  const unk = await page.evaluate(() => { TOPICS.blocks[0].body += '{あいう}'; return topicsProblems(); });
  T('6. 知らない差し込みは印刷前に止める', unk.some(x => /あいう/.test(x)), JSON.stringify(unk));

  T('pageerrorなし', errors.length === 0, errors.join(' / '));
  let pass = 0; for (const [nm, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + nm + (got ? '  [' + String(got).slice(0, 200) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`); await browser.close(); process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
