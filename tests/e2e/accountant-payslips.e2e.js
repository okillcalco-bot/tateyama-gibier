// 税理士さん用の給与明細ページ（payslips.html）と、給与計算からのリンク発行（2026-12-25）
//   架空データのみ。通信はすべてモック。PDF の部品は INV_PDF_LIBDIR（html2canvas・jspdf を入れた node_modules）
//   測ること: リンクの合言葉を URL に残さない／金額と明細書が給与計算の画面と1文字も違わない／PDF は1人1ページで余白に収まる／
//             CSV の合計が明細書と合う／失敗を画面に出す／作り直しは前のリンクが止まると伝えてから
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.resolve(__dirname, '../..'), LIB = process.env.INV_PDF_LIBDIR;
const TOK = 'ab12'.repeat(12), LINK = 'file://' + ROOT + '/payslips.html';
const days = (m, n) => Array.from({ length: n }, (_, i) => ({ staff_name: '架空花子', work_date: `${m}-${String(i + 1).padStart(2, '0')}`, clock_in: '08:00', clock_out: '17:10', break_minutes: 60, extra_km: i === 0 ? 12.5 : null, extra_km_note: i === 0 ? '資材の受け取り' : null }));
const L = {
  hanako: { month: '2026-11', staff_name: '架空花子', hourly_wage: 1200, work_days: 31, work_hours: 248, stopkill_count: 2, stopkill_unit: 3000, commute_count: 31, commute_round_km: 10, commute_yen_per_km: 20, health_insurance: 9000, care_insurance: 1500, pension: 17000, employment_insurance: 1500, income_tax: 5000, resident_tax: 3000, allowances: [{ label: '技術手当', amount: 2000 }], source: null },
  taro: { month: '2026-11', staff_name: '=架空,太郎', monthly_salary: 200000, base_label: '役員報酬', health_insurance: 10000, source: null },
  day: { month: '2026-11', staff_name: '架空日雇', allowances: [{ kind: 'work', label: '出店の手伝い', date: '11/3', start: '09:00', end: '15:00', hours: 6, rate: 1200, amount: 7200 }], source: null },
  old: { month: '2025-12', staff_name: '架空花子', hourly_wage: 1100, work_hours: 10, commute_fixed: 1428, source: 'Excel' },
};
const BONUS = { month: '2025-12', title: '年末賞与', staff_name: '架空花子', amount: 50000, health_insurance: 2000 };
const TRIPS = [{ staff_name: '架空花子', destination: '架空処理場', round_km: 100, trip_count: 2, yen_per_km: 20 }];
const DB = { '2025-12': { month: '2025-12', lines: [L.old], bonuses: [BONUS], trips: [], attendance: [] }, '2026-11': { month: '2026-11', lines: [L.taro, L.day, L.hanako], bonuses: [], trips: TRIPS, attendance: days('2026-11', 30) } };
const MONTHS = Object.keys(DB);
const res = []; const T = (n, ok, got) => res.push([n, !!ok, got == null ? '' : String(got).slice(0, 300)]);
const json = (rt, b, s) => rt.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(b) });

(async () => {
  const br = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const mk = async (opts = {}) => {
    const ctx = await br.newContext({ acceptDownloads: true, viewport: opts.vp || { width: 1200, height: 900 } }), p = await ctx.newPage(), S = { calls: [], err: [], mode: 'ok' };
    p.on('pageerror', e => S.err.push(e.message));
    await ctx.route('**/*', rt => { const u = rt.request().url();
      if (/^(file|data|blob|about):/.test(u)) return rt.continue();
      if (/html2canvas/.test(u)) return LIB && S.mode !== 'nolib' ? rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(LIB + '/html2canvas/dist/html2canvas.min.js') }) : rt.abort();
      if (/jspdf/.test(u)) return LIB ? rt.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(LIB + '/jspdf/dist/jspdf.umd.min.js') }) : rt.abort();
      if (/rpc\/accountant_payslips/.test(u)) { const a = JSON.parse(rt.request().postData()); S.calls.push(a);
        if (S.mode === 'down') return rt.abort(); if (S.mode === '500') return json(rt, { message: 'x' }, 500);
        if (a.p_token !== TOK || S.mode === 'revoked') return json(rt, { ok: false, error: 'リンクが無効です' });
        const to = a.p_to || a.p_from || MONTHS[MONTHS.length - 1], from = a.p_from || to;
        return json(rt, { ok: true, months: MONTHS, from, to, data: MONTHS.filter(m => m >= from && m <= to).map(m => DB[m]) }); }
      return rt.abort(); });
    return { ctx, p, S };
  };
  const text = (p, s) => p.$eval(s, e => e.innerText.trim());
  const frame = async p => (await (await p.$('#view')).contentFrame());

  // 1. 開く
  const { ctx, p, S } = await mk();
  await p.goto(LINK + '#t=' + TOK); await p.waitForSelector('#app:not([hidden])'); await p.waitForTimeout(300);
  T('開くと最新の1か月が出る', (await text(p, '#sum')).startsWith('2026年11月') && await p.$$eval('#from option', o => o.length) === 2, await text(p, '#sum'));
  T('合言葉が URL に残らない・履歴は増えない', !(await p.evaluate(() => location.href)).includes(TOK) && await p.evaluate(() => history.length) <= 2);
  T('検索に載せない・参照元を送らない', await p.$('meta[name=robots][content=noindex]') && await p.$('meta[name=referrer][content=no-referrer]'));
  const slips = await (await frame(p)).$$eval('.slip', e => e.map(x => x.innerHTML));
  T('明細書は人数分（3枚）', slips.length === 3, slips.length);

  // 2. 給与計算の画面と1文字も違わない
  const q = await ctx.newPage(); const st = { active: false, issue: 0 }; const dialogs = []; let accept = true;
  q.on('dialog', d => { dialogs.push(d.message()); accept ? d.accept() : d.dismiss(); });
  await q.addInitScript(() => { try { localStorage.setItem('tg_staff_key', 'k'); } catch (e) {} });
  await q.route('**/rest/v1/**', rt => { const u = rt.request().url(), b = rt.request().postData(), a = b ? JSON.parse(b) : {};
    if (/admin_payroll_list/.test(u)) { const d = DB['2026-11']; return json(rt, { lines: d.lines, bonuses: [], trips: TRIPS, trip_rates: [], staff: [], attendance: [{ staff_name: '架空花子', days: 30, hours: 1, extra_km: 12.5 }] }); }
    if (/admin_accountant_payslip_link/.test(u)) {
      if (st.fail) return json(rt, { message: 'つながりません' }, 500);
      if (a.p_action === 'issue') { st.issue++; const had = st.active; st.active = true; return json(rt, { ok: true, token: TOK, replaced: had }); }
      if (a.p_action === 'revoke') { st.active = false; return json(rt, { ok: true, revoked: true }); }
      return json(rt, { ok: true, active: st.active, created_at: '2026-12-25T00:00:00Z', last_seen_at: null }); }
    if (/attendance/.test(u)) return json(rt, /stopkill/.test(u) ? [] : days('2026-11', 30)); return json(rt, []); });
  await q.goto('file://' + ROOT + '/payroll.html'); await q.waitForTimeout(400);
  await q.evaluate(a => { window.__att = a; }, days('2026-11', 30));
  const mine = await q.evaluate(() => { const d = document.createElement('div'); d.innerHTML = lines.map(l => payslipSection(l, '2026-11', l.staff_name === '架空花子' ? window.__att : [])).join('\n'); return { slips: [...d.querySelectorAll('.slip')].map(x => x.innerHTML), net: lines.map(l => calc(l).net) }; });
  T('明細書の中身が給与計算の画面と完全に同じ', JSON.stringify(mine.slips) === JSON.stringify(slips), mine.slips.length);
  // 手計算: 1200×248=297,600 ＋ 止めさし6,000 ＋ 通勤 10×20×31=6,200 ＋ 移動 100×20×2=4,000 ＋ 追加12.5km×20=250 ＋ 手当2,000 = 316,050 − 控除37,000 = 279,050
  T('差引支給が手計算と合う（279,050・190,000・7,200）', JSON.stringify(mine.net) === JSON.stringify([190000, 7200, 279050]), JSON.stringify(mine.net));
  T('月の合計が合う（支給523,250・控除47,000・差引476,250）', /3名\s+¥523,250\s+¥47,000\s+¥476,250/.test(await text(p, '#sum')), await text(p, '#sum'));

  // 3. 期間・賞与・CSV
  await p.selectOption('#from', '2025-12'); await p.waitForTimeout(300);
  T('期間にすると2か月と合計・賞与の人数が出る', /1名＋賞与1/.test(await text(p, '#sum')) && /合計/.test(await text(p, '#sumFoot')), await text(p, '#sum'));
  T('明細書5枚（賞与明細書も）', (await (await frame(p)).$$('.slip')).length === 5 && /賞与明細書/.test(await (await frame(p)).evaluate(() => document.body.innerText)));
  let [dl] = await Promise.all([p.waitForEvent('download'), p.click('#dlCsv')]); let f = path.join(os.tmpdir(), 'acct.csv'); await dl.saveAs(f);
  const csv = fs.readFileSync(f, 'utf8'), rows = csv.replace(/^\ufeff/, '').trim().split('\r\n');
  const head = rows[0].split(','), H = rows.find(r => r.startsWith('2026-11,給与,架空花子')).split(','), col = n => H[head.indexOf(n)];
  T('CSV: 文字化けしない印・見出し＋5行・ファイル名に期間', csv.charCodeAt(0) === 0xfeff && rows.length === 6 && dl.suggestedFilename() === '給与一覧_2025-12〜2026-11.csv', dl.suggestedFilename());
  T('CSV: 内訳を足すと支給合計・控除合計・差引に合う', +col('基本給') + +col('止めさし搬入手当') + +col('その他手当') + +col('通勤費') === +col('支給合計') && ['健康保険', '介護保険', '厚生年金', '雇用保険', '所得税', '住民税', 'その他控除'].reduce((a, k) => a + +col(k), 0) === +col('控除合計') && +col('差引支給') === 279050, H.join(','));
  T('CSV: 式に見える名前は文字にする・カンマは囲む', csv.includes(`"'=架空,太郎"`));
  await p.selectOption('#to', '2025-12'); await p.waitForTimeout(200); await p.selectOption('#from', '2026-11'); await p.waitForTimeout(300);
  T('はじめの月を後ろにすると、おわりの月もそろう', await p.$eval('#to', e => e.value) === '2026-11' && (await text(p, '#sum')).startsWith('2026年11月'));

  // 4. PDF
  if (!LIB) T('PDF（INV_PDF_LIBDIR に html2canvas・jspdf を入れた node_modules を指定してください）', false);
  else {
    [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#dlPdf')]); f = process.env.OUT_PDF || path.join(os.tmpdir(), 'acct.pdf'); await dl.saveAs(f);
    const b = fs.readFileSync(f).toString('latin1');
    T('PDF: 3枚・ファイル名に月', (b.match(/\/Type \/Page\b/g) || []).length === 3 && dl.suggestedFilename() === '給与明細_2026-11.pdf', dl.suggestedFilename() + ' ' + (b.match(/\/Type \/Page\b/g) || []).length);
    const cms = await p.evaluate(() => $('msg').innerText); T('PDF: 保存したと出て、ボタンが元に戻る', /3枚/.test(cms) && await text(p, '#dlPdf') === 'PDFをダウンロード' && await p.$eval('#dlPdf', e => !e.disabled), cms);
    T('PDF: 見えない枠を片付ける', (await p.$$('iframe')).length === 1);
    S.mode = 'nolib'; await p.reload(); await p.waitForSelector('#app:not([hidden])'); await p.click('#dlPdf'); await p.waitForTimeout(400);
    T('PDF の部品が読めないときは、印刷から保存できると伝える', /印刷する/.test(await text(p, '#msg')) && await p.$eval('#dlPdf', e => !e.disabled), await text(p, '#msg')); S.mode = 'ok';
  }

  // 5. 2回目・失敗
  await p.goto(LINK); await p.waitForSelector('#app:not([hidden])'); T('次からは # なしのブックマークでも開ける', S.calls[S.calls.length - 1].p_token === TOK);
  S.mode = 'down'; await p.selectOption('#from', '2025-12'); await p.waitForTimeout(300);
  T('途中で通信が切れたら、前の期間のままだと伝える', /通信できません.*前に選んだ期間のまま/.test(await text(p, '#msg')) && (await text(p, '#sum')).startsWith('2026年11月') && await p.$eval('#from', e => e.value) === '2026-11', await text(p, '#msg'));
  await p.reload(); await p.waitForSelector('#err:not([hidden])'); T('開くときに通信できない → 理由とやり直しボタン', /通信できません/.test(await text(p, '#err')) && await p.isVisible('#retry'));
  S.mode = 'ok'; await p.click('#retry'); await p.waitForSelector('#app:not([hidden])'); T('やり直すと開く', true);
  S.mode = 'revoked'; await p.reload(); await p.waitForSelector('#err:not([hidden])'); T('止められたリンクは理由を出し、端末の記憶も消す', /無効/.test(await text(p, '#err')) && await p.evaluate(() => localStorage.getItem('tg_accountant_payslips')) === null);
  S.mode = 'ok'; await p.goto('about:blank'); await p.goto(LINK + '#t=' + TOK); await p.waitForSelector('#app:not([hidden])'); await p.click('#forget');
  T('端末の記憶を消せる', /消しました/.test(await text(p, '#err')) && await p.evaluate(() => localStorage.getItem('tg_accountant_payslips')) === null && !(await p.isVisible('#app')));
  await p.goto('about:blank'); await p.goto(LINK); T('合言葉なしは何も読みに行かず案内を出す', /リンクが正しくありません/.test(await text(p, '#err')));
  T('画面のエラーなし', !S.err.length, S.err.join('|'));

  // 6. スマホ幅
  const m = await mk({ vp: { width: 375, height: 760 } }); await m.p.goto(LINK + '#t=' + TOK); await m.p.waitForSelector('#app:not([hidden])');
  T('スマホ幅で横にはみ出さない・ボタン44px以上', await m.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#app button,#app select')].every(b => b.getBoundingClientRect().height >= 44)));
  if (process.env.SHOT) { await m.p.screenshot({ path: process.env.SHOT + '-sp.png' }); await m.p.setViewportSize({ width: 1200, height: 900 }); await m.p.waitForTimeout(200); await m.p.screenshot({ path: process.env.SHOT + '-pc.png' }); await q.screenshot({ path: process.env.SHOT + '-payroll.png' }); }

  // 7. 給与計算からのリンク発行
  T('給与計算: まだ無いと分かる', /まだありません/.test(await text(q, '#acctMsg')) && !(await q.isVisible('#acctStop')));
  await q.click('text=ダウンロード用リンクを作る'); await q.waitForSelector('#plModal', { state: 'visible' });
  const link = await q.$eval('#plLink', e => e.value), body = await q.$eval('#plMsg', e => e.value);
  T('リンクは # の後ろに合言葉（サーバーの記録に残らない）', link === 'https://tateyama-gibier.vercel.app/payslips.html#t=' + TOK, link);
  T('送る文面にリンク・使い方・取り扱いが入る・本人用の文言が混ざらない', body.includes(link) && /PDF/.test(body) && /事務所の中だけ/.test(body) && !/ご自身/.test(body) && /税理士さん/.test(await text(q, '#plHint')) && !/ご本人とのLINE/.test(await text(q, '#plHint')));
  if (process.env.SHOT) await q.screenshot({ path: process.env.SHOT + '-modal.png' });
  T('最初の発行では確認を出さない', dialogs.length === 0);
  await q.evaluate(() => payslipLinkClose()); accept = false; await q.click('text=ダウンロード用リンクを作る'); await q.waitForTimeout(200);
  T('2回目は前のリンクが使えなくなると聞き、やめれば作らない', /前にお送りしたリンクは使えなくなります/.test(dialogs[0] || '') && st.issue === 1, dialogs[0]);
  await q.evaluate(() => payslipLinkShow('架空花子', 'https://example.invalid/x')); T('本人用のモーダルは元の文言に戻る', /ご本人とのLINE/.test(await text(q, '#plHint')) && /架空花子さん/.test(await q.$eval('#plMsg', e => e.value))); await q.evaluate(() => payslipLinkClose());
  accept = true; await q.click('#acctStop'); await q.waitForTimeout(200); T('止められる', !st.active && /まだありません/.test(await text(q, '#acctMsg')));
  st.fail = true; await q.click('text=ダウンロード用リンクを作る'); await q.waitForTimeout(200); T('作れなかったら理由を出す', /作れませんでした.*つながりません/.test(dialogs[dialogs.length - 1]), dialogs[dialogs.length - 1]);

  await br.close();
  let ng = 0; for (const [n, ok, g] of res) { if (!ok) ng++; console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok || !g ? '' : '  → ' + g)); }
  console.log(`${res.length - ng}/${res.length} passed`); process.exit(ng ? 1 : 0);
})().catch(e => { console.error(e); for (const [n, ok] of res) if (!ok) console.log('FAIL', n); process.exit(1); });
