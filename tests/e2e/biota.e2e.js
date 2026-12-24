// 生物相（biota.html）: 生物調査の確認種を一覧で見る（2026-12-04 沖「ヤマナハウスの生物調査データを代表的な生物相として見られるように」）
//
//   ここで測ること（データはすべて架空。実際の種名・重要種は入れない）
//     1. 管理者でなければデータを読まない（admin-gate）
//     2. pack 形式をほどいて、分類群・目・科・和名・学名・確認時期・重要種・外来種・付近フラグが正しく出る
//     3. 種数は「種まで決まっていない」行を数えない
//     4. 分類群の数字を押すとその分類群だけ、もう一度押すと全部に戻る。検索・重要種だけ・外来種だけ・付近だけ・確認時期で絞れる
//     5. 一覧の無い分類群（代表種のみ）を別の欄に出す
//     6. データが無いとき・読めないときは画面に出す（黙って空にしない）
//     7. スマホ幅（390px）で横にはみ出さない
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '../..');

const PACK = { v:1, G:['昆虫','植物'], O:['テスト目A','テスト目B'], F:['テスト科A','テスト科B'], S:['昆虫:2024 6月','昆虫:2025 4月','植物:2024 夏季'],
  rows:[
    [0,0,0,'カクウムシ','Fictus primus',1,'千葉県RDB:B','',1],
    [0,0,0,'カクウムシ属','Fictus sp.',2,'','',2],
    [0,1,1,'ニセムシ','Falsus secundus',3,'','生態系被害防止L:国外/総合/その他',0],
    [1,1,1,'カクウソウ','Herba ficta',4,'環境省RL:VU','',1],
  ]};
const DATA = { site:{ name:'架空の調査地', area:'架空市', env:['架空の林'], period:'2024年', source:'架空の調査' },
  groups:{ '昆虫':{ total:'1目1科2種' }, '植物':{ total:'1目1科1種' }, '鳥類':{ surveyed:'2024年', rep_only:true }, '爬虫類':{ surveyed:'2024年', rep_only:true } },
  rep:{ '鳥類':['カクウドリ'] }, pack:PACK, imported_at:'2026-12-04' };

(async () => {
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
    r.setHeader('content-type', p.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8');
    try { r.end(fs.readFileSync(path.join(ROOT, p))); } catch (e) { r.statusCode = 404; r.end('nf'); }
  }).listen(9141);
  const BASE = 'http://localhost:9141';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const out = []; const ck = (n, c, e) => out.push((c ? 'PASS ' : 'FAIL ') + n + (e ? ' — ' + e : ''));

  async function open(mode, admin, vw) {
    const ctx = await b.newContext({ viewport: { width: vw || 1200, height: 900 } });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
    let reads = 0;
    await p.route('**/rest/v1/**', rt => { reads++;
      if (mode === 'fail') return rt.fulfill({ status: 500, body: 'x' });
      return rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mode === 'empty' ? [] : [{ value: DATA }]) }); });
    if (admin) await p.addInitScript(() => { try { sessionStorage.setItem('tg_role_v1', 'admin'); } catch (e) {} });
    await p.goto(BASE + '/biota.html'); await p.waitForTimeout(400);
    return { ctx, p, errs, reads: () => reads };
  }

  // 1. 管理者でない
  { const { ctx, reads } = await open('ok', false); ck('1. 管理者でなければデータを読まない', reads() === 0, 'reads=' + reads()); await ctx.close(); }

  const { ctx, p, errs } = await open('ok', true);
  const rows = () => p.$$eval('#rows tr', trs => trs.map(t => [...t.children].map(c => c.textContent.trim())));
  let r = await rows();
  ck('2. 4件すべてが一覧に出る', r.length === 4, JSON.stringify(r));
  const first = r.find(x => x[3].startsWith('カクウムシ') && !x[3].includes('未決定'));
  ck('2. 分類群・目・科・学名・確認時期・区分（重要種・付近）が出る', first && first[0] === '昆虫' && first[1] === 'テスト目A' && first[2] === 'テスト科A' && first[4] === 'Fictus primus' && first[5] === '2024 6月' && /千葉県RDB B/.test(first[6]) && /付近/.test(first[6]), JSON.stringify(first));
  const nise = r.find(x => x[3] === 'ニセムシ');
  ck('2. 時期ビットが2つなら2つとも出る・外来種の区分が出る', nise && nise[5] === '2024 6月・2025 4月' && /生態系被害防止L/.test(nise[6]), JSON.stringify(nise));
  const kpi = await p.$$eval('.kpi', ks => ks.map(k => k.textContent.replace(/\s+/g, ' ').trim()));
  ck('3. 昆虫の種数は「種まで未決定」を数えず2種', kpi.some(k => /^昆虫\s*2\s*種/.test(k)), JSON.stringify(kpi));

  await p.click('.kpi[data-g="植物"]'); r = await rows();
  ck('4. 植物を押すと植物だけ', r.length === 1 && r[0][3] === 'カクウソウ', JSON.stringify(r));
  await p.click('.kpi[data-g="植物"]'); r = await rows();
  ck('4. もう一度押すと全部に戻る', r.length === 4);
  await p.fill('#q', 'falsus'); await p.dispatchEvent('#q', 'input'); r = await rows();
  ck('4. 学名で検索できる（大文字小文字を区別しない）', r.length === 1 && r[0][3] === 'ニセムシ', JSON.stringify(r));
  await p.fill('#q', ''); await p.dispatchEvent('#q', 'input');
  await p.check('#fImp'); r = await rows();
  ck('4. 重要種だけ', r.length === 2 && r.every(x => /RDB|RL/.test(x[6])), JSON.stringify(r)); await p.uncheck('#fImp');
  await p.check('#fAli'); r = await rows(); ck('4. 外来種だけ', r.length === 1 && r[0][3] === 'ニセムシ'); await p.uncheck('#fAli');
  await p.check('#fNear'); r = await rows(); ck('4. 付近で見られる種だけ', r.length === 2 && r.every(x => /付近/.test(x[6]))); await p.uncheck('#fNear');
  await p.selectOption('#fSeason', '2025 4月'); r = await rows(); ck('4. 確認時期で絞れる（2025 4月＝ニセムシとカクウムシ属）', r.length === 2 && r.every(x => /2025 4月/.test(x[5])), JSON.stringify(r));
  const rep = await p.$eval('#rep', e => e.textContent);
  ck('5. 一覧の無い分類群を代表種つきで別欄に出す（代表種の無いものはその旨）', /鳥類/.test(rep) && /カクウドリ/.test(rep) && /爬虫類/.test(rep) && /代表種の記載なし/.test(rep), rep);
  ck('JSエラーなし', errs.length === 0, errs.join(' / '));
  await ctx.close();

  // 6. 無い・読めない
  { const { ctx, p } = await open('empty', true); const t = await p.$eval('#status', e => e.className + ' ' + e.textContent); ck('6. データが無ければその旨を出す', /error/.test(t) && /登録されていません/.test(t), t); await ctx.close(); }
  { const { ctx, p } = await open('fail', true); const t = await p.$eval('#status', e => e.className + ' ' + e.textContent); ck('6. 読めなければエラーを出す', /error/.test(t) && /読み込めませんでした/.test(t), t); await ctx.close(); }

  // 7. スマホ幅
  { const { ctx, p } = await open('ok', true, 390); const o = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); ck('7. スマホ幅で横にはみ出さない', o <= 0, 'overflow=' + o); await ctx.close(); }

  console.log(out.join('\n'));
  await b.close(); srv.close();
  process.exit(out.some(x => x.startsWith('FAIL')) ? 1 : 0);
})();
