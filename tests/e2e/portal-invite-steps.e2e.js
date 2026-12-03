// 顧客管理: お客さんへの案内を3つの手順に（2026-12-03 沖「リンクとパスワード、注文の仕方がわかりづらい。
//   どうやってお客さんへメッセージを送るのかもまだわからない」）
//
//   ここで測ること（データはすべて架空）
//     1. 顧客の編集画面に ①案内文を作る ②送ったら押す ③ログインしたか の3段が出る
//     2. ①LINE用にコピー → 仮パスワードを発行し、文面に 注文ページ・ID・仮パスワード・「注文のしかた」URL が入る
//        コピー後はメモリに平文を残さない
//     3. ②「LINEで送った」→ app_settings の portal_invites にその顧客の送付日時・手段を保存し、②に✓
//     4. 送った記録より後にパスワードを発行し直したら、②は「送り直し」に戻る
//     5. 送った記録の保存に失敗したら、画面に出す（黙って✓にしない）
//     6. ③ 最終ログインがあれば✓
//     7. お客様向け order-guide.html: 5つの手順・注文ページのQR・電話番号。A4 1枚に収まり、スマホ幅で横にはみ出さない
//        手順のボタン名が order.html の実際のボタン名と一致する
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '../..');

(async () => {
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
    r.setHeader('content-type', 'text/html; charset=utf-8');
    try { r.end(fs.readFileSync(path.join(ROOT, p))); } catch (e) { r.statusCode = 404; r.end('nf'); }
  }).listen(9131);
  const BASE = 'http://localhost:9131';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const out = []; const ck = (n, c, e) => out.push((c ? 'PASS ' : 'FAIL ') + n + (e ? ' — ' + e : ''));
  const J = (route, body, st) => route.fulfill({ status: st || 200, contentType: 'application/json', body: JSON.stringify(body) });

  const CUST = { id: 'cust-1', code: 'C0001', name: '架空商店', honorific: '様', portal_login_id: 'c0001', portal_enabled: true, is_active: true, price_rank: 'standard' };
  const PW = '135790';
  let status = { customer_id: 'cust-1', pw_state: 'none', temp_issued_at: null, last_login_at: null, locked: false };
  let invites = null;            // app_settings portal_invites の中身
  let failSave = false;
  const writes = [];

  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  const dialogs = []; page.on('dialog', d => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  await page.addInitScript(() => { try { localStorage.setItem('tg_staff_key', 'MOCK_STAFF_KEY'); } catch (e) {} });
  await page.route('**/rest/v1/**', route => {
    const req = route.request(); const u = decodeURIComponent(req.url()); const m = req.method();
    if (/\/rpc\//.test(u)) {
      const fn = u.split('/rpc/')[1].split('?')[0];
      if (fn === 'staff_key_ok') return J(route, true);
      if (fn === 'staff_issue_portal_passwords') { status = { ...status, pw_state: 'temp_issued', temp_issued_at: new Date().toISOString() }; return J(route, [{ customer_id: 'cust-1', password: PW }]); }
      if (fn === 'admin_portal_credential_status') return J(route, [status]);
      return J(route, []);
    }
    if (/\/customers/.test(u) && m === 'GET') return J(route, [CUST]);
    const body = m === 'GET' ? null : req.postDataJSON();
    if (/\/app_settings/.test(u) && (/portal_invites/.test(u) || (body && body.key === 'portal_invites'))) {
      if (m === 'GET') return J(route, invites ? [{ value: invites }] : []);
      writes.push({ m, b: req.postDataJSON() });
      if (failSave) return J(route, { message: 'テスト用の失敗' }, 500);
      invites = (req.postDataJSON() || {}).value;
      return J(route, [{ key: 'portal_invites', value: invites }], m === 'POST' ? 201 : 200);
    }
    return J(route, []);
  });
  await page.goto(BASE + '/order-admin.html'); await page.waitForTimeout(500);
  await page.evaluate(async () => { await loadCustomers(); await refreshPortalStatuses(); openEditCustomer('cust-1'); });
  await page.waitForTimeout(300);

  const steps = () => page.evaluate(() => [...document.querySelectorAll('#cfSteps .pst-row')].map(r => ({ done: r.classList.contains('done'), t: r.querySelector('.pst-hd').textContent.replace(/\s+/g, ' ').trim() })));
  let s0 = await steps();
  ck('1. 3段（案内文を作る／送ったら押す／ログインしたか）が出る', s0.length === 3 && /案内文を作る/.test(s0[0].t) && /送ったら押す/.test(s0[1].t) && /ログインしたか/.test(s0[2].t), JSON.stringify(s0));
  ck('1. はじめは3つとも未完了', s0.every(x => !x.done), JSON.stringify(s0));

  // 2. LINE用にコピー
  await page.click('#cfSteps button:has-text("LINE用にコピー")');
  await page.waitForTimeout(400);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  ck('2. 文面に 注文ページ・ログインID・仮パスワード・注文のしかた が入る', clip.includes('order.html') && clip.includes('c0001') && clip.includes(PW) && clip.includes('order-guide.html'), clip.slice(0, 300));
  const leaked = await page.evaluate(() => (allCustomers || []).some(c => c.__issuedPw));
  ck('2. コピー後、メモリに平文の仮パスワードを残さない', !leaked);
  const s1 = await steps();
  ck('2. ①に✓（発行日時が出る）', s1[0].done && /発行/.test(s1[0].t), JSON.stringify(s1[0]));

  // 3. 送った
  await page.click('#cfSteps button:has-text("LINEで送った")');
  await page.waitForTimeout(300);
  const s2 = await steps();
  ck('3. portal_invites にこの顧客の送付日時・手段を保存', invites && invites.list && invites.list['cust-1'] && invites.list['cust-1'].via === 'line' && !!invites.list['cust-1'].sent_at, JSON.stringify(invites));
  ck('3. ②に✓（LINEで送付）', s2[1].done && /LINE/.test(s2[1].t), JSON.stringify(s2[1]));

  // 4. 発行し直すと送り直しに戻る
  await page.waitForTimeout(20);
  await page.click('#cfSteps button:has-text("メール用にコピー")');
  await page.waitForTimeout(400);
  const s3 = await steps();
  ck('4. 送った後にパスワードを発行し直すと②は「送り直し」', !s3[1].done && /送り直し/.test(s3[1].t), JSON.stringify(s3[1]));

  // 5. 保存失敗
  failSave = true; dialogs.length = 0;
  await page.click('#cfSteps button:has-text("メールで送った")');
  await page.waitForTimeout(300);
  const s4 = await steps();
  const errShown = await page.evaluate(() => document.getElementById('cfSteps').textContent.includes('保存できませんでした'));
  ck('5. 保存に失敗したら②は✓にならず、画面とダイアログで知らせる', !s4[1].done && errShown && dialogs.some(d => /保存できませんでした/.test(d)), JSON.stringify({ s: s4[1], dialogs }));
  failSave = false;

  // 6. ログイン済み
  status = { ...status, last_login_at: new Date().toISOString() };
  await page.evaluate(async () => { await refreshPortalStatuses(); renderPortalCard(allCustomers[0]); });
  const s5 = await steps();
  ck('6. 最終ログインがあれば③に✓', s5[2].done, JSON.stringify(s5[2]));
  ck('JSエラーなし（order-admin）', errs.length === 0, errs.join(' / '));

  // 7. お客様向け 注文のしかた
  const g = await b.newPage({ viewport: { width: 390, height: 844 } });
  const gerr = []; g.on('pageerror', e => gerr.push(String(e)));
  await g.goto(BASE + '/order-guide.html'); await g.waitForTimeout(300);
  const gi = await g.evaluate(() => ({
    steps: document.querySelectorAll('ol.steps > li').length,
    qr: !!document.querySelector('#qr svg'),
    tel: document.body.textContent.includes('0470-29-3919'),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    btns: [...document.querySelectorAll('.btnlike')].map(x => x.textContent.trim())
  }));
  ck('7. 手順5つ・注文ページのQR・電話番号がある', gi.steps === 5 && gi.qr && gi.tel, JSON.stringify(gi));
  ck('7. スマホ幅（390px）で横にはみ出さない', gi.overflow <= 0, 'overflow=' + gi.overflow);
  const orderSrc = fs.readFileSync(path.join(ROOT, 'order.html'), 'utf8');
  const missing = gi.btns.filter(t => !orderSrc.includes(t));
  ck('7. 手順に書いたボタン名が order.html に実在する', missing.length === 0, '無いもの: ' + missing.join('、'));
  // A4 1枚: 印刷用の幅（A4 210mm−余白24mm）で描いて、高さが 297mm−24mm に収まるか
  await g.emulateMedia({ media: 'print' });
  await g.setViewportSize({ width: Math.round(186 * 96 / 25.4), height: 1000 });
  const hmm = await g.evaluate(() => document.getElementById('guide').getBoundingClientRect().height * 25.4 / 96);
  ck('7. 印刷するとA4 1枚に収まる（高さ ≤ 273mm）', hmm <= 273, Math.round(hmm) + 'mm');
  const pdf = await g.pdf({ format: 'A4', printBackground: true });
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  ck('7. PDFにしても1ページ', pages === 1, 'pages=' + pages);
  ck('JSエラーなし（order-guide）', gerr.length === 0, gerr.join(' / '));

  console.log(out.join('\n'));
  await b.close(); srv.close();
  process.exit(out.some(x => x.startsWith('FAIL')) ? 1 : 0);
})();
