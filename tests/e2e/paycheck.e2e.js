// 入金チェック（paycheck.html）: 候補の分け方・まとめて確定・二重の振込・紙の通帳・確認待ち・取消・失敗の表示（架空データ。DB側は tests/db/paycheck.test.sql）
const { chromium } = require('/opt/node22/lib/node_modules/playwright'); const path = require('path');
const doc = (id, name, remain, issue, o = {}) => Object.assign({ src: 'doc', id, number: 'INV-T-' + id, customer_id: 'c-' + name, name, kana: null, extra: null, issue_date: issue, due_date: null, subject: null, remain }, o);
const mis = (id, name, remain, issue, o = {}) => Object.assign(doc(id, name, remain, issue), { src: 'misoca', number: '2026-' + id + '（A→B様）', paid_flag: false, billed: true, memo: null, state: null, note: null, by: null }, o);
const tx = (id, date, name, amount, o = {}) => Object.assign({ id, date, name, amount, account: 'テスト口座', memo: null, by: null }, o);
const seed = () => ({ bank_from: '2026-07-01', bank_to: '2026-12-21',
  docs: [doc('d1', '架空食堂', 12000, '2026-11-04'), doc('d2', '架空食堂', 8000, '2026-10-06'), doc('d3', '一度きり', 5555, '2026-11-04'), doc('d4', '同額A', 7000, '2026-11-04'), doc('d5', '同額B', 7000, '2026-11-05'),
    doc('d6', '合算屋', 3000, '2026-11-04'), doc('d7', '合算屋', 4100, '2026-11-20'), doc('d8', '手数料店', 9000, '2026-11-04'), doc('d9', '二重商店', 6100, '2026-11-01'), doc('d10', '別の店', 4444, '2026-11-04'), doc('d11', '古い店', 2222, '2026-02-01')],
  misoca: [mis('m1', '昔の客', 20000, '2026-03-01', { memo: 'めも' }), mis('m2', '昔の客', 21000, '2026-04-01', { paid_flag: true }), mis('m3', '夏の客', 3300, '2026-08-01')],
  aliases: [{ customer_id: 'c-手数料店', name: 'テスウ タロウ' }, { customer_id: 'c-二重商店', name: 'ニジュウ' }, { customer_id: 'c-架空食堂', name: 'カクウ ハナコ' }],
  txns: [tx('t1', '2026-11-30', 'タナカ タロウ', 12000), tx('t2', '2026-10-31', 'タナカ タロウ１０ガツ', 8000), tx('t3', '2026-11-30', 'ハジメテ', 5555), tx('t4', '2026-11-30', 'ドチラカ', 7000), tx('t5', '2026-11-30', 'ガッサン', 7100),
    tx('t6', '2026-11-30', 'テスウ タロウ', 8780), tx('t7', '2026-11-02', 'ニジュウ', 6100), tx('t8', '2026-11-30', 'ニジュウ', 6100), tx('t9', '2026-11-30', 'カクウ ハナコ', 4444), tx('t10', '2026-12-01', 'リソク', 10), tx('t11', '2026-12-02', 'フルイ', 2222), tx('t12', '2026-12-03', 'ナゾ', 1, { memo: '確認待ち: 不明', by: '花子' })],
  done: [] });
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const R = []; const ok = (n, c, x) => { R.push(!!c); console.log((c ? 'PASS' : 'FAIL') + ' : ' + n + (c || x === undefined ? '' : '  → ' + JSON.stringify(x))); };
  async function open(o = {}) {
    const S = seed(), calls = [], st = { fail: null }, p = await (await b.newContext({ viewport: o.vp || { width: 1100, height: 900 } })).newPage();
    p.setDefaultTimeout(4000); const errs = [], dlg = []; p.on('pageerror', e => errs.push(e.message)); st.answer = true; p.on('dialog', d => { dlg.push(d.message()); st.answer ? d.accept() : d.dismiss(); });
    const rpc = { staff_key_ok: a => a.p_staff_key === 'GOOD', staff_paycheck_snapshot: a => { if (a.p_staff_key !== 'GOOD') throw new Error('スタッフキーが違います'); return S; },
      staff_paycheck_confirm: a => { const t = S.txns.find(x => x.id === a.p_txn); S.txns = S.txns.filter(x => x !== t); const v = S.docs.concat(S.misoca).filter(d => a.p_items.some(i => i.id === d.id)); S.docs = S.docs.filter(d => !v.includes(d)); S.misoca = S.misoca.filter(d => !v.includes(d)); S.done.unshift({ kind: 'bank', txn: t.id, date: t.date, name: t.name, amount: t.amount, by: a.p_by, numbers: v.map(d => d.number), to: v[0].name, _t: t, _v: v }); return { ok: true }; },
      staff_paycheck_mark: a => { if (a.p_src === 'txn') { const t = S.txns.find(x => x.id === a.p_id); if (a.p_what === 'other') { S.txns = S.txns.filter(x => x !== t); S.done.unshift({ kind: 'other', txn: t.id, date: t.date, name: t.name, amount: t.amount, by: a.p_by, numbers: [], to: a.p_note }); } else { t.memo = a.p_what === 'ask' ? '確認待ち: ' + a.p_note : null; t.by = a.p_by; } } else { const m = S.misoca.find(x => x.id === a.p_id); m.state = a.p_what === 'clear' ? null : a.p_what; m.note = a.p_note; } return { ok: true }; },
      staff_paycheck_passbook: a => { S.misoca = S.misoca.filter(m => m.id !== a.p_id); return { ok: true }; },
      staff_paycheck_undo: a => { const d = S.done.find(x => x.txn === a.p_id); S.done = S.done.filter(x => x !== d); if (d._t) { S.txns.push(d._t); d._v.forEach(v => (v.src === 'doc' ? S.docs : S.misoca).push(v)); } return { ok: true }; } };
    await p.route('**/rest/v1/**', r => { const u = r.request().url(), J = (x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(x) });
      if (/\/staff\?/.test(u)) return J([{ name: '架空 花子' }, { name: '架空 次郎' }]);
      const fn = (u.match(/rpc\/(\w+)/) || [])[1], a = JSON.parse(r.request().postData() || '{}'); calls.push({ fn, a });
      if (st.fail && st.fail(fn, a)) return J({ message: 'テスト用の失敗' }, 500);
      try { return J(rpc[fn](a)); } catch (e) { return J({ message: e.message }, 400); } });
    if (o.key !== null) await p.addInitScript(() => { if (!localStorage.getItem('tg_staff_key')) localStorage.setItem('tg_staff_key', 'GOOD'); });
    await p.goto('file://' + path.resolve(__dirname, '../../paycheck.html')); await p.waitForTimeout(200);
    return { p, S, calls, st, dlg, errs, row: id => p.locator(`.row[data-id="${id}"]`), txt: s => p.locator(s).innerText() };
  }
  // ── 1. 鍵 ──
  { const { p, txt } = await open({ key: null }); ok('キーが無い端末は、入れるところから始まる', /スタッフキー/.test(await txt('#main')) && await p.locator('.row').count() === 0);
    await p.fill('#keyIn', 'BAD'); await p.click('#main .btn.main'); await p.waitForTimeout(150); ok('違うキーは断る（保存しない）', /違います/.test(await txt('#main')) && !await p.evaluate(() => localStorage.getItem('tg_staff_key')));
    await p.fill('#keyIn', 'GOOD'); await p.click('#main .btn.main'); await p.waitForTimeout(200); ok('正しいキーで開く', await p.locator('.row').count() === 11, await p.locator('.row').count()); await p.context().close(); }
  // ── 2. 分け方 ──
  { const { p, S, calls, st, dlg, errs, row, txt } = await open(); const lv = () => p.evaluate(() => Object.fromEntries(A.map(x => [x.t.id, x.lv]))); const L = await lv();
    ok('ほかの月も同じ名義と取引先 → ◎（名義の後ろに月が付いていても）', L.t1 === 'a' && L.t2 === 'a' && /11月/.test(await row('t2').innerText()), L);
    ok('金額が同じ請求書が1枚だけ → ○', L.t3 === 'b'); ok('同じ金額が2枚 → △（選ぶまで✓できない）', L.t4 === 'c' && await row('t4').locator('.tick').isDisabled());
    ok('同じ取引先の2枚の合計 → 候補に出る', L.t5 === 'b' && /2枚の合計 7,100円/.test(await row('t5').innerText()));
    ok('手数料220円の差 → 前に同じ名義があれば出し、差を赤く出す', L.t6 === 'b' && /220円 少ない/.test(await row('t6').innerText()), await row('t6').innerText());
    ok('同じ請求書に2回の入金 → 2回目は「二重の振込かも」', L.t7 === 'a' && L.t8 === 'd' && /二重の振込/.test(await row('t8').innerText()) && /2026\/11\/2/.test(await row('t8').innerText()), await row('t8').innerText());
    ok('名義がほかの取引先のもの → △にして知らせる', L.t9 === 'c' && /架空食堂/.test(await row('t9').innerText()), await row('t9').innerText());
    ok('150日より前の請求書は候補にしない', L.t11 === 'd'); ok('確認待ちは①に出さず③に数える', await row('t12').count() === 0 && /③ 責任者の確認待ち 1/.test(await txt('#tabs')));
    // ── 3. 確定 ──
    await row('t1').locator('.tick').check(); await row('t6').locator('.tick').check(); ok('下に件数と合計', /2件・20,780円/.test(await txt('#bar')), await txt('#bar'));
    await p.click('#barBtn'); ok('名前を選ばないと確定しない', !calls.some(c => c.fn === 'staff_paycheck_confirm') && /自分の名前/.test(await txt('#toast')));
    await p.selectOption('#who', '架空 花子'); st.answer = false; await p.click('#barBtn'); ok('確認の画面で「いいえ」なら何もしない', !calls.some(c => c.fn === 'staff_paycheck_confirm') && /手数料の分だけ少ない/.test(dlg[0]), dlg);
    st.answer = true; await p.click('#barBtn'); await p.waitForTimeout(300); const cf = calls.filter(c => c.fn === 'staff_paycheck_confirm');
    ok('請求書・金額・手数料・確認者を送る', cf.length === 2 && cf[1].a.p_items[0].amount === 8780 && cf[1].a.p_items[0].fee === 220 && cf[0].a.p_by === '架空 花子' && cf[0].a.p_items[0].id === 'd1', cf);
    ok('終わったら一覧から消える', await row('t1').count() === 0 && /2件を入金済/.test(await txt('#toast')));
    await row('t4').locator('input[type=radio]').nth(1).click(); ok('△を選ぶと✓が付く', await row('t4').locator('.tick').isChecked() && /同額B/.test(await row('t4').innerText()));
    st.fail = fn => fn === 'staff_paycheck_confirm'; await p.click('#barBtn'); await p.waitForTimeout(300); ok('失敗は赤く残し、一覧からも消えない', /できませんでした.*ドチラカ/.test(await txt('#toast')) && await row('t4').count() === 1, await txt('#toast')); st.fail = null;
    // 手で選ぶ
    await row('t3').getByText('違う・分からない').click(); await p.getByText('ほかの請求書を選ぶ').last().click(); await p.fill('#chQ', '合算'); await p.locator('#chL input').first().check();
    ok('合わない金額では決められない', await p.locator('#chS .btn.main').isDisabled() && /差/.test(await txt('#chS'))); await p.getByText('やめる').last().click();
    // 同じ請求書を2件に当てる
    await p.evaluate(() => { const v = S.docs.find(d => d.id === 'd3'); picks.t3 = { list: [v], fee: 0 }; picks.t11 = { list: [v], fee: 0 }; ticks = new Set(['t3', 't11']); render(); }); const n0 = calls.length; await p.click('#barBtn'); await p.waitForTimeout(100);
    ok('同じ請求書を2つの入金に当てたら止める', calls.length === n0 && /同じ請求書/.test(await txt('#toast')));
    // ── 4. 請求書ではない入金・分からない ──
    await p.evaluate(() => { picks = {}; ticks.clear(); render(); }); await row('t10').getByText('請求書ではない入金').click(); ok('利息は種類が選ばれている', await p.locator('input[name=kd]').nth(2).isChecked()); await p.getByText('決める', { exact: true }).click(); await p.waitForTimeout(200);
    const mk = calls.filter(c => c.fn === 'staff_paycheck_mark').pop(); ok('利息として保存', mk.a.p_what === 'other' && mk.a.p_category === 'income.interest' && await row('t10').count() === 0, mk);
    await row('t8').getByText('分からない').click(); await p.fill('#askN', '2回振り込まれている'); await p.getByText('確認待ちにする').click(); await p.waitForTimeout(200); await p.getByText('③ 責任者の確認待ち 2').click();
    ok('分からない → 責任者の確認待ちに理由つきで出る', /2回振り込まれている（架空 花子）/.test(await row('t8').innerText()), await row('t8').innerText());
    ok('銀行データの期間の Misoca で入金が無いものを責任者に出す', /1枚・3,300円/.test(await txt('#main')));
    // ── 5. 紙の通帳 ──
    await p.getByText('② 紙の通帳で確認').click(); const m1 = p.locator('tr[data-id=m1]'); ok('銀行データより前の未入金だけ', await p.locator('tbody tr').count() === 1 && await m1.count() === 1);
    await m1.getByText('通帳にあった').click(); ok('日付が無いと保存しない', /通帳の日付/.test(await txt('#toast')) && !calls.some(c => c.fn === 'staff_paycheck_passbook'));
    await m1.locator('.pd').fill('2026-03-31'); await m1.getByText('通帳にあった').click(); await p.waitForTimeout(200); const pb = calls.find(c => c.fn === 'staff_paycheck_passbook'); ok('日付と金額を送る', pb.a.p_date === '2026-03-31' && pb.a.p_amount === 20000 && await m1.count() === 0, pb);
    await p.getByText('Misocaで入金済').click(); ok('Misocaで入金済のものも見られる', await p.locator('tr[data-id=m2]').count() === 1);
    // ── 6. 取消 ──
    await p.getByText('④ 終わったもの').click(); await p.locator('tr', { hasText: '架空食堂' }).getByText('取り消す').click(); await p.waitForTimeout(200); await p.getByText('① 銀行の入金').click();
    ok('取り消すと①に戻る', await row('t1').count() === 1); ok('エラーなし', !errs.length, errs);
    st.fail = fn => fn === 'staff_paycheck_snapshot'; await p.getByText('読み直す').click(); await p.waitForTimeout(200); ok('読み込みの失敗を「0件」に見せない', /読み込めませんでした（件数は0件ではありません）/.test(await txt('#main'))); await p.context().close(); }
  // ── 7. スマホ幅・宛名のHTML ──
  { const { p } = await open({ vp: { width: 375, height: 760 } }); const over = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth); const a = await over(); await p.evaluate(() => { tab = 'pb'; render(); }); ok('スマホで画面が横に動かない', a && await over());
    await p.evaluate(() => { S.txns[0].name = '<img src=x onerror=window.__x=1>'; build(); tab = 'bank'; render(); }); await p.waitForTimeout(100); ok('名義の文字をHTMLとして動かさない', !await p.evaluate(() => window.__x)); await p.context().close(); }
  await b.close(); const g = R.filter(Boolean).length; console.log(`\n${g}/${R.length} passed`); process.exit(g === R.length ? 0 : 1);
})();
