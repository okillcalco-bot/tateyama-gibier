// 削除した個体を、頭数・一覧・次の番号に数えない
//
//   きっかけ（2026-12-24）
//     市役所から「10月の月次業務報告書の受入頭数に誤りがある」。10/6・10/23・10/30 が1頭ずつ多かった。
//     番号の付け直しなどで一度削除した登録（TGC-08-T368~削除20261007 など）は、行が消えずに deleted_at が入るだけ。
//     報告書を作るところが deleted_at を見ておらず、削除した行も1頭と数えていた。9月は1頭、11月は2頭多かった。
//     （10月は、手で空欄にした日曜 10/18 に受入3頭があり、合計が正しい96頭と同じになって気づけなかった → city-report-inputs）
//
//   ここで測ること
//     1. 個体（individuals）を期間・番号の範囲で読むところは、全画面で削除済みを除いている（コードを全部調べる）
//     2. 月次業務報告書・年度まとめの頭数、放射能検査の件数が、削除済みを数えない
//     3. 市役所へ出す様式2（yoshiki2.html）・捕獲票の一覧（capture-report.html）に、削除済みが出ない
//     4. 「次に使う番号」の案内が、削除した番号を詰めて使う採番（tgc_assign_individual_number）と同じになる
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '../..'), F = f => 'file://' + path.join(ROOT, f);
let ok = 0, ng = 0; const T = (n, c, x) => { c ? ok++ : ng++; console.log((c ? '  ok ' : '  NG ') + n + (c ? '' : '  → ' + JSON.stringify(x))); };

/* 1. 静的に全件: 期間（gte/lt）か番号の前方一致（like）で読むのに deleted_at を見ていないもの */
const miss = [];
for (const f of fs.readdirSync(ROOT).filter(x => /\.(html|js)$/.test(x))) {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const m of s.matchAll(/'GET',\s*'individuals'|from\('individuals'\)\s*\.select/g)) {
    let d = 0, e = m.index + m[0].length; for (; e < s.length && d >= 0 && e < m.index + 900; e++) { if (s[e] === '(') d++; else if (s[e] === ')') d--; }
    const call = s.slice(m.index, e);
    if (/deleted_at/.test(call)) continue;
    if (/=(gte|gt|lte|lt|like)\./.test(call) || /order\(/.test(call) || /order=/.test(call)) miss.push(`${f}:${s.slice(0, m.index).split('\n').length} ${call.replace(/\s+/g, ' ').slice(0, 130)}`);
  }
}
// 削除済みでも対象にするもの: 市役所票の古い写真の片付け（容量を空ける。頭数には使わない）
const ALLOW = [/survey_downloaded_at=lt\./];
const left = miss.filter(x => !ALLOW.some(a => a.test(x)));
T('期間・番号で個体を読むところは、全部 削除済みを除いている', !left.length, left);

/* 2〜4. 条件を付けて読んだときだけ削除済みを返さない、まねのDBで確かめる */
let n = 0; const I = (label, date, o = {}) => ({ id: 'i' + (++n), label_id: label, capture_date: date, species: 'イノシシ', serial_number: n, weight_total: 30, hunter_name: '試験', capture_city: '館山市', radiation_result_date: date, radiation_test_date: date, radiation_result: '検出下限値以下', deleted_at: null, ...o });
const DB = [I('TGC-08-T001', '2026-10-06'), I('TGC-08-T002', '2026-10-06'), I('TGC-08-T003~削除20261007', '2026-10-06', { deleted_at: '2026-10-07T05:00:00Z' }), I('TGC-08-T003', '2026-10-07'),
  I('TGC-08-T004', '2026-10-30', { deleted_at: '2026-10-30T05:00:00Z' }), I('仮-ABC', '2026-10-08', { intake_status: '搬入待ち', serial_number: null }),
  I('TGC-08-シ001', '2026-10-09', { species: 'シカ', serial_number: 1 }), I('TGC-08-シ002~削除20261010', '2026-10-09', { species: 'シカ', serial_number: 2, deleted_at: '2026-10-10T00:00:00Z' })];
const answer = url => { const q = new URL(url).searchParams; let r = DB.slice(); const g = k => q.getAll(k);
  if (g('deleted_at').includes('is.null')) r = r.filter(x => !x.deleted_at);
  g('species').forEach(v => { if (v.startsWith('eq.')) r = r.filter(x => x.species === v.slice(3)); if (v.startsWith('neq.')) r = r.filter(x => x.species !== v.slice(4)); });
  ['capture_date', 'radiation_result_date', 'radiation_test_date'].forEach(k => g(k).forEach(v => { const [op, d] = [v.split('.')[0], v.slice(v.indexOf('.') + 1)]; r = r.filter(x => op === 'gte' ? x[k] >= d : op === 'lt' ? x[k] < d : op === 'lte' ? x[k] <= d : true); }));
  g('label_id').forEach(v => { if (v.startsWith('like.')) { const p = v.slice(5).replace(/\*$/, ''); r = r.filter(x => x.label_id.startsWith(p)); } });
  const o = q.get('order') || ''; if (/^label_id\.desc/.test(o)) r.sort((a, b) => a.label_id < b.label_id ? 1 : -1); if (/^serial_number\.desc/.test(o)) r = r.filter(x => x.serial_number != null).sort((a, b) => b.serial_number - a.serial_number);
  const lim = Number(q.get('limit') || 1000), off = Number(q.get('offset') || 0); return r.slice(off, off + lim); };
// supabase-js の代わり（通信できない環境で capture-report.html を動かす）
const FAKE = `window.supabase={createClient:(u)=>({from:(t)=>{const q=new URLSearchParams();const b={select:()=>b,order:()=>b,limit:()=>b,or:()=>b,not:()=>b,in:()=>b,is:(k,v)=>(q.append(k,'is.'+v),b),eq:(k,v)=>(q.append(k,'eq.'+v),b),neq:(k,v)=>(q.append(k,'neq.'+v),b),gte:(k,v)=>(q.append(k,'gte.'+v),b),lte:(k,v)=>(q.append(k,'lte.'+v),b),then:(ok,ng)=>fetch(u+'/rest/v1/'+t+'?'+q).then(r=>r.json()).then(data=>({data,error:null})).then(ok,ng)};return b;}})};`;
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const open = async f => { const ctx = await b.newContext({ timezoneId: 'Asia/Tokyo' }); await ctx.clock.setFixedTime(new Date('2026-11-02T09:00:00+09:00'));
    await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); } catch (e) {} }); const p = await ctx.newPage();
    await p.route('**/*', r => { const u = r.request().url(); if (u.startsWith('file:')) return r.continue(); if (/\/rest\/v1\/individuals/.test(u)) return r.fulfill({ contentType: 'application/json', body: JSON.stringify(answer(u)) }); if (/\/rest\/v1\//.test(u)) return r.fulfill({ contentType: 'application/json', body: '[]' }); return r.fulfill({ contentType: 'application/javascript', body: /supabase-js/.test(u) ? FAKE : 'window.JsBarcode=function(){};' }); });
    await p.goto(f); await p.waitForTimeout(400); return p; };
  await Promise.all([
    (async () => { const p = await open(F('index.html'));
      const r = await p.evaluate(async () => { const a = await cityReportData('2026-10'), x = await cityNotesData('2026-10'); const s = document.getElementById('city-report-fy'); if (![...s.options].some(o => o.value === '2026')) s.add(new Option('2026', '2026')); s.value = '2026'; await cityReportFiscal(); await indShowNextNumbers(); return { d: a.indByDay, rad: x.rad, fy: [...document.querySelectorAll('#city-report-out tr')].map(t => [...t.cells].map(c => c.textContent).join('|')).find(t => t.startsWith('10月')), next: (document.getElementById('ind-next-hint') || {}).textContent }; });
      T('月次業務報告書: 10/6 は2頭・10/7 は1頭・10/30 は0頭（削除した2頭を数えない）', r.d['2026-10-06'] === 2 && r.d['2026-10-07'] === 1 && !r.d['2026-10-30'], r.d);
      T('月次業務報告書: 放射能検査の件数も削除済みを数えない', JSON.stringify(r.rad['2026-10-06']).includes('2') && !r.rad['2026-10-30'], r.rad);
      T('年度まとめ: 10月は4頭（イノシシ3・シカ1）', /^10月\|4\|3\|1\|/.test(r.fy || ''), r.fy);
      T('次に使う番号: 削除した T004 を詰めて T004 と案内する', /TGC-08-T004/.test(r.next), r.next); })(),
    (async () => { const p = await open(F('yoshiki2.html')); const r = await p.evaluate(async () => (await fetchIndividuals('2026-10-01', '2026-10-31')).map(x => x.label_id));
      T('様式2（市役所へ出す台帳）に、削除したシカが出ない', r.join() === 'TGC-08-シ001', r); })(),
    (async () => { const p = await open(F('capture-report.html')); const r = await p.evaluate(async () => { document.getElementById('dateFrom').value = '2026-10-01'; document.getElementById('dateTo').value = '2026-10-31'; document.getElementById('speciesFilter').value = ''; await loadData(); return allRecords.map(x => x.label_id); });
      T('捕獲票の一覧に、削除した個体が出ない', r.includes('TGC-08-T001') && !r.some(x => /削除|T004/.test(x)), r); })(),
  ]);
  await b.close(); console.log(`${ok}/${ok + ng} passed`); process.exit(ng ? 1 : 0);
})();
