// スタッフ台帳の賃金・電話・入社日などをブラウザ用の鍵で読まない／公開前の感想はスタッフキーの端末だけ（2026-12-25・#393）
//
//   きっかけ
//     staff は RLS が using(true) で、公開サイトに埋め込まれた鍵だけで全員の時給・月給・電話を読め、書き換えもできた。
//     捕獲者台帳（hunters-private-columns）と同じく、個人情報はスタッフキーの端末だけ関数で読み書きする。
//     DBの権限を外した後も画面が動くこと（列を明示して読む・書き込みは select= で返す列を絞る）が前提。
//
//   ここで測ること（人物はすべて架空）
//     0. 全画面のソース: staff を ?select=* や個人情報の列で読まない・書き込みは select= で返す列を絞る
//     1. スタッフ管理: 表の読み出しに個人情報の列が無い。キーありなら関数で読んで表示する
//     2. キーなし: 「（非表示）」と理由・入力ボタンを出す。編集・新規登録は開かない（空欄のまま保存して賃金を消さない）
//     3. 保存は staff_member_save だけ（表へは書かない）。失敗したら知らせて閉じない
//     4. 賃金台帳・労働者名簿・有給・保険の書類: キーがあれば値が入り、無ければ空欄で作らずエラー
//     5. 一括保存・CSV: 賃金・電話を入れない（CSVはキーがあれば足す）。件数の照合は id だけで数える
//     6. 公開前の感想: キーなしではDBを呼ばず案内を出す。公開済みはキーなしでも見られる。起動時にキーを聞かない
//     7. 打刻: 休憩の初期値の保存は返す列を id に絞る
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs'); const path = require('path');
const root = path.resolve(__dirname, '../..');
const SENSITIVE = ['phone', 'hire_date', 'employment_type', 'hourly_wage', 'monthly_salary', 'social_insurance', 'employment_insurance', 'memo', 'commute_round_km', 'commute_yen_per_km', 'std_monthly_remuneration', 'care_insurance', 'pension_insurance'];

(async () => {
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  // ── 0 ──
  const bad = []; let hits = 0;
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.html'))) {
    fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((l, i) => {
      if (!/sb\(\s*(['"](GET|POST|PATCH|DELETE)['"]\s*,\s*)?['"]staff['"]/.test(l) && !/rest\/v1\/staff\?/.test(l)) return;
      hits++;
      const sel = (l.match(/select=([^&'"`]*)/) || [])[1];
      if (!sel) bad.push(`${f}:${i + 1} select= なし`);
      else if (sel === '*' || SENSITIVE.some(c => sel.split(',').includes(c))) bad.push(`${f}:${i + 1} ${sel}`);
    });
  }
  T(`0. どの画面も staff（${hits}か所）を ?select=* や個人情報の列で読まない・書き込みは返す列を絞る`, hits >= 8 && bad.length === 0, bad.join(' / '));

  const PUB = [{ id: 's1', name: '架空 花子', role: '解体', is_active: true }, { id: 's2', name: '架空 次郎', role: '加工', is_active: true }];
  const PRIV = [{ id: 's1', phone: '000-0000-0001', hire_date: '2025-04-01', employment_type: '時給', hourly_wage: 1234, monthly_salary: null, social_insurance: '加入', employment_insurance: '加入', memo: 'メモ' },
                { id: 's2', phone: '000-0000-0002', hire_date: '2024-04-01', employment_type: '月給', hourly_wage: null, monthly_salary: 234567, social_insurance: '未加入', employment_insurance: '加入', memo: null }];
  const net = { gets: [], tableWrites: [], privReads: 0, saves: [], saveFail: false, voices: [], moderate: 0, counts: [] };
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const open = async (key, file) => {
    const ctx = await browser.newContext({ acceptDownloads: true });
    await ctx.addInitScript(key => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); if (key) localStorage.setItem('tg_staff_key', key); } catch (e) {}
      window.__prompts = 0; window.prompt = () => { window.__prompts++; return null; }; window.confirm = () => true; window.alert = () => {}; }, key);
    const page = await ctx.newPage(); page.errs = []; page.on('pageerror', e => page.errs.push(e.message));
    await page.route('**/*', rt => {
      const q = rt.request(), u = decodeURIComponent(q.url()), m = q.method();
      if (u.startsWith('file:')) return rt.continue();
      const J = (x, s, h) => rt.fulfill({ status: s || 200, contentType: 'application/json', headers: h || {}, body: JSON.stringify(x) });
      if (!/\/rest\/v1\//.test(u)) return rt.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      const hasKey = !!q.headers()['x-staff-key'];
      if (/rpc\/staff_members_private/.test(u)) { net.privReads++; return hasKey ? J(PRIV) : J({ code: '42501', message: 'STAFF_KEY_REQUIRED' }, 401); }
      if (/rpc\/staff_member_save/.test(u)) { net.saves.push({ hasKey, b: q.postDataJSON() }); return net.saveFail ? J({ message: 'boom' }, 500) : J('s1'); }
      if (/rpc\/staff_voices_list/.test(u)) { const b = q.postDataJSON(); net.voices.push([b.p_status, hasKey]); return b.p_status === 'published' || hasKey ? J([{ id: 'v1', comment: '架空の感想', status: b.p_status, at: '2026/12/01 10:00' }]) : J({ code: '42501', message: 'STAFF_KEY_REQUIRED' }, 401); }
      if (/rpc\/staff_voice_moderate/.test(u)) { net.moderate++; return J({ ok: true }); }
      if (/rpc\//.test(u)) return J([]);
      if (/\/rest\/v1\/staff\?/.test(u)) {
        if (m !== 'GET') { net.tableWrites.push(m + ' ' + u.split('/rest/v1/')[1]); return J([{ id: 's1' }]); }
        const sel = (u.match(/select=([^&]*)/) || [])[1] || '*';
        if ((q.headers()['prefer'] || '').includes('count=exact')) { net.counts.push(sel); return J([{ id: 's1' }], 206, { 'content-range': '0-0/2', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Content-Range' }); }
        net.gets.push(sel);
        if (sel === '*' || SENSITIVE.some(c => sel.split(',').includes(c))) return J({ code: '42501', message: 'permission denied for table staff' }, 401);   // 権限を外した後の本番と同じ
        return J(PUB.map(x => Object.assign({}, x)));
      }
      if (/\/attendance\?/.test(u)) return J([{ staff_id: 's1', staff_name: '架空 花子', work_date: '2026-12-01', clock_in: '08:00', clock_out: '17:00', break_minutes: 60 }]);
      return J([]);
    });
    await page.goto('file://' + path.join(root, file || 'index.html')); await page.waitForTimeout(700);
    return page;
  };

  // ── キーあり ──
  let p = await open('TESTKEY');
  const wk = await p.evaluate(async () => { await loadStaffPanel(); return { t: document.getElementById('staff-body').innerText, lock: document.getElementById('staff-lock').innerText }; });
  T('1. キーあり: 時給・月給・電話を出す（関数で読む）', /1,234\/時/.test(wk.t) && /234,567\/月/.test(wk.t) && /000-0000-0001/.test(wk.t) && !/非表示/.test(wk.t) && wk.lock === '', wk.t.replace(/\s+/g, ' ') + wk.lock);
  T('1. 表の読み出しに個人情報の列・select=* が無い', net.gets.length > 0 && !net.gets.some(s => s === '*' || SENSITIVE.some(c => s.split(',').includes(c))), [...new Set(net.gets)].join(' | '));
  const ed = await p.evaluate(async () => { await staffEdit('s1'); const v = document.getElementById('stf-f-hourly_wage').value; document.getElementById('stf-f-hourly_wage').value = '1300'; await staffSave(); return { v, open: document.getElementById('staffModal').style.display }; });
  T('3. 編集: 今の値が入り、保存は関数へ（キー付き・表へは書かない）', ed.v === '1234' && ed.open === 'none' && net.saves.length === 1 && net.saves[0].hasKey && net.saves[0].b.p_id === 's1' && net.saves[0].b.p.hourly_wage === 1300 && net.saves[0].b.p.phone === '000-0000-0001' && net.tableWrites.length === 0, JSON.stringify([ed, net.saves, net.tableWrites]));
  net.saves = []; await p.evaluate(async () => { await staffOpenNew(); document.getElementById('stf-f-name').value = '架空 三郎'; await staffSave(); });
  T('3. 新規登録も関数へ（p_id は null）', net.saves.length === 1 && net.saves[0].b.p_id === null && net.saves[0].b.p.name === '架空 三郎', JSON.stringify(net.saves));
  net.saveFail = true;
  const ng = await p.evaluate(async () => { await staffEdit('s1'); await staffSave(); return { open: document.getElementById('staffModal').style.display, body: document.body.innerText.includes('保存に失敗しました') }; });
  net.saveFail = false;
  T('3. 保存に失敗したら知らせて、画面を閉じない', ng.open === 'block' && ng.body, JSON.stringify(ng));
  const docs = await p.evaluate(async () => { const o = {}; for (const k of ['wage_ledger', 'worker_roster', 'paid_leave', 'insurance_status']) o[k] = (await DOC_DEFS.find(d => d.key === k).gen('2026-12')).rows; return o; });
  T('4. キーあり: 賃金台帳は時給×時間、名簿・有給・保険に入社日などが入る', docs.wage_ledger[0].includes('¥9,872') && docs.worker_roster[0].includes('2025-04-01') && docs.worker_roster[0].includes('000-0000-0001') && docs.paid_leave[0].includes('2025-04-01') && docs.insurance_status[1].includes('未加入'), JSON.stringify(docs));
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.evaluate(() => { backupAll(); })]);
  const json = fs.readFileSync(await dl.path(), 'utf8'); await p.waitForTimeout(300); const sum = JSON.parse(json).summary.find(x => x.table === 'staff');
  T('5. 一括保存: 賃金・電話を入れない／件数は id で数えて一致', !/1234|234567|000-0000-000/.test(json) && sum.rows === 2 && sum.status === 'ok' && net.counts.every(c => c === 'id'), JSON.stringify([sum, net.counts]));
  const [csvDl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.evaluate(() => { exportCSV('staff', 'スタッフ'); })]);
  T('5. CSV: キーがあれば賃金も出る', /hourly_wage/.test(fs.readFileSync(await csvDl.path(), 'utf8')) && /1234/.test(fs.readFileSync(await csvDl.path(), 'utf8')));
  net.voices = []; await p.evaluate(async () => { vcStatus = 'pending'; await loadVoices(); await vcModerate('v1', 'publish'); });
  T('6. キーあり: 承認待ちを読んで公開できる', net.voices.some(v => v[0] === 'pending' && v[1]) && net.moderate === 1, JSON.stringify([net.voices, net.moderate]));
  T('ページエラーなし（キーあり）', p.errs.length === 0, p.errs.join(' / ')); await p.context().close();

  // ── キーなし ──
  Object.assign(net, { gets: [], tableWrites: [], privReads: 0, saves: [], voices: [], moderate: 0 });
  p = await open('');
  T('6. キーなし: 起動時に承認待ちの件数を読みに行かず、キーも聞かない', net.voices.length === 0 && await p.evaluate(() => window.__prompts) === 0, JSON.stringify(net.voices));
  const nk = await p.evaluate(async () => { await loadStaffPanel(); return { t: document.getElementById('staff-body').innerText, lock: document.getElementById('staff-lock').innerText, att: document.getElementById('att-body').innerText }; });
  T('2. キーなし: 氏名は出て、賃金・電話は「（非表示）」と理由・入力ボタン', /架空 花子/.test(nk.t) && /非表示/.test(nk.t) && !/¥|✅/.test(nk.t) && /スタッフキー/.test(nk.lock) && net.privReads === 0, JSON.stringify(nk).slice(0, 300));
  const ne = await p.evaluate(async () => { await staffEdit('s1'); const a = document.getElementById('staffModal').style.display; await staffOpenNew(); return [a, document.getElementById('staffModal').style.display, window.__prompts]; });
  T('2. キーなし: 編集・新規登録はキーを聞き、入れなければ開かない', ne[0] === 'none' && ne[1] === 'none' && ne[2] === 2 && net.saves.length === 0, JSON.stringify(ne));
  const nd = await p.evaluate(async () => { const o = []; for (const k of ['wage_ledger', 'worker_roster', 'paid_leave', 'insurance_status']) { try { await DOC_DEFS.find(d => d.key === k).gen('2026-12'); o.push('作れた'); } catch (e) { o.push(e.message); } } return o; });
  T('4. キーなし: 書類は空欄で作らず理由を出す', nd.every(x => /スタッフキーのある端末で作成/.test(x)), nd.join(' / '));
  const v1 = await p.evaluate(async () => { vcStatus = 'pending'; await loadVoices(); const a = document.getElementById('vc-list').innerText; vcStatus = 'published'; await loadVoices(); return [a, document.getElementById('vc-list').innerText]; });
  T('6. キーなし: 公開前は案内だけ・公開済みは見られる', /スタッフキーが必要/.test(v1[0]) && /架空の感想/.test(v1[1]) && net.voices.every(v => v[0] === 'published'), JSON.stringify([v1, net.voices]).slice(0, 300));
  T('ページエラーなし（キーなし）', p.errs.length === 0, p.errs.join(' / ')); await p.context().close();

  // ── 打刻 ──
  net.tableWrites = []; p = await open('', 'punch.html');
  await p.evaluate(async () => { selected = { id: 's1', name: '架空 花子' }; let el = document.getElementById('brk-default'); el.value = '45'; await saveDefaultBreak(); });
  T('7. 打刻: 休憩の初期値の保存は select=id で返す列を絞る', net.tableWrites.length === 1 && /select=id/.test(net.tableWrites[0]), net.tableWrites.join(' '));
  await browser.close();
  let pass = 0; for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (!ok && got ? '  [' + got.slice(0, 600) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
