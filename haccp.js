/* haccp.html の動き（2026-12-24） */
const SB_URL = 'https://clpdyrehdgzgiidbfucj.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNscGR5cmVoZGd6Z2lpZGJmdWNqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMyODEzNDksImV4cCI6MjA4ODg1NzM0OX0.cKxpyw0gyZj0Flsd8wzojiNFqyCEcrAF8tFpXXUmZck';

/* ───────── 決まりごと ───────── */
const FAC = { name: '館山ジビエセンター', addr: '千葉県館山市西長田1163-5' };
const UNITS = [ // 冷蔵・冷凍の機械（punch.html の施設チェックの項目名と同じ）
  { k: 'ユニット冷蔵庫', t: 'ユニット冷蔵庫', kind: '冷蔵' },
  { k: '冷凍庫1（ホシザキ）', t: '冷凍庫1（ホシザキ）', kind: '冷凍' },
  { k: '大型冷蔵冷凍庫1', t: '大型冷蔵冷凍庫1', kind: '冷凍' },
  { k: '大型冷凍庫2', t: '大型冷凍庫2', kind: '冷凍' },
  { k: '冷凍ストッカー1', t: '冷凍ストッカー1', kind: '冷凍' },
  { k: '冷凍ストッカー2', t: '冷凍ストッカー2', kind: '冷凍' },
  { k: '冷凍ストッカー(-60℃)', t: '冷凍ストッカー −60℃', kind: '冷凍' },
];
const METAL = '金属検出機';
const LIMIT = { 冷蔵: 10, 冷凍: -15 };

/* 様式7 の文章（手引書 p.54・p.55 の例を、今の記録のしかたに合わせたもの）。
   実際のやり方が記録から分からないところは ［要確認：…］ と書き、紙でも黄色く出す（黙って埋めない）。 */
const PLAN_DEF = {
  cold: { title: '重要管理のポイント ①冷蔵・冷凍による製品の保管', rows: [
    ['process', '工程', 0, '冷蔵・冷凍による製品の保管'],
    ['limit', '管理基準', 0, '冷蔵庫内温度を10℃以下に保持、冷凍庫内温度を−15℃以下に保持\n（冷蔵）ユニット冷蔵庫\n（冷凍）冷凍庫1（ホシザキ）、大型冷蔵冷凍庫1、大型冷凍庫2、冷凍ストッカー1・2、冷凍ストッカー（−60℃）'],
    [null, 'モニタリング方法'],
    ['m_what', '何を', 1, '冷蔵庫・冷凍庫の温度計'],
    ['m_how', 'どのようにして', 1, '①庫内温度を1台ずつ「冷蔵庫内・冷凍庫内温度チェック表」に記録する（退勤時の施設チェックの画面で登録）。\n②霜取り中は「dF」と記録し、復帰時に実測温度と時刻を記録する。'],
    ['m_freq', '頻度', 1, '作業日の終業前（退勤時）、停電の復帰時\n［要確認：手引書の例は「始業時」と「終業前」の2回。始業時も見ていれば書き足す］'],
    ['m_who', '担当者', 1, '作業者（その日の施設チェックの担当者）'],
    [null, '改善措置'],
    ['c_cause', '逸脱原因の確認', 1, '【冷蔵庫・冷凍庫】\n①外観、電源、保管状況等を調べる。\n②ドアと本体の間にあるパッキンの破損はないか確認する。\n③電源コードの破損、ショート、接続ミス等を確認する。\n④温度が高い製品を多量に入れていないか確認する。\n⑤電気系統の原因が疑われたら専門業者に連絡する。設定温度の再調整をしても定めた温度にならない場合は、機器メーカーに修理を依頼する。\n⑥再調整の後、管理基準の温度以下に下がることを確認する。\n【庫内の製品】\n①管理基準を逸脱した冷蔵庫・冷凍庫の製品は、表面温度を測定する。\n②冷蔵保存の製品が10℃を超えた場合は廃棄する。冷凍保存の製品が−15℃から10℃未満の場合は、冷蔵品に変更して保管を続け、10℃を超えた場合は廃棄する。\n③製品を、管理基準を逸脱していない他の冷蔵庫・冷凍庫に移し替える。'],
    ['c_rec', '記録', 1, '①異常の原因や廃棄の有無を「冷蔵庫内・冷凍庫内温度チェック表」に記録する。\n②衛生管理者のもと、改善事項を検討し「改善措置記録表」に記録する。'],
    ['c_rep', '報告', 1, '①原因、対応結果等を施設責任者に口頭で報告し、追加の措置があれば実施する。\n②改善内容を「改善措置記録表」に記録し、施設責任者に報告する。'],
    ['c_who', '担当者', 1, '衛生管理者'],
    [null, '検証方法'],
    ['v_what', '何を', 1, '冷蔵庫内・冷凍庫内温度チェック表、冷蔵庫・冷凍庫の温度計、改善措置記録表'],
    ['v_how', 'どのようにして', 1, '①温度チェック表、改善措置記録表の内容が適正か評価し、衛生管理計画等を見直す。\n②標準温度計で冷蔵庫・冷凍庫の温度計を校正する（誤差温度の確認）。［要確認：校正の記録が見つからない］\n③誤差温度を「冷蔵庫内・冷凍庫内温度チェック表」に記録する。'],
    ['v_freq', '頻度', 1, '月1回（月最後の作業日）'],
    ['v_who', '担当者', 1, '衛生管理者'],
    ['doc', '記録文書名', 0, '「冷蔵庫内・冷凍庫内温度チェック表」、「改善措置記録表」'],
  ] },
  metal: { title: '重要管理のポイント ②金属探知', rows: [
    ['process', '工程', 0, '金属探知'],
    ['limit', '管理基準', 0, 'すべての製品が、テストピース（Fe：φ［要確認：　　］mm、SUS：φ［要確認：　　］mm）を正常に感知・作動できる金属探知機で排除されないこと。'],
    [null, 'モニタリング方法'],
    ['m_what', '何を', 1, '金属探知機（事務室）とテストピース'],
    ['m_how', 'どのようにして', 1, '①通過させる製品に合わせて感度を設定する。\n②製品を通す前に、テストピース（Fe、SUSそれぞれ）を通し、正常に感知することを確認する。\n③製品を金属探知機に通す。\n④すべての製品を通した後、検知結果と通した製品番号を「金属探知機チェック表」に記録する。\n⑤作業終了時にテストピース（Fe、SUSそれぞれ）を通し、正常に感知することを確認する。\n［要確認：②〜⑤は手引書の例。今ある記録は、退勤時に「正しく作動するか」を見た結果（可・否）だけ。実際のやり方に直す］'],
    ['m_freq', '頻度', 1, '作動の確認：作業日の退勤時に1回\n［要確認：製品を通す前にも確認していれば書き足す］'],
    ['m_who', '担当者', 1, '精肉加工作業者'],
    [null, '改善措置'],
    ['c_prod', '製品の措置', 1, '製品を通過させた時に金属検出アラートが鳴った場合\n①金属探知機の故障か、製品に金属片が含まれているかを確認するため、テストピース（Fe、SUSそれぞれ）を通過させる。\n【A】テストピースが検知されなかった場合（金属探知機の故障の疑い）\n【A-1】正常に反応した記録のある時間（前回の確認時）まで遡り、疑わしい製品はすべて不適合品として分離保管する。\n【A-2】メーカーに修理を依頼する（修理後、テストピースに正常に反応するか確認する）。\n【A-3】修理後、【A-1】の製品を金属探知機に通し確認する。\n【A-4】【A-3】でアラートが鳴った場合は【B】の作業をする。\n【B】テストピースが検知された場合（製品への金属片の混入の疑い）\n【B-1】同一個体番号の他の製品も分離保管する。\n【B-2】アラートが鳴った製品の内部に金属片が混入していないか確認する。\n【B-3】金属片が見つかった場合は、捕獲現場のもの（銃弾等）か、生産ラインのもの（機器・器具の刃こぼれ等）かを確認する。除去後に金属探知機を通し、異常がなければ製品とする。見つからなかった場合は、作動確認の後に再度通し、アラートが鳴れば廃棄する。\n【B-4】原因が生産ラインの場合、原因の機器・器具を修理する。\n【B-5】【B-1】で分離保管した他の製品を再度通し、アラートが鳴らないことを確認する。'],
    ['c_rec', '記録・報告', 1, '原因、製品の措置、廃棄の有無を「改善措置記録表」に記録し、施設責任者に報告する。'],
    ['c_who', '担当者', 1, '衛生管理者'],
    [null, '検証方法'],
    ['v_what', '何を', 1, '金属探知機チェック表、金属探知機、改善措置記録表'],
    ['v_how', 'どのようにして', 1, '金属探知機チェック表、改善措置記録表の内容が適正か評価し、衛生管理計画等を見直す。'],
    ['v_freq', '頻度', 1, '月1回（月最後の作業日）'],
    ['v_who', '担当者', 1, '衛生管理者'],
    ['doc', '記録文書名', 0, '「金属探知機チェック表」、「改善措置記録表」'],
  ] },
};
const ACT_PROCESS = ['冷蔵・冷凍による製品の保管', '金属探知', 'その他（一般衛生管理）'];

/* 出店の記録表（千葉県食品衛生協会の自主管理ファイルと同じ点検項目） */
const GEN = [
  ['receive', '①原材料の受入の確認', '外観、におい、品温、包装の状態など'],
  ['fridge', '②冷蔵庫内の温度の確認', '10℃以下', 'fridge_temp'],
  ['freezer', '②冷凍庫内の温度の確認', '−15℃以下', 'freezer_temp'],
  ['cross', '③交差（二次）汚染の防止', '用途別使用、冷蔵庫内の区分など'],
  ['tools', '④器具などの洗浄・消毒', '使用した後の器具など'],
  ['toilet', '⑤トイレの洗浄・消毒', '掃除用手袋等、便座等の消毒'],
  ['health', '⑥従業員の健康管理・清潔な作業着の着用など', '体調、手指の傷、清潔な作業着'],
  ['hands', '⑦衛生的な手洗いの実施', 'トイレ後、調理前、ゴミを触った後など'],
];
const CCP = [
  ['raw', '非加熱で提供', '洗浄・冷蔵・手洗等'],
  ['hot', '加熱後直ちに提供', '加熱'],
  ['hold', '加熱後、高温保管して提供', '加熱・高温保管'],
  ['reheat', '加熱後冷却し、再加熱して提供', '加熱・冷却・冷蔵・再加熱・冷蔵'],
  ['cool', '加熱後冷却して提供', '加熱・冷却・冷蔵・手洗い'],
];

/* ───────── 共通 ───────── */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const jst = v => { const d = new Date(new Date(v).getTime() + 9 * 3600e3).toISOString(); return { ymd: d.slice(0, 10), hm: d.slice(11, 16) }; };
const today = () => jst(Date.now()).ymd;
const addDay = d => new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
const wdOf = d => '日月火水木金土'[new Date(d + 'T00:00:00Z').getUTCDay()];
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const reiwa = y => `令和${y - 2018}年`;
const jpDate = d => `${reiwa(Number(d.slice(0, 4)))}${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`;
const fyOf = d => Number(d.slice(0, 4)) - (Number(d.slice(5, 7)) < 4 ? 1 : 0);
const lines = t => String(t == null ? '' : t).split('\n');
/* 印は1文字ずつ塗る。折り返した <mark> をまとめて塗ると、PDF（html2canvas）では四角い塗りが前の文字を隠す（2026-12-24 実測） */
const markup = t => esc(t).replace(/［要(?:確認|記入)[^］]*］/g, m => `<mark>${[...m].map(c => `<i>${c}</i>`).join('')}</mark>`);
const uniq = a => [...new Set(a.filter(Boolean))];

/* 呼び方は index.html の sb() と同じ（tests/e2e/schema-columns が表と列を本番と突き合わせる）。読むときは1,000行ずつ続きを取る */
async function sb(method, table, body, query = '') {
  if (method !== 'GET') return sbOnce(method, table, body, query);
  const out = [];
  for (let off = 0; ; off += 1000) {
    const r = await sbOnce(method, table, null, `${query}&limit=1000&offset=${off}`);
    out.push(...r);
    if (r.length < 1000) return out;
  }
}
async function sbOnce(method, table, body, query) {
  const headers = { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' };
  if (method !== 'GET') headers.Prefer = 'return=representation';
  const res = await fetch(`${SB_URL}/rest/v1/${table}${query}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const t = await res.text();
  if (!res.ok) { let m = t; try { m = JSON.parse(t).message || t; } catch (e) { /* 文字のまま出す */ } throw new Error(`${res.status} ${m}`.slice(0, 160)); }
  return t ? JSON.parse(t) : [];
}
function toast(msg, bad) {
  const t = $('toast'); t.textContent = msg; t.className = 'ui' + (bad ? ' bad' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, bad ? 8000 : 3200);
}

/* ───────── 読み込み ───────── */
let FY = fyOf(today()), TAB = 'pack', D = null;
const range = () => { const a = `${FY}-04-01`, z = `${FY + 1}-03-31`, t = today(); return [a, z < t ? z : t, z]; };
async function load() {
  const fy = FY; const [a, b, z] = range();
  $('state').textContent = '読み込み中…'; $('errs').innerHTML = ''; $('sheets').innerHTML = '';
  const d = { temps: [], checks: [], work: new Set(), fac: {}, plan: {}, acts: [], evs: [], sales: [] };
  const fails = [];
  const q = async (label, f) => { try { await f(); } catch (e) { fails.push(`${label}（${e.message}）`); } };
  const items = [...UNITS.map(u => u.k), METAL].map(k => `"${k}"`).join(',');
  await Promise.all([
    q('庫内温度の記録', async () => { d.temps = await sb('GET', 'cleaning_logs', null, `?room=eq.${encodeURIComponent('冷蔵・冷凍庫')}&cleaned_at=gte.${a}T00:00:00%2B09:00&cleaned_at=lte.${b}T23:59:59%2B09:00&select=id,staff_name,cleaned_at,temperature,note&order=cleaned_at.asc,id.asc`); }),
    q('施設チェックの記録', async () => { d.checks = await sb('GET', 'facility_check_logs', null, `?check_date=gte.${a}&check_date=lte.${b}&cycle=eq.${encodeURIComponent('日')}&item=in.(${encodeURIComponent(items)})&select=id,check_date,room,item,result,value,note,staff_name,created_at&order=check_date.asc,id.asc`); }),
    q('出勤の記録', async () => { (await sb('GET', 'attendance', null, `?work_date=gte.${a}&work_date=lte.${b}&clock_in=not.is.null&select=id,work_date&order=work_date.asc,id.asc`)).forEach(x => d.work.add(x.work_date)); }),
    q('施設情報・様式7の文章', async () => { (await sb('GET', 'app_settings', null, '?key=in.(haccp_facility,haccp_ccp_plan)&select=key,value&order=key.asc')).forEach(r => { if (r.key === 'haccp_facility') d.fac = r.value || {}; else d.plan = r.value || {}; }); }),
    q('改善措置記録表', async () => { d.acts = (await sb('GET', 'haccp_corrective_actions', null, `?deleted_at=is.null&occurred_on=gte.${a}&occurred_on=lte.${z}&select=*&order=occurred_on.asc,id.asc`)).filter(x => x.occurred_on); }),
    q('出店の衛生記録', async () => { d.evs = (await sb('GET', 'event_hygiene_logs', null, `?deleted_at=is.null&event_date=gte.${a}&event_date=lte.${z}&select=*&order=event_date.asc,id.asc`)).filter(x => x.event_date); }),
    q('イベント出店の予定', async () => { d.sales = (await sb('GET', 'sale_events', null, `?deleted_at=is.null&event_date=gte.${a}&event_date=lte.${z}&select=id,event_date,title,venue_name,start_time,end_time,staff_names,event_venues(consignment),sale_event_items(item_name,part_name)&order=event_date.asc,id.asc`)).filter(x => x.event_date); }),
  ]);
  if (fy !== FY) return;                                    // 読み込み中に年度を変えた
  D = d; D.fails = fails;
  $('state').textContent = `${jpDate(a)}〜${jpDate(lastDay())} の記録`;
  if (fails.length) $('errs').innerHTML = `<div class="err">読み込めなかった記録があります。この状態の書類は出さず、開き直してください。<br>${fails.map(esc).join('<br>')}</div>`;
  render();
}

/* ───────── 日ごとの記録を1行にまとめる ───────── */
const isLate = n => /追記/.test(n || '');                   // 後から通常の値を補ったもの（測定値ではない）
const isCopy = n => /転記/.test(n || '');                   // 月次業務報告書から写したもの
const staffName = s => /記名なし/.test(s || '') ? '' : (s || '');
function overLimit(kind, v) { const n = Number(String(v).replace(/[−ー－]/g, '-')); return String(v).trim() !== '' && isFinite(n) && n > LIMIT[kind]; }
function dayRow(d) {
  const fc = D.checks.filter(c => c.check_date === d);
  const units = UNITS.map(u => fc.find(c => c.item === u.k));
  const metal = fc.find(c => c.item === METAL);
  const logs = D.temps.filter(l => l.temperature && jst(l.cleaned_at).ymd === d);
  const real = logs.filter(l => !isLate(l.note)), late = logs.length > 0 && !real.length;
  const r = { d, metal, kind: 'none', work: D.work.has(d) || logs.length > 0 || fc.length > 0, late };
  const entered = x => { const j = jst(x.created_at); return j.ymd > d ? { late: j.ymd } : { hm: j.hm }; };
  if (metal) r.metalAt = entered(metal);
  const seen = units.filter(Boolean);
  if (seen.some(c => String(c.value || '').trim() !== '')) {
    r.kind = 'units'; r.vals = units.map(c => c ? String(c.value == null ? '' : c.value) : '');
    r.at = entered(seen[0]); r.staff = uniq(seen.map(c => c.staff_name)).join('・');
    r.bad = UNITS.some((u, i) => overLimit(u.kind, r.vals[i])) || seen.some(c => c.result && c.result !== '可');
    r.note = uniq(seen.map(c => c.note)).join(' / ');
  } else if (real.length) {
    const l = real[real.length - 1];
    const f = /冷蔵\s*(-?\d+(?:\.\d+)?)/.exec(l.temperature), z = /冷凍\s*(-?\d+(?:\.\d+)?)/.exec(l.temperature);
    r.kind = isCopy(l.note) ? 'copy' : 'rep'; r.fridge = f ? f[1] : ''; r.freezer = z ? z[1] : '';
    r.at = r.kind === 'copy' || /時刻の記載なし/.test(l.note || '') ? {} : { hm: jst(l.cleaned_at).hm }; r.staff = staffName(l.staff_name);
    r.bad = overLimit('冷蔵', r.fridge) || overLimit('冷凍', r.freezer);
    r.note = r.kind === 'copy' ? '転記' : /後日記入/.test(l.note || '') ? '後日記入' : '';
  } else if (seen.length) {
    r.kind = 'check'; r.at = entered(seen[0]); r.staff = uniq(seen.map(c => c.staff_name)).join('・');
    r.allOk = seen.every(c => c.result === '可');
  }
  return r;
}
/* 今日の分は、まだ記録していなければ載せない（「記録なし」と出すと抜けに見える） */
function lastDay() { const b = range()[1]; if (b !== today()) return b; const r = dayRow(b); return r.kind === 'none' && !r.metal ? new Date(Date.parse(b + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10) : b; }
function months() {
  const a = range()[0], b = lastDay(); const out = [];
  let d = a;
  while (d <= b) { const m = d.slice(0, 7); const days = []; while (d.slice(0, 7) === m && d <= b) { days.push(dayRow(d)); d = addDay(d); } out.push({ m, days }); }
  return out;
}
const mLabel = m => `${reiwa(Number(m.slice(0, 4)))}${Number(m.slice(5, 7))}月分`;
const foot = (name) => `<div class="ft"><span>${esc(FAC.name)}（${esc(FAC.addr)}）</span><span>${esc(name)}　出力 ${jpDate(today())}</span></div>`;
const seal = '<span class="seal">確認印</span>';

/* ───────── 紙: 表紙・記録の状況 ───────── */
function sheetCover(ms) {
  const f = D.fac || {}; const a = range()[0], b = lastDay();
  const rows = ms.map(({ m, days }) => {
    const n = k => days.filter(x => x.kind === k).length, w = days.filter(x => x.work).length;
    const rec = n('units') + n('copy') + n('rep'), met = days.filter(x => x.metal);
    const late = days.filter(x => x.kind === 'units' || x.kind === 'copy' || x.kind === 'rep').filter(x => x.bad).length;
    const how = [n('units') && `1台ずつ ${n('units')}日`, n('rep') && `冷蔵・冷凍の代表 ${n('rep')}日`, n('copy') && `月次業務報告書から転記 ${n('copy')}日`].filter(Boolean).join('、') || '—';
    const bulk = met.filter(x => x.metalAt.late).length;
    return `<tr><td class="c">${Number(m.slice(5))}月</td><td class="c">${w}</td><td class="c">${rec}</td><td>${how}</td><td class="c">${late}</td><td class="c">${met.length}</td><td>${met.length ? (met.every(x => x.metal.result === '可') ? 'すべて可' : `否 ${met.filter(x => x.metal.result !== '可').length}日`) + (bulk ? `（うち${bulk}日は後日まとめて入力）` : '') : '記録なし'}</td></tr>`;
  }).join('');
  const lateDays = ms.flatMap(x => x.days).filter(x => x.late && x.kind !== 'units').map(x => x.d);
  const li = (k, v) => `<tr><th style="width:38mm">${k}</th><td>${esc(v || '')}</td></tr>`;
  return `<div class="sheet" data-part="cover"><div class="form">HACCPの考え方を取り入れた衛生管理</div><h1>重要管理の記録　令和${FY - 2018}年度</h1>
  <p style="margin:1mm 0 4mm">対象の期間：${jpDate(a)}〜${jpDate(b)}</p>
  <table>${li('施設の名称', FAC.name)}${li('所在地', FAC.addr)}${li('営業者', f.operator)}${li('営業許可', [f.license_no, f.license_date].filter(Boolean).join('　'))}${li('衛生管理者', f.hygiene_manager)}</table>
  <h2>綴ってあるもの</h2>
  <table><tr><th style="width:62mm">書類</th><th>内容</th></tr>
  <tr><td>様式7　重要管理のポイント</td><td>①冷蔵・冷凍による製品の保管　②金属探知</td></tr>
  <tr><td>様式8　改善措置記録表</td><td>${D.acts.length ? `${D.acts.length}件` : '該当の記録なし（様式のみ）'}</td></tr>
  <tr><td>冷蔵庫内・冷凍庫内温度チェック表</td><td>${ms.length}か月分</td></tr>
  <tr><td>金属探知機チェック表</td><td>${ms.filter(x => x.days.some(y => y.metal)).length}か月分</td></tr></table>
  <h2>記録の状況</h2>
  <table style="font-size:8.6pt"><colgroup><col style="width:11mm"><col style="width:15mm"><col style="width:19mm"><col style="width:52mm"><col style="width:17mm"><col style="width:19mm"><col></colgroup><tr><th class="c" rowspan="2">月</th><th class="c" rowspan="2">作業日</th><th class="c" colspan="3">庫内温度</th><th class="c" colspan="2">金属探知機の作動確認</th></tr>
  <tr><th class="c">記録の日数</th><th>記録のしかた</th><th class="c">基準の外</th><th class="c">確認の日数</th><th>結果</th></tr>${rows}</table>
  <div class="nt"><div>・「作業日」は、出勤か点検の記録がある日。基準は、冷蔵10℃以下・冷凍−15℃以下。</div>
  ${lateDays.length ? `<div>・${md(lateDays[0])}〜${md(lateDays[lateDays.length - 1])}のうち${lateDays.length}日は、作業の日に温度の数値を残していなかった。後日に通常の値を補った記録はあるが、測定した値ではないため、この綴りでは「温度の記録なし」とし、日数に入れていない。</div>` : ''}</div>
  ${foot('表紙')}</div>`;
}

/* ───────── 紙: 様式7 ───────── */
const planText = (p, id, def) => { const s = D.plan && D.plan[p]; return s && typeof s[id] === 'string' ? s[id] : def; };
function sheetPlan(p) {
  const def = PLAN_DEF[p];
  const body = def.rows.map(([id, h, sub, t]) => {
    if (!id) return `<tr><th colspan="2">${esc(h)}</th></tr>`;
    const v = lines(planText(p, id, t)).map(l => `<div class="${/^[①-⑳【・（]/.test(l) ? '' : 'p0'}">${/^【[^】]*】$|^【[AB]】/.test(l) ? `<b>${markup(l)}</b>` : markup(l)}</div>`).join('');
    return `<tr><th class="${sub ? 'sub' : ''}">${sub ? '・' : ''}${esc(h)}</th><td>${v}</td></tr>`;
  }).join('');
  return `<div class="sheet" data-part="plan" style="font-size:${p === 'metal' ? 8.7 : 9}pt"><div class="hd"><div><div class="form">様式7</div><h1>${esc(def.title)}</h1></div></div>
  <table class="plan"><colgroup><col style="width:33mm"><col></colgroup><tr><th class="c">項　目</th><th class="c">内　容</th></tr>${body}</table>${foot('様式7')}</div>`;
}

/* ───────── 紙: 様式8 ───────── */
function sheetAct(x) {
  const f = D.fac || {}; const b = v => v ? lines(v).map(l => `<div class="${/^[①-⑳・]/.test(l) ? '' : 'p0'}">${markup(l)}</div>`).join('') : (x.id ? markup('［要記入］') : '');
  const when = x.occurred_on ? jpDate(x.occurred_on) + (x.occurred_to && x.occurred_to !== x.occurred_on ? `〜${jpDate(x.occurred_to)}` : '') : '';
  return `<div class="sheet" data-part="act">${x.id && x.status !== '確定' ? '<div class="stamp">下書き</div>' : ''}<div class="form">様式8</div><h1 style="margin-bottom:3mm">改善措置記録表</h1>
  <table class="act"><tr><th>工　程</th><td>${esc(x.process || '')}</td><th style="width:26mm">逸脱年月日</th><td>${when}</td></tr>
  <tr><th>担当者氏名</th><td>${b(x.staff_name)}</td><th>衛生管理者氏名</th><td>${esc(x.manager_name || (x.id ? f.hygiene_manager : '') || '')}</td></tr>
  <tr class="big"><th>逸脱内容<br>（どのような不良があったか）</th><td colspan="3">${b(x.deviation)}</td></tr>
  <tr class="big"><th>措置内容<br>（どのような改善策を講じたか）</th><td colspan="3">${b(x.action)}</td></tr>
  <tr class="big"><th>改善の評価<br>（今後、この不良が起きないために、どのようなことを実施したらよいか）</th><td colspan="3">${b(x.evaluation)}</td></tr></table>${foot('様式8')}</div>`;
}

/* ───────── 紙: 温度・金属探知（月ごと） ───────── */
const nameCell = s => `<td class="c"${String(s).length > 8 ? ' style="font-size:7.6pt;line-height:1.1"' : ''}>${esc(s)}</td>`;
const dayCell = x => `<td class="c${wdOf(x.d) === '日' ? ' sun' : ''}">${Number(x.d.slice(8))} (${wdOf(x.d)})</td>`;
const atText = a => !a ? '' : a.hm ? a.hm : a.late ? `${md(a.late)}入力` : '—';
function sheetTemp({ m, days }) {
  const neg = v => esc(String(v).replace(/^-/, '−'));
  const rows = days.map(x => {
    if (x.kind === 'units') return `<tr>${dayCell(x)}<td class="c">${atText(x.at)}</td>${x.vals.map((v, i) => `<td class="c${overLimit(UNITS[i].kind, v) ? ' bad' : ''}">${neg(v)}</td>`).join('')}<td class="c${x.bad ? ' bad' : ''}">${x.bad ? '要確認' : '適'}</td>${nameCell(x.staff)}<td>${esc(x.note || '')}</td></tr>`;
    if (x.kind === 'copy' || x.kind === 'rep') return `<tr>${dayCell(x)}<td class="c">${atText(x.at)}</td><td class="c">${neg(x.fridge)}</td><td class="c" colspan="6">${neg(x.freezer)}</td><td class="c${x.bad ? ' bad' : ''}">${x.bad ? '要確認' : '適'}</td>${nameCell(x.staff || '記名なし')}<td>${esc(x.note)}</td></tr>`;
    if (x.kind === 'check') return `<tr>${dayCell(x)}<td class="c">${atText(x.at)}</td><td class="c non" colspan="7">温度の記録なし（7台の点検は${x.allOk ? '「可」' : '<b class="bad">「可」以外あり</b>'}）</td><td class="c non">—</td>${nameCell(x.staff)}<td></td></tr>`;
    return `<tr>${dayCell(x)}<td class="c non">—</td><td class="c non" colspan="7">${x.work ? '記録なし' : '作業なし'}</td><td class="c non">—</td><td class="c non">—</td><td></td></tr>`;
  }).join('');
  const has = k => days.some(x => x.kind === k), notes = ['管理基準：冷蔵 10℃以下、冷凍 −15℃以下（単位 ℃）。判定「適」は、記録した値がすべて基準の内。'];
  if (has('units')) notes.push('退勤時の施設チェックで、7台を1台ずつ登録。入力欄には目安の温度があらかじめ入っていて、違うときに書き換える方式。');
  if (has('copy')) notes.push('「転記」は、月次業務報告書の記録をシステムに写したもの。冷凍は1台ずつの記録がなく、代表の値。確認した時刻の記載なし。');
  if (has('check')) notes.push('「温度の記録なし」は、温度の数値を残していない日。冷蔵庫・冷凍庫の点検（可・否）だけを行っていた。' + (days.some(x => x.kind === 'check' && x.at.late) ? '時刻の欄の「○/○入力」は、その日にまとめて入力したもの。' : ''));
  if (days.some(x => x.kind === 'none' && x.work)) notes.push('「記録なし」は、出勤の記録はあるが、温度の記録も点検の記録もない日。');
  return `<div class="sheet" data-part="temp" data-m="${m}"><div class="hd"><div><h1>冷蔵庫内・冷凍庫内温度チェック表</h1></div><div class="r">${mLabel(m)}</div><div class="r">衛生管理者 ${seal}</div></div>
  <table class="daily"><colgroup><col style="width:14mm"><col style="width:15mm">${UNITS.map(() => '<col style="width:14.6mm">').join('')}<col style="width:12mm"><col style="width:27mm"><col></colgroup>
  <thead><tr><th>日</th><th>時刻</th>${UNITS.map(u => `<th>${esc(u.t)}</th>`).join('')}<th>判定</th><th>記録者</th><th>備考</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="nt">${notes.map(n => `<div>・${n}</div>`).join('')}</div>${foot('温度チェック表')}</div>`;
}
function sheetMetal({ m, days }) {
  const rows = days.map(x => {
    const c = x.metal;
    if (!c) return `<tr>${dayCell(x)}<td class="c non">—</td><td class="c non">—</td><td class="c non">${x.work ? '記録なし' : '作業なし'}</td><td class="c non">—</td><td></td></tr>`;
    return `<tr>${dayCell(x)}<td class="c">${atText(x.metalAt)}</td><td class="c">${esc(c.room)}</td><td class="c${c.result === '可' ? '' : ' bad'}">${esc(c.result || '')}</td>${nameCell(c.staff_name || '')}<td>${esc(c.note || '')}</td></tr>`;
  }).join('');
  const late = days.filter(x => x.metal && x.metalAt.late).length;
  return `<div class="sheet" data-part="metal" data-m="${m}"><div class="hd"><div><h1>金属探知機チェック表</h1></div><div class="r">${mLabel(m)}</div><div class="r">衛生管理者 ${seal}</div></div>
  <table class="daily"><colgroup><col style="width:16mm"><col style="width:20mm"><col style="width:24mm"><col style="width:40mm"><col style="width:28mm"><col></colgroup>
  <thead><tr><th>日</th><th>時刻</th><th>設置場所</th><th>作動の確認<br>（正しく作動するか）</th><th>記録者</th><th>備考（異常のときの対応）</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="nt"><div>・退勤時の施設チェックの記録。「可」は、金属探知機が正しく作動することを確認したもの。</div>${late ? `<div>・時刻の欄の「○/○入力」（${late}日）は、その日にまとめて入力したもの。</div>` : ''}</div>${foot('金属探知機チェック表')}</div>`;
}

/* ───────── 紙: 出店の自主管理ファイル ───────── */
const evDone = e => Object.keys(e.checks || {}).length > 0 || e.fridge_temp || e.freezer_temp;
const evMissing = e => [...GEN.filter(g => !g[3]), ...CCP].filter(([k]) => !(e.checks || {})[k]).length;
const evLate = e => e.recorded_at && jst(e.recorded_at).ymd !== e.event_date ? jst(e.recorded_at).ymd : '';
const deg = v => { const t = String(v == null ? '' : v).trim(); return !t ? '' : /^[-−－]?\d+(\.\d+)?$/.test(t) ? t.replace(/^[-－]/, '−') + '℃' : t; };
function sheetStandCover() {
  const f = D.fac || {}, evs = D.evs; const li = (k, v) => `<tr><th style="width:42mm">${k}</th><td>${esc(v || '')}</td></tr>`;
  return `<div class="sheet land" data-part="standcover"><h1>食品衛生自主管理の記録（出店）　令和${FY - 2018}年度</h1><p style="margin:1mm 0 3mm">合同会社アルコとして出店した日の衛生管理の記録。委託販売は含まない。</p>
  <table>${li('屋号又は法人名', '合同会社アルコ（' + FAC.name + '）')}${li('所在地', FAC.addr)}${li('営業者又は責任者氏名', String(f.hygiene_manager || ''))}</table>
  <h2>出店した日</h2><table style="font-size:8.8pt"><tr><th class="c" style="width:26mm">日</th><th style="width:62mm">出店名・場所</th><th class="c" style="width:28mm">時間</th><th>提供した物</th><th style="width:40mm">出店した人</th><th class="c" style="width:34mm">点検の記録</th></tr>
  ${evs.length ? evs.map(e => `<tr><td class="c">${md(e.event_date)}（${wdOf(e.event_date)}）</td><td>${esc(e.event_name)}${e.place ? '<br>' + esc(e.place) : ''}</td><td class="c">${esc(e.open_time || '')}</td><td>${esc(e.menu || '')}</td><td>${esc(e.staff_names || '')}</td><td class="c">${!evDone(e) ? markup('［要記入］') : evLate(e) ? `あり（${md(evLate(e))}記入）` : 'あり'}</td></tr>`).join('') : '<tr><td colspan="6" class="c">登録なし</td></tr>'}</table>
  <div class="nt"><div>・点検項目は「食品衛生自主管理ファイル（小規模な一般飲食店事業者向け）」（公益社団法人千葉県食品衛生協会）の記録表と同じ。</div></div>${foot('出店の記録')}</div>`;
}
function sheetStand(m, evs) {
  const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  const cell = (e, [k, , , tk]) => { const v = tk ? deg(e[tk]) : (e.checks || {})[k] || ''; return `<td class="v"${tk ? ' style="font-size:7.6pt;line-height:1.1"' : ''}>${esc(v)}</td>`; };
  let rows = '';
  for (let i = 1; i <= last; i++) {
    const d = `${m}-${String(i).padStart(2, '0')}`, es = evs.filter(e => e.event_date === d);
    if (!es.length) rows += `<tr><td>${i}</td>${'<td></td>'.repeat(17)}</tr>`;
    es.forEach(e => {
      const note = [evLate(e) ? `（${md(evLate(e))}記入）` : '', evDone(e) ? '' : markup('［要記入］'), esc(e.note || '')].filter(Boolean).join(' ');
      rows += `<tr class="ev"><td><b>${i}</b></td><td class="l">${esc(e.event_name)}${e.place ? `<br>${esc(e.place)}` : ''}</td><td class="l">${esc(e.menu || '')}</td>${GEN.map(g => cell(e, g)).join('')}${CCP.map(g => cell(e, g)).join('')}<td>${esc(e.recorder || '')}</td><td class="l">${note}</td></tr>`;
    });
  }
  return `<div class="sheet land" data-part="stand" data-m="${m}"><div class="hd" style="margin-bottom:1.5mm"><div><h1>記録表（出店）　${mLabel(m)}</h1></div><div class="r">○か×で記入（その日に無い項目は「－」）。×の場合は、特記事項に理由と対応を書く。</div><div class="r">責任者確認欄 <span class="seal" style="width:11mm;height:9mm">印</span></div></div>
  <table class="stand"><colgroup><col style="width:7mm"><col style="width:33mm"><col style="width:27mm">${GEN.map(() => '<col style="width:12.2mm">').join('')}${CCP.map(() => '<col style="width:12.2mm">').join('')}<col style="width:15mm"><col></colgroup>
  <thead><tr><th rowspan="3">日</th><th rowspan="3">出店名・場所</th><th rowspan="3">提供した物</th><th colspan="8" style="height:4.4mm">一般衛生管理の点検項目</th><th colspan="5">重要管理の点検項目</th><th rowspan="3">記録<br>者名</th><th rowspan="3">特記事項</th></tr>
  <tr>${[...GEN, ...CCP].map(g => `<th>${esc(g[1])}</th>`).join('')}</tr><tr>${[...GEN, ...CCP].map(g => `<th class="g">${esc(g[2])}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>${foot('出店の記録')}</div>`;
}

/* ───────── 画面 ───────── */
const PARTS = [['cover', '表紙・記録の状況'], ['plan', '様式7　重要管理のポイント（2枚）'], ['act', '様式8　改善措置記録表'], ['temp', '冷蔵庫内・冷凍庫内温度チェック表（月ごと）'], ['metal', '金属探知機チェック表（月ごと）']];
const off = new Set();
function packSheets() {
  const ms = months(), out = [];
  if (!off.has('cover')) out.push(sheetCover(ms));
  if (!off.has('plan')) out.push(sheetPlan('cold'), sheetPlan('metal'));
  if (!off.has('act')) out.push(...(D.acts.length ? D.acts.map(sheetAct) : [sheetAct({})]));
  if (!off.has('temp')) out.push(...ms.map(sheetTemp));
  if (!off.has('metal')) out.push(...ms.filter(x => x.days.some(y => y.metal)).map(sheetMetal));
  return out;
}
function standSheets() {
  const by = {}; D.evs.forEach(e => (by[e.event_date.slice(0, 7)] = by[e.event_date.slice(0, 7)] || []).push(e));
  return [sheetStandCover(), ...Object.keys(by).sort().map(m => sheetStand(m, by[m]))];
}
function render() {
  if (!D) return;
  const pack = TAB === 'pack';
  $('tab-pack').setAttribute('aria-selected', pack); $('tab-stand').setAttribute('aria-selected', !pack);
  $('ui-pack').hidden = !pack; $('ui-stand').hidden = pack;
  $('pagecss').textContent = `@page{size:A4 ${pack ? 'portrait' : 'landscape'};margin:0}`;
  $('sheets').innerHTML = (pack ? packSheets() : standSheets()).join('');
  fit();
  const blocked = D.fails.length > 0;
  document.querySelectorAll('#dl-pack,#dl-stand,[data-print]').forEach(b => { b.disabled = blocked; });
  if (pack) {
    $('parts').innerHTML = PARTS.map(([k, t]) => `<label><input type="checkbox" data-part="${k}" ${off.has(k) ? '' : 'checked'}><span>${t}</span></label>`).join('');
    const q = Object.keys(PLAN_DEF).map(p => [PLAN_DEF[p].title.replace(/^重要管理のポイント /, ''), PLAN_DEF[p].rows.filter(r => r[0]).reduce((n, r) => n + (planText(p, r[0], r[3]).match(/［要確認/g) || []).length, 0)]).filter(x => x[1]);
    const dr = D.acts.filter(x => x.status !== '確定').length;
    const li = [...q.map(([t, n]) => `様式7 ${esc(t)}：要確認 ${n}か所（黄色いところ）`), ...(dr ? [`様式8：下書き ${dr}件（「確定」にすると「下書き」の印が消えます）`] : [])];
    $('todo').innerHTML = li.length ? `<div class="warn"><b>出す前に確認が要るところ</b><ul>${li.map(x => `<li>${x}</li>`).join('')}</ul></div>` : '<p class="ok">✓ 確認が要るところはありません</p>';
    planForm(); actList();
  } else evList();
}
function fit() { const w = $('sheets').parentElement.clientWidth - 22; const s = $('sheets').querySelector('.sheet'); if (!s) return; $('sheets').style.zoom = 1; $('sheets').style.zoom = Math.min(1, w / s.offsetWidth); }

/* 様式7 を直す */
function planForm() {
  if ($('plan-form').dataset.fy === String(FY) && $('plan-ed').open) return;      // 書いている途中は消さない
  $('plan-form').dataset.fy = FY;
  $('plan-form').innerHTML = `<p class="lead">［要確認：…］を消して、実際のやり方に直します。</p>` + Object.keys(PLAN_DEF).map(p => `<h3 style="font-size:15px;margin:14px 0 2px">${esc(PLAN_DEF[p].title)}</h3>` + PLAN_DEF[p].rows.map(([id, h, sub, t]) => {
    if (!id) return `<div style="font-weight:700;margin-top:12px">${esc(h)}</div>`;
    const v = planText(p, id, t); return `<label class="f">${esc(h)}<textarea data-p="${p}" data-id="${id}" rows="${Math.min(12, Math.max(1, lines(v).length + Math.floor(v.length / 60)))}" style="min-height:44px">${esc(v)}</textarea></label>`;
  }).join('')).join('') + '<div class="row" style="margin-top:12px"><button class="btn pri" id="plan-save">💾 保存する</button></div>';
  $('plan-save').onclick = async e => {
    const val = { saved_at: new Date().toISOString() };
    $('plan-form').querySelectorAll('textarea').forEach(t => { (val[t.dataset.p] = val[t.dataset.p] || {})[t.dataset.id] = t.value.trim(); });
    await save(e.target, async () => {
      const cur = await sb('GET', 'app_settings', null, '?key=eq.haccp_ccp_plan&select=key');
      if (cur.length) await sb('PATCH', 'app_settings', { value: val, updated_at: val.saved_at }, '?key=eq.haccp_ccp_plan'); else await sb('POST', 'app_settings', { key: 'haccp_ccp_plan', value: val });
      D.plan = val; $('plan-ed').open = false; render();
    }, '様式7を保存しました');
  };
}
async function save(btn, fn, okMsg) {
  btn.disabled = true;
  try { await fn(); toast(okMsg); } catch (e) { toast('保存できませんでした: ' + e.message, true); } finally { btn.disabled = false; }
}

/* 様式8 */
function actList() {
  $('act-list').innerHTML = D.acts.map(x => `<div class="item"><div><b>${md(x.occurred_on)}${x.occurred_to && x.occurred_to !== x.occurred_on ? '〜' + md(x.occurred_to) : ''}　${esc(x.process)}</b><span class="tag ${x.status === '確定' ? 'g' : 'y'}">${esc(x.status)}</span><small>${esc(lines(x.deviation)[0].slice(0, 60))}</small></div><button class="btn sm" data-act="${x.id}">直す</button></div>`).join('') || '<p class="lead" style="margin:8px 0 0">この年度の記録はありません（様式だけが出ます）。</p>';
  $('act-list').querySelectorAll('[data-act]').forEach(b => { b.onclick = () => actForm(D.acts.find(x => x.id === b.dataset.act)); });
}
function actForm(x) {
  const n = x || { occurred_on: today(), process: ACT_PROCESS[0], status: '下書き', manager_name: (D.fac.hygiene_manager || '') };
  const ta = (k, t) => `<label class="f">${t}<textarea data-k="${k}">${esc(n[k] || '')}</textarea></label>`;
  $('act-form').hidden = false;
  $('act-form').innerHTML = `<div class="grid2"><label class="f">逸脱年月日<input type="date" data-k="occurred_on" value="${esc(n.occurred_on)}"></label><label class="f">（期間のとき）終わりの日<input type="date" data-k="occurred_to" value="${esc(n.occurred_to || '')}"></label>
  <label class="f">工程<select data-k="process">${uniq([...ACT_PROCESS, n.process]).map(p => `<option${p === n.process ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></label><label class="f">担当者氏名<input data-k="staff_name" value="${esc(n.staff_name || '')}"></label><label class="f">衛生管理者氏名<input data-k="manager_name" value="${esc(n.manager_name || '')}"></label>
  <label class="f">状態<select data-k="status"><option${n.status !== '確定' ? ' selected' : ''}>下書き</option><option${n.status === '確定' ? ' selected' : ''}>確定</option></select></label></div>
  ${ta('deviation', '逸脱内容（どのような不良があったか）')}${ta('action', '措置内容（どのような改善策を講じたか）')}${ta('evaluation', '改善の評価（今後どうするか）')}
  <div class="row" style="margin-top:10px"><button class="btn pri" id="act-save">💾 保存する</button><button class="btn" id="act-cancel">やめる</button>${x ? '<button class="btn sm" id="act-del" style="color:var(--red)">この記録を外す</button>' : ''}</div>`;
  const close = () => { $('act-form').hidden = true; $('act-form').innerHTML = ''; };
  $('act-cancel').onclick = close;
  $('act-save').onclick = e => {
    const v = {}; $('act-form').querySelectorAll('[data-k]').forEach(i => { v[i.dataset.k] = i.value.trim() || null; });
    if (!v.occurred_on || !v.deviation) { toast('逸脱年月日と逸脱内容を入れてください', true); return; }
    if (v.status === '確定' && (!v.action || !v.evaluation || !v.staff_name || /［要/.test([v.deviation, v.action, v.evaluation].join()))) { toast('確定にするには、担当者氏名・措置内容・改善の評価を入れ、［要…］を消してください', true); return; }
    v.updated_at = new Date().toISOString();
    save(e.target, async () => { const r = x ? await sb('PATCH', 'haccp_corrective_actions', v, `?id=eq.${x.id}`) : await sb('POST', 'haccp_corrective_actions', v); if (!r.length) throw new Error('書き込まれませんでした'); D.acts = D.acts.filter(a => !x || a.id !== x.id).concat(r).sort((p, q) => p.occurred_on < q.occurred_on ? -1 : 1); close(); render(); }, '改善措置記録表を保存しました');
  };
  if (x) $('act-del').onclick = e => { if (!confirm('この記録を書類から外します。よろしいですか？')) return; save(e.target, async () => { const r = await sb('PATCH', 'haccp_corrective_actions', { deleted_at: new Date().toISOString() }, `?id=eq.${x.id}`); if (!r.length) throw new Error('書き込まれませんでした'); D.acts = D.acts.filter(a => a.id !== x.id); close(); render(); }, '外しました'); };
  $('act-form').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* 出店 */
const saleMenu = s => uniq((s.sale_event_items || []).map(i => i.item_name || i.part_name)).slice(0, 6).join('、');
function saleSuggest() {
  const used = new Set(D.evs.map(e => e.sale_event_id).filter(Boolean));
  return D.sales.filter(s => !used.has(s.id) && !(s.event_venues && s.event_venues.consignment) && !/委託/.test((s.title || '') + (s.venue_name || '')));
}
function evList() {
  $('ev-list').innerHTML = D.evs.map(e => { const miss = evMissing(e); return `<div class="item"><div><b>${md(e.event_date)}（${wdOf(e.event_date)}）　${esc(e.event_name)}</b>${!evDone(e) ? '<span class="tag r">点検 未記入</span>' : miss ? `<span class="tag y">あと${miss}項目</span>` : '<span class="tag g">記入済み</span>'}<small>${[e.place, e.open_time, e.menu, e.staff_names].filter(Boolean).map(esc).join('・')}</small></div><button class="btn sm" data-ev="${e.id}">${evDone(e) ? '直す' : '点検を入れる'}</button></div>`; }).join('') || '<p class="lead" style="margin:8px 0 0">この年度の出店はまだ登録されていません。</p>';
  $('ev-list').querySelectorAll('[data-ev]').forEach(b => { b.onclick = () => evForm(D.evs.find(x => x.id === b.dataset.ev)); });
  const sg = saleSuggest();
  $('ev-sug').innerHTML = sg.length ? `<p style="font-weight:700;margin:14px 0 2px">「出店」の画面にある日（ここにはまだ無い）</p>` + sg.map(s => `<div class="item"><div>${md(s.event_date)}（${wdOf(s.event_date)}）　${esc(s.title || s.venue_name)}</div><button class="btn sm" data-sale="${s.id}">この日の記録を作る</button></div>`).join('') : '';
  $('ev-sug').querySelectorAll('[data-sale]').forEach(b => { b.onclick = () => { const s = D.sales.find(x => x.id === b.dataset.sale); evForm(null, { event_date: s.event_date, event_name: s.title || s.venue_name || '', place: s.title && s.venue_name !== s.title ? s.venue_name : '', open_time: [s.start_time, s.end_time].filter(Boolean).join('〜'), menu: saleMenu(s), staff_names: s.staff_names || '', sale_event_id: s.id }); }; });
  const n = D.evs.filter(e => !evDone(e)).length;
  $('ev-todo').innerHTML = n ? `<div class="warn"><b>点検が未記入の日が ${n}日あります。</b>そのまま出すと「［要記入］」と印字されます。</div>` : '';
}
function evForm(x, preset) {
  const n = x ? { ...x } : { event_date: today(), event_name: '', ...(preset || {}) }; const checks = { ...(n.checks || {}) };
  const tri = k => `<div class="tri" data-c="${k}">${[['○', ''], ['×', 'x'], ['－', 'na']].map(([v, c]) => `<button type="button" class="${c}" data-v="${v}" aria-pressed="${checks[k] === v}" aria-label="${v === '－' ? '該当なし' : v}">${v === '－' ? 'その日なし' : v}</button>`).join('')}</div>`;
  const line = g => `<div class="chk"><div class="t">${esc(g[1])}<small>${esc(g[2])}</small></div>${g[3] ? `<input inputmode="text" data-k="${g[3]}" value="${esc(n[g[3]] || '')}" placeholder="測った ℃">` : tri(g[0])}</div>`;
  const inp = (k, t, ty) => `<label class="f">${t}<input ${ty ? `type="${ty}"` : ''} data-k="${k}" value="${esc(n[k] || '')}"></label>`;
  $('ev-form').hidden = false;
  $('ev-form').innerHTML = `<div style="border:2px solid var(--moss);border-radius:12px;padding:12px;margin:10px 0"><div class="grid2">${inp('event_date', '出店の日', 'date')}${inp('event_name', '出店名')}${inp('place', '場所')}${inp('open_time', '時間（例 16:00〜20:00）')}${inp('menu', '提供した物')}${inp('staff_names', '出店した人')}</div>
  <h3 style="font-size:15px;margin:16px 0 4px">一般衛生管理</h3>${GEN.map(line).join('')}<h3 style="font-size:15px;margin:16px 0 4px">重要管理（その日に出した物の作り方だけ。ほかは「その日なし」）</h3>${CCP.map(line).join('')}
  <div class="grid2" style="margin-top:8px">${inp('recorder', '記録者名')}</div><label class="f">特記事項（×があれば、理由と対応）<textarea data-k="note">${esc(n.note || '')}</textarea></label>
  <div class="row" style="margin-top:10px"><button class="btn pri" id="ev-save">💾 保存する</button><button class="btn" id="ev-cancel">やめる</button>${x ? '<button class="btn sm" id="ev-del" style="color:var(--red)">この日を外す</button>' : ''}</div></div>`;
  const root = $('ev-form'), close = () => { root.hidden = true; root.innerHTML = ''; };
  root.querySelectorAll('.tri button').forEach(b => { b.onclick = () => { const k = b.parentElement.dataset.c; if (checks[k] === b.dataset.v) delete checks[k]; else checks[k] = b.dataset.v; b.parentElement.querySelectorAll('button').forEach(o => o.setAttribute('aria-pressed', checks[k] === o.dataset.v)); }; });
  $('ev-cancel').onclick = close;
  $('ev-save').onclick = e => {
    const v = { checks }; root.querySelectorAll('[data-k]').forEach(i => { v[i.dataset.k] = i.value.trim() || null; });
    ['fridge_temp', 'freezer_temp'].forEach(k => { if (v[k]) v[k] = v[k].replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/^[−ー－]/, '-').replace(/℃$/, '').trim(); });
    if (!v.event_date || !v.event_name) { toast('出店の日と出店名を入れてください', true); return; }
    const over = overLimit('冷蔵', v.fridge_temp || '') || overLimit('冷凍', v.freezer_temp || '');
    if ((Object.values(checks).includes('×') || over) && !v.note) { toast((over ? '温度が基準の外です。' : '×があります。') + '特記事項に理由と対応を書いてください', true); return; }
    if (evDone(v) && !v.recorder) { toast('記録者名を入れてください', true); return; }
    if (evDone(v) && !(x && x.recorded_at)) v.recorded_at = new Date().toISOString();
    if (!x && n.sale_event_id) v.sale_event_id = n.sale_event_id;
    v.updated_at = new Date().toISOString();
    save(e.target, async () => { const r = x ? await sb('PATCH', 'event_hygiene_logs', v, `?id=eq.${x.id}`) : await sb('POST', 'event_hygiene_logs', v); if (!r.length) throw new Error('書き込まれませんでした'); D.evs = D.evs.filter(a => !x || a.id !== x.id).concat(r).sort((p, q) => p.event_date < q.event_date ? -1 : 1); close(); render(); }, '出店の記録を保存しました');
  };
  if (x) $('ev-del').onclick = e => { if (!confirm('この日の記録を外します。よろしいですか？')) return; save(e.target, async () => { const r = await sb('PATCH', 'event_hygiene_logs', { deleted_at: new Date().toISOString() }, `?id=eq.${x.id}`); if (!r.length) throw new Error('書き込まれませんでした'); D.evs = D.evs.filter(a => a.id !== x.id); close(); render(); }, '外しました'); };
  root.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ───────── PDF（1枚ずつ画像にして A4 に貼る。部品は押したときだけ読み込む） ───────── */
const LIBS = [['html2canvas', 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js'], ['jspdf', 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js']];
const loadLib = src => new Promise((ok, ng) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ng(new Error('PDFを作る部品を読み込めませんでした。通信を確かめるか、「印刷する」から「PDFに保存」を選んでください')); document.head.appendChild(s); });
async function pdf(btn, name) {
  const label = btn.textContent; btn.disabled = true;
  const root = document.createElement('div'); root.style.cssText = 'position:absolute;left:-20000px;top:0;width:297mm';
  try {
    for (const [g, src] of LIBS) if (!window[g]) await loadLib(src);
    root.innerHTML = $('sheets').innerHTML; document.body.appendChild(root);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    let doc = null; const els = [...root.querySelectorAll('.sheet')];
    for (let i = 0; i < els.length; i++) {
      btn.textContent = `作成中… ${i + 1}/${els.length}枚`;
      const land = els[i].classList.contains('land'), o = land ? 'landscape' : 'portrait';
      const c = await window.html2canvas(els[i], { scale: 2.2, backgroundColor: '#ffffff', logging: false });
      if (!doc) doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: o }); else doc.addPage('a4', o);
      doc.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, land ? 297 : 210, land ? 210 : 297);
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(doc.output('blob')); a.download = name + '.pdf'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast(`PDFを保存しました（${els.length}枚）`);
  } catch (e) { toast('PDFを作れませんでした: ' + e.message, true); } finally { root.remove(); btn.textContent = label; btn.disabled = false; }
}

/* ───────── はじめに ───────── */
(function start() {
  let ok = false; try { ok = sessionStorage.getItem('tg_access_v1') === 'ok'; } catch (e) { /* 保存領域が使えない端末 */ }
  if (!ok) { $('gate').hidden = false; return; }
  $('app').hidden = false;
  const cur = fyOf(today());
  for (let y = cur; y >= 2026; y--) $('fy').insertAdjacentHTML('beforeend', `<option value="${y}">令和${y - 2018}年度（${y}年4月〜${y + 1}年3月）</option>`);
  if (location.hash === '#stand') TAB = 'stand';
  $('fy').onchange = () => { FY = Number($('fy').value); load(); };
  $('tab-pack').onclick = () => { TAB = 'pack'; render(); }; $('tab-stand').onclick = () => { TAB = 'stand'; render(); };
  $('parts').onchange = e => { const k = e.target.dataset.part; if (e.target.checked) off.delete(k); else off.add(k); render(); };
  $('act-new').onclick = () => actForm(null); $('ev-new').onclick = () => evForm(null);
  $('dl-pack').onclick = e => pdf(e.target, `HACCP重要管理の記録_令和${FY - 2018}年度_${today().replace(/-/g, '')}`);
  $('dl-stand').onclick = e => pdf(e.target, `食品衛生自主管理の記録_出店_令和${FY - 2018}年度_${today().replace(/-/g, '')}`);
  document.querySelectorAll('[data-print]').forEach(b => { b.onclick = () => window.print(); });
  addEventListener('resize', fit);
  load();
})();
