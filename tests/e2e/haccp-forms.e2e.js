// HACCP の提出書類（様式7・様式8・温度・金属探知）と、出店の衛生記録（haccp.html）
//
//   きっかけ（2026-12-24 沖）
//     「保健所からHACCPの記録表の提出を求められたから…今年度分を作成した上でダウンロードできるように」
//     「出店時の自主管理ファイルも電子化したい」。
//     温度は 7/1〜9/15 が 10/8 に通常の値で補われていて、そのまま出すと測った値に見えてしまう。
//     「HACCPの記録表は保健所に見せるから内部事情書かないで」（同日）→ 紙は記録と空欄だけ。確認が要ることは画面にだけ出す
//
//   ここで測ること
//     1. 紙に出る温度は記録した値だけ。測っていない日は「—」。後から補った値（追記）は紙に出ない（値で埋めない）
//     2. 基準（冷蔵10℃以下・冷凍−15℃以下）の外は「要確認」。後日に入れた点検は、時刻の欄に「○/○記入」と出る
//     3. どの紙も A4 1枚に収まり、欄から文字がはみ出さない（長い名前・31日の月）
//     4. 様式7 の［要確認］・温度の無い作業日・様式8 の下書きは画面の確認リストに出て、紙には内部向けの文が1つも出ない。確定は空欄や［要…］が残っていると止まる
//     5. 出店: 委託は候補に出ない。×は特記事項が無いと保存できない。後日に入れた点検は、紙に記入日が出る
//     6. 保存・読み込みの失敗は画面に出る。読み込みに失敗した状態では書類を出せない
//     7. PDF が枚数どおりの A4 で保存される（INV_PDF_LIBDIR があるとき）。スマホ幅で画面が横にはみ出さない
//     8. 既存の帳票（index.html の月間記録・温度記録表）でも、追記した温度は「未記録」と出る
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path'), fs = require('fs');
const FILE = 'file://' + path.resolve(__dirname, '../../haccp.html');
let ok = 0, ng = 0; const T = (n, c, x) => { c ? ok++ : ng++; console.log((c ? '  ok ' : '  NG ') + n + (c ? '' : '  → ' + JSON.stringify(x))); };
const UNITS = ['ユニット冷蔵庫', '冷凍庫1（ホシザキ）', '大型冷蔵冷凍庫1', '大型冷凍庫2', '冷凍ストッカー1', '冷凍ストッカー2', '冷凍ストッカー(-60℃)'];
const VAL = ['-1', '-18', '-20', '-20', '-20', '-20', '-60'];

function data() {
  let n = 0; const checks = [], temps = [], att = [];
  const chk = (d, vals, by, at) => { UNITS.forEach((u, i) => checks.push({ id: 'c' + (++n), check_date: d, room: '保管室', item: u, result: '可', value: vals ? vals[i] : null, note: null, staff_name: by, created_at: at })); checks.push({ id: 'c' + (++n), check_date: d, room: '事務室', item: '金属検出機', result: '可', value: null, note: null, staff_name: by, created_at: at }); };
  const tmp = (d, t, note, by) => temps.push({ id: 't' + (++n), room: '冷蔵・冷凍庫', cleaned_at: d + 'T17:00:00+09:00', staff_name: by || '試験花子', temperature: t, note });
  const pad = '温度は10/8追記（異常時はチェックで報告する運用）';
  tmp('2026-04-01', '冷蔵0 / 冷凍-18', '月次業務報告書（令和8年4月）から転記・時刻の記載なし', '月次報告に記名なし');
  for (let i = 1; i <= 31; i++) { const d = `2026-07-${String(i).padStart(2, '0')}`; if (i % 7 === 5) continue; chk(d, null, '長名字試験太郎・見本名次郎', '2026-08-07T20:35:00+09:00'); tmp(d, '冷蔵-1 / 冷凍-20', pad); att.push({ id: 'a' + i, work_date: d }); }
  tmp('2026-08-03', '冷蔵-1 / 冷凍-20', pad);
  chk('2026-08-10', null, '試験花子', '2026-08-10T15:57:00+09:00');
  for (let i = 1; i <= 31; i++) { const d = `2026-10-${String(i).padStart(2, '0')}`; if (i === 4) continue; chk(d, i === 6 ? ['12', ...VAL.slice(1)] : i === 7 ? ['-1', '-10', ...VAL.slice(2)] : VAL, '試験花子', d + 'T16:02:00+09:00'); tmp(d, '冷蔵-1 / 冷凍-20', null); }
  att.push({ id: 'x1', work_date: '2026-10-04' });
  return { cleaning_logs: temps, facility_check_logs: checks, attendance: att,
    app_settings: [{ key: 'haccp_facility', value: { operator: '試験合同会社', license_no: '第0-0号', hygiene_manager: '試験 責任者' } }],
    haccp_corrective_actions: [{ id: 'k1', occurred_on: '2026-07-01', occurred_to: '2026-09-15', process: '冷蔵・冷凍による製品の保管', staff_name: null, manager_name: '試験 責任者', deviation: '温度の数値を記録していなかった。', action: '7台とも記録するようにした。', evaluation: null, status: '下書き' }],
    event_hygiene_logs: [{ id: 'e1', event_date: '2026-08-29', event_name: '試験夜店市', place: '試験広場', open_time: '16:00〜20:00', menu: '串焼き、唐揚げ', staff_names: '試験花子', sale_event_id: 's1', checks: {}, recorded_at: null }],
    sale_events: [{ id: 's1', event_date: '2026-08-29', title: '試験夜店市', venue_name: '試験夜店市', sale_event_items: [] }, { id: 's2', event_date: '2026-11-22', title: '試験マルシェ', venue_name: '試験ホール', start_time: '10:00', end_time: '15:00', staff_names: '見本', event_venues: null, sale_event_items: [{ item_name: 'コロッケ' }, { part_name: 'ミンチ' }] },
      { id: 's3', event_date: '2026-09-26', title: '9月直売会', venue_name: '直売会', event_venues: { consignment: true }, sale_event_items: [] }, { id: 's4', event_date: '2026-11-21', title: '産業フェスタ（委託）', venue_name: '産業フェスタ', event_venues: null, sale_event_items: [] }] };
}
async function open(b, o = {}) {
  const ctx = await b.newContext({ viewport: o.vp || { width: 1200, height: 900 }, deviceScaleFactor: o.dsf || 1, timezoneId: 'Asia/Tokyo', acceptDownloads: true });
  await ctx.clock.setFixedTime(new Date(o.now || '2026-11-01T09:00:00+09:00'));
  if (!o.noLogin) await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); } catch (e) {} });
  const p = await ctx.newPage(), st = { db: data(), writes: [], errors: [], reads: [] }; p.on('pageerror', e => st.errors.push(e.message));
  const lib = process.env.INV_PDF_LIBDIR;
  await p.route('**/*', r => {
    const u = r.request().url(); if (u.startsWith('file:') || u.startsWith('blob:')) return r.continue();
    if (/html2canvas/.test(u) && lib) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(lib + '/html2canvas/dist/html2canvas.min.js') });
    if (/jspdf/.test(u) && lib) return r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(lib + '/jspdf/dist/jspdf.umd.min.js') });
    if (!/\/rest\/v1\//.test(u)) return r.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.JsBarcode=function(){};' });
    const U = new URL(u), t = U.pathname.split('/').pop(), m = r.request().method(), J = (x, s) => r.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (o.fail === t || o.failWrite && m !== 'GET') return J({ message: 'boom' }, 500);
    if (m === 'GET') { st.reads.push(u); const off = Number(U.searchParams.get('offset') || 0); const k = (U.searchParams.get('key') || '').match(/^eq\.(.+)$/); return J((st.db[t] || []).filter(x => !k || x.key === k[1]).slice(off, off + 1000)); }
    const body = JSON.parse(r.request().postData()); st.writes.push({ m, t, q: U.search, body });
    const id = (U.searchParams.get('id') || '').replace('eq.', ''), cur = (st.db[t] || []).find(x => x.id === id);
    return J([{ ...(cur || { id: 'new' + st.writes.length }), ...body }]);
  });
  await p.goto((o.url || FILE) + (o.hash || '')); if (!o.noWait) await p.waitForSelector('.sheet'); await p.waitForTimeout(150);
  return { p, st, ctx };
}
const sheetRow = (p, part, m, day) => p.evaluate(([part, m, day]) => { const s = document.querySelector(`.sheet[data-part="${part}"][data-m="${m}"]`); const tr = s && [...s.querySelectorAll('tbody tr')].find(r => r.cells[0].textContent.startsWith(day + ' (')); return tr ? [...tr.cells].map(c => c.textContent) : null; }, [part, m, day]);
const measure = p => p.evaluate(() => { const z = parseFloat(document.getElementById('sheets').style.zoom) || 1; return [...document.querySelectorAll('.sheet')].map(s => { let low = 0; [...s.children].forEach(c => { if (!c.classList.contains('ft')) low = Math.max(low, c.getBoundingClientRect().bottom); }); return { part: s.dataset.part + (s.dataset.m || ''), gap: (s.querySelector('.ft').getBoundingClientRect().top - low) / z, over: [...s.querySelectorAll('td,th')].filter(c => c.scrollWidth > c.clientWidth + 1).map(c => c.textContent).slice(0, 3) }; }).filter(x => x.gap < 3 || x.over.length); });

(async () => {
  const jobs = [];
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  jobs.push(async () => { const { p } = await open(b, { noLogin: true, noWait: true });
    T('コードを入れていない端末では中身を出さない', await p.isVisible('#gate') && !(await p.isVisible('#app')) && await p.locator('.sheet').count() === 0); });

  jobs.push(async () => { const { p, st } = await open(b);
    const all = await p.textContent('#sheets');
    T('エラーなしで開く', !st.errors.length && !(await p.locator('#errs .err').count()), st.errors);
    let r = await sheetRow(p, 'temp', '2026-04', 1);
    T('月次報告の値: 冷蔵0・冷凍−18・時刻と記録者は「—」・備考は空', r && r[1] === '—' && r[2] === '0' && r[3] === '−18' && r[5] === '—' && r[6] === '', r);
    r = await sheetRow(p, 'temp', '2026-07', 1);
    T('後から補った温度は出さず7台とも「—」。点検は可・8/7記入と分かる', r && r[1] === '8/7記入' && r.slice(2, 10).every(x => x === '—') && r[11] === '点検 可', r);
    r = await sheetRow(p, 'temp', '2026-08', 3); T('追記だけで点検も無い日は「—」（値で埋めない）', r && r.slice(1, 11).every(x => x === '—'), r);
    r = await sheetRow(p, 'temp', '2026-10', 1); T('1台ずつの記録は7台とも出る', r && r.slice(2, 9).join() === '−1,−18,−20,−20,−20,−20,−60' && r[1] === '16:02' && r[9] === '適', r);
    r = await sheetRow(p, 'temp', '2026-10', 6); T('冷蔵12℃は「要確認」', r && r[9] === '要確認', r);
    r = await sheetRow(p, 'temp', '2026-10', 7); T('冷凍−10℃は「要確認」', r && r[9] === '要確認', r);
    r = await sheetRow(p, 'temp', '2026-10', 4); T('出勤だけの日は「—」', r && r.slice(1, 11).every(x => x === '—'), r);
    r = await sheetRow(p, 'temp', '2026-08', 20); T('何も無い日は「作業なし」', r && r[2] === '作業なし', r);
    r = await sheetRow(p, 'metal', '2026-10', 1); T('金属探知機: 場所・可・記録者', r && r[2] === '事務室' && r[3] === '可' && r[4] === '試験花子', r);
    T('今日（まだ記録していない日）は載せない', !(await p.locator('.sheet[data-m="2026-11"]').count()));
    const INNER = /転記|追記|入力|システム|未記入|要記入|要確認：|記録なし|測定した値ではない|記録のしかた|書き足す|手引書|あらかじめ|様式のみ|後日/;
    T('紙に内部向けの文が1つも出ない', !INNER.test(all), (all.match(new RegExp('.{0,20}(' + INNER.source + ').{0,20}', 'g')) || []).slice(0, 5));
    T('後から補った値（−1・−20 の7月分）が紙のどこにも無い', !/[−-]\d/.test((await p.textContent('.sheet[data-part=temp][data-m="2026-07"] tbody'))));
    T('A4 1枚に収まり、欄からはみ出さない', !(await measure(p)).length, await measure(p));
    const hs = await p.evaluate(() => { const z = parseFloat(document.getElementById('sheets').style.zoom) || 1; return [...document.querySelectorAll('.daily tbody tr')].map(r => +(r.getBoundingClientRect().height / z / 3.7795).toFixed(2)).filter(h => h > 7.2); });
    T('日ごとの表は、どの行も1行に収まる（折り返しで行が太らない）', !hs.length, hs.slice(0, 5));
    const px = await p.evaluate(() => [...new Set([...document.querySelectorAll('.sheet *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => parseFloat(getComputedStyle(e).fontSize)).filter(f => f < 10))]);
    T('紙の字は10px（7.5pt）より小さくしない', !px.length, px);
    const todo = await p.textContent('#todo'); T('様式7の要確認・様式8の下書き・温度の無い作業日は、画面の確認リストに出る', /要確認/.test(todo) && /下書き 1件/.test(todo) && /7月 27日、8月 2日、10月 1日/.test(todo), todo);
    T('下書きの様式8には「下書き」の印が出る・テストピースの寸法は書き込めるように空く', await p.locator('.sheet[data-part=act] .stamp').count() === 1 && /Fe：φ　+mm、SUS：φ　+mm/.test(await p.textContent('#sheets')));
    T('1,000行を超える記録も続きを読む（offset）', st.reads.some(u => /offset=0/.test(u)) && st.reads.every(u => !/facility_check_logs/.test(u) || /limit=1000/.test(u)));
    // 様式7
    await p.click('#plan-ed summary'); const ta = p.locator('textarea[data-p=metal][data-id=limit]'); await ta.fill('すべての製品が、テストピース（Fe：φ1.0mm、SUS：φ2.0mm）で…'); await p.click('#plan-save'); await p.waitForTimeout(200);
    const w = st.writes.find(x => x.t === 'app_settings');
    T('様式7: 共有の設定に保存し、紙も変わる', w && w.m === 'POST' && w.body.key === 'haccp_ccp_plan' && /φ1\.0mm/.test(w.body.value.metal.limit) && /φ1\.0mm/.test(await p.textContent('#sheets')), w);
    // 様式8
    await p.click('[data-act=k1]'); await p.selectOption('#act-form [data-k=status]', '確定'); const nW = st.writes.length; await p.click('#act-save');
    T('様式8: 空欄が残っていると確定できない', st.writes.length === nW && /確定にするには/.test(await p.textContent('#toast')));
    await p.fill('#act-form [data-k=staff_name]', '試験花子'); await p.fill('#act-form [data-k=evaluation]', '月末に確認する。'); await p.click('#act-save'); await p.waitForTimeout(200);
    T('様式8: 埋めると確定でき、「下書き」が消える', st.writes.some(x => x.t === 'haccp_corrective_actions' && x.m === 'PATCH' && x.body.status === '確定') && !(await p.locator('.stamp').count()));
    // 部分だけ出す
    await p.uncheck('#parts [data-part=temp]'); T('要らない書類は外せる', await p.locator('.sheet[data-part=temp]').count() === 0 && await p.locator('.sheet[data-part=metal]').count() > 0);
    T('画面のエラーなし', !st.errors.length, st.errors); });

  jobs.push(async () => { const { p, st } = await open(b, { hash: '#stand', now: '2026-12-24T10:00:00+09:00' });
    T('出店: 未記入が分かる・委託は候補に出ない', /点検 未記入/.test(await p.textContent('#ev-list')) && /試験マルシェ/.test(await p.textContent('#ev-sug')) && !/直売会|産業フェスタ/.test(await p.textContent('#ev-sug')), await p.textContent('#ev-sug'));
    T('出店: 未記入のまま出しても、紙は空欄だけ', !/要記入/.test(await p.textContent('#sheets')));
    await p.click('[data-ev=e1]');
    for (const k of ['receive', 'cross', 'tools', 'toilet', 'health', 'hot']) await p.click(`.tri[data-c=${k}] [data-v="○"]`);
    await p.click('.tri[data-c=hands] [data-v="×"]'); for (const k of ['raw', 'hold', 'reheat', 'cool']) await p.click(`.tri[data-c=${k}] [data-v="－"]`);
    await p.fill('[data-k=fridge_temp]', '４℃'); await p.fill('[data-k=recorder]', '試験花子');
    const n0 = st.writes.length; await p.click('#ev-save'); T('×だけでは保存できない（理由と対応を求める）', st.writes.length === n0 && /特記事項/.test(await p.textContent('#toast')));
    await p.fill('[data-k=note]', '手洗いの水が切れたため、くみ直して手洗いをした'); await p.click('#ev-save'); await p.waitForTimeout(200);
    const w = st.writes[st.writes.length - 1];
    T('点検・温度・記入日時を保存', w.t === 'event_hygiene_logs' && w.m === 'PATCH' && w.body.checks.hands === '×' && w.body.checks.raw === '－' && w.body.fridge_temp === '4' && w.body.freezer_temp === null && !!w.body.recorded_at, w);
    const row = await p.evaluate(() => [...document.querySelector('.sheet[data-m="2026-08"] tr.ev').cells].map(c => c.textContent));
    T('紙: 29日に、温度4℃・×。記入した日は記録者の欄に出て、特記事項には書いたことだけ', row[0] === '29' && row[4] === '4℃' && row.includes('×') && row[16] === '試験花子12/24記入' && row[17] === '手洗いの水が切れたため、くみ直して手洗いをした', row);
    const px2 = await p.evaluate(() => [...new Set([...document.querySelectorAll('.sheet *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => parseFloat(getComputedStyle(e).fontSize)).filter(f => f < 10))]);
    T('出店の紙の字も10pxより小さくしない', !px2.length, px2);
    T('出店の紙も A4 1枚に収まる', !(await measure(p)).length, await measure(p));
    await p.click('[data-sale=s2]'); T('「出店」の画面の日付・場所・品目を引き継ぐ', await p.inputValue('[data-k=event_date]') === '2026-11-22' && await p.inputValue('[data-k=place]') === '試験ホール' && await p.inputValue('[data-k=menu]') === 'コロッケ、ミンチ');
    await p.fill('[data-k=freezer_temp]', '-10'); await p.fill('[data-k=recorder]', '見本'); const n1 = st.writes.length; await p.click('#ev-save'); T('基準の外の温度も、特記事項が無いと保存できない', st.writes.length === n1 && /基準の外/.test(await p.textContent('#toast')));
    await p.fill('[data-k=freezer_temp]', ''); await p.fill('[data-k=recorder]', ''); await p.click('#ev-save'); await p.waitForTimeout(200);
    const w2 = st.writes[st.writes.length - 1]; T('予定だけの登録では、記入日時を付けない', w2.m === 'POST' && w2.body.sale_event_id === 's2' && !('recorded_at' in w2.body), w2);
    T('画面のエラーなし（出店）', !st.errors.length, st.errors); });

  jobs.push(async () => { const { p } = await open(b, { fail: 'facility_check_logs' });
    T('読み込みの失敗が出て、書類を出せない', /施設チェックの記録/.test(await p.textContent('#errs')) && await p.isDisabled('#dl-pack') && await p.isDisabled('#ui-pack [data-print]')); });
  jobs.push(async () => { const { p } = await open(b, { failWrite: true, hash: '#stand' });
    await p.click('[data-ev=e1]'); await p.click('#ev-save'); await p.waitForTimeout(200); T('保存の失敗が画面に出て、入力は残る', /保存できませんでした/.test(await p.textContent('#toast')) && await p.isVisible('#ev-form')); });

  for (const hash of ['', '#stand']) jobs.push(async () => { const { p } = await open(b, { vp: { width: 390, height: 844 }, hash });
    if (hash) await p.click('[data-ev=e1]');
    const o = await p.evaluate(() => ({ s: document.documentElement.scrollWidth, small: [...document.querySelectorAll('.ui button')].filter(x => x.offsetParent && x.getBoundingClientRect().height < 36).map(x => x.textContent) }));
    T(`スマホ幅で横にはみ出さない・ボタンが小さすぎない ${hash}`, o.s <= 390 && !o.small.length, o); });

  // PDF の絵（html2canvas）と画面を 12mm×5mm の升目で比べ、画面には文字があるのに PDF で消えている所を数える
  if (process.env.INV_PDF_LIBDIR) for (const hash of ['', '#stand']) jobs.push(async () => { const { p } = await open(b, { hash, dsf: 2, vp: { width: 1400, height: 1200 } });
    await p.addScriptTag({ path: process.env.INV_PDF_LIBDIR + '/html2canvas/dist/html2canvas.min.js' }); await p.evaluate(() => { document.getElementById('sheets').style.zoom = 1; });
    const bad = []; const cnt = await p.locator('.sheet').count();
    for (let i = 0; i < Math.min(cnt, 4); i++) { const png = (await p.locator('.sheet').nth(i).screenshot()).toString('base64');
      bad.push(...await p.evaluate(async ([i, png]) => { const el = document.querySelectorAll('.sheet')[i], root = document.createElement('div'); root.style.cssText = 'position:absolute;left:-20000px;top:0;width:297mm'; root.innerHTML = el.outerHTML; document.body.appendChild(root);
        const c = await html2canvas(root.firstChild, { scale: 2, backgroundColor: '#fff', logging: false }); root.remove(); const im = new Image(); im.src = 'data:image/png;base64,' + png; await im.decode();
        const k = document.createElement('canvas'); k.width = c.width; k.height = c.height; k.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        const W = c.width, H = c.height, A = k.getContext('2d').getImageData(0, 0, W, H).data, B = c.getContext('2d').getImageData(0, 0, W, H).data, gx = 90, gy = 38, out = [];
        const ink = (D, x, y, m) => { let n = 0; for (let yy = Math.max(0, y - m); yy < Math.min(y + gy + m, H); yy++) for (let xx = Math.max(0, x - m); xx < Math.min(x + gx + m, W); xx++) { const o = (yy * W + xx) * 4; n += Math.max(0, 1 - (D[o] + D[o + 1] + D[o + 2]) / 480); } return n; };
        for (let y = 0; y < H; y += gy) for (let x = 0; x < W; x += gx) { const a = ink(A, x, y, 0), z = ink(B, x, y, 6); if (a > 90 && z < a * 0.45) out.push([i, Math.round(x / 7.56), Math.round(y / 7.56), Math.round(a), Math.round(z)]); } return out; }, [i, png])); }
    T(`PDF で隠れる・消える文字が無い ${hash}`, !bad.length, bad.slice(0, 8)); });

  if (process.env.INV_PDF_LIBDIR) for (const [hash, id, n, w] of [['', '#dl-pack', 0, 595], ['#stand', '#dl-stand', 0, 842]]) jobs.push(async () => {
    const { p } = await open(b, { hash }); const cnt = await p.locator('.sheet').count();
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 120000 }), p.click(id)]); const f = await d.path(), t = fs.readFileSync(f, 'latin1');
    const pages = (t.match(/\/Type \/Page\b/g) || []).length, box = [...t.matchAll(/MediaBox \[0 0 ([\d.]+) /g)].map(m => Math.round(Number(m[1])));
    T(`PDF: ${cnt}枚が A4 で保存される（${d.suggestedFilename()}）`, pages === cnt && box.length === cnt && box.every(x => x === w), { pages, cnt, box });
    if (process.env.KEEP_PDF) fs.copyFileSync(f, process.env.KEEP_PDF + (hash ? 'stand' : 'pack') + '-dl.pdf');
  }); else console.log('  -- INV_PDF_LIBDIR が無いので PDF の実測は省略');

  jobs.push(async () => { const { p, st } = await open(b, { url: 'file://' + path.resolve(__dirname, '../../index.html'), noWait: true }); await p.waitForTimeout(600);
    const g = await p.evaluate(async () => { const a = await haccpMonthlyGen('2026-07'), t = await DOC_DEFS.find(d => d.key === 'temp_log').gen('2026-07'); const l1 = t.rows.find(r => r[0] === '07-01'); return { cell: a.rows[0][2], note: a.note, rows: JSON.stringify(a.rows), log: l1[2], logNote: l1[4] }; });
    T('既存の月間記録: 追記した温度は「未記録」で、日数に数えない・内部向けの文を出さない', g.cell === '未記録' && /温度記録 0日/.test(g.note) && !/追記|転記/.test(g.note + g.rows), g);
    T('既存の温度記録表: 追記した温度は「未記録」・備考に内部向けの文を出さない', g.log === '未記録' && !/追記/.test(g.logNote), g);
    T('業務アプリから開ける（書類・帳票と出店）', await p.getAttribute('#haccp-forms-link', 'href') === 'haccp.html' && await p.getAttribute('#ev-hygiene-link', 'href') === 'haccp.html#stand'); });
  const run = async () => { while (jobs.length) await jobs.shift()(); };
  await Promise.all([run(), run(), run(), run()]);
  await b.close(); console.log(`${ok}/${ok + ng} passed`); process.exit(ng ? 1 : 0);
})();
