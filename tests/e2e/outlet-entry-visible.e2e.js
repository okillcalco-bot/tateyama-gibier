// 道の駅の納品（スキャン）の入口を見つけやすくする（2026-12-08 沖「納品記録がどこにあるか分からない」）
//
//   これまで: スキャンで納品するページ（outlet.html）へは、業務トップの「加工調理」タブの下の方の説明文の中の
//            小さな文字リンクからしか行けず、同じ場所の「🚚 納品を記録」はスキャンの無い手入力の画面だった。
//   ここで測ること
//     1. 左のメニューに「道の駅 納品（スキャン）」があり、outlet.html へ行く（スマホ幅でもメニューに出る）
//     2. 加工調理タブの道の駅の欄の先頭のボタンが「📷 スキャンで納品」で outlet.html へ行く
//     3. 手入力の画面は「🚚 納品を手入力」として残っている（既存の画面を止めない）
//     4. 納品ページの納品ボタンに「スキャン」と書いてある
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} window.alert = () => {}; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', rt => { const url = rt.request().url(); if (url.startsWith('file:')) return rt.continue();
    if (/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'application/json', body: '[]' }); return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' }); });
  await page.goto('file://' + path.resolve(__dirname, '../../index.html'));
  await page.waitForTimeout(900);
  const nav = await page.evaluate(() => { const a = document.getElementById('nav-outlet'); return a ? { href: a.getAttribute('href'), text: a.textContent.trim(), inNav: !!a.closest('nav, .nav, #sidebar, .sidebar, .tab-nav, .tabs') || a.parentElement.querySelectorAll('.tab-btn').length > 5 } : null; });
  T('1) メニューに「道の駅 納品（スキャン）」→ outlet.html', nav && nav.href === 'outlet.html' && /道の駅 納品（スキャン）/.test(nav.text) && nav.inNav, JSON.stringify(nav));
  const sec = await page.evaluate(() => { const a = document.getElementById('outlet-scan-link'); if (!a) return null;
    const row = a.parentElement; const first = row.firstElementChild; const btns = [...row.querySelectorAll('button')].map(b => b.textContent.trim());
    return { href: a.getAttribute('href'), first: first === a, text: a.textContent.trim(), btns, tab: (a.closest('[id^="tab-"]') || {}).id }; });
  T('2) 道の駅の欄の先頭が「📷 スキャンで納品」→ outlet.html', sec && sec.href === 'outlet.html' && sec.first && /スキャンで納品/.test(sec.text), JSON.stringify(sec));
  T('3) 手入力の画面は「🚚 納品を手入力」として残る', sec && sec.btns.some(t => /納品を手入力/.test(t)), JSON.stringify(sec && sec.btns));
  const op = await ctx.newPage();
  await op.route('**/rest/v1/**', rt => rt.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await op.goto('file://' + path.resolve(__dirname, '../../outlet.html')); await op.waitForTimeout(400);
  const bt = await op.textContent('#btn-nohin');
  T('4) 納品ページの納品ボタンに「スキャン」', /スキャン/.test(bt), bt);
  T('ページのJSエラーなし', errors.length === 0, errors.join(' | '));
  await browser.close();
  let pass = 0; results.forEach(([n, ok, g]) => { console.log((ok ? '✅' : '❌') + ' ' + n + (ok ? '' : '  → ' + g)); if (ok) pass++; });
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})();
