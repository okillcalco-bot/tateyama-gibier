// 教育マニュアル: 安全・衛生（マダニ対策）の教材（#260。2026-12-25 沖「残さなくていい」＝受講記録は持たない形に変更）
//
//   ここで測ること
//     1. ホームから開け、4つのタブ（教材・今日のチェック・見つけたら・理解チェック）が切り替わる
//     2. 今日のチェックは端末の中だけに残り、日付が変わると空に戻る
//     3. 「見つけたら」は診断ではないと明記し、引き抜かない・受診・2週間ほど気をつける、を伝える
//     4. 理解チェックは名前なしですぐ答えられ、点数と説明が出る。正解の場所がかたよっていない。やり直せる
//     5. どこにも送らない（氏名・回答を通信しない）。電波が無くても使える
//     6. スマホの幅で横にはみ出さない・押す所は44px以上・ほかの画面はそのまま・ページエラーなし
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const URL_ = 'file://' + path.resolve(__dirname, '../../manual-app.html');
(async () => {
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const page = await ctx.newPage(); const errors = [], sent = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => { const u = r.request().url(); if (u.startsWith('file:')) return r.continue(); if (/supabase|rest\/v1/.test(u)) sent.push(u); return r.abort(); });   // 圏外と同じ
  await page.goto(URL_); await page.waitForTimeout(300);
  await page.click('.home-card >> text=安全・衛生（マダニ対策）');
  const tab = n => page.click(`#safetyTabs .tab-btn:nth-child(${n})`);
  const on = i => page.$eval('#safety-' + i, e => e.classList.contains('active'));
  T('1. ホームから開ける', await page.$eval('#safety', e => e.classList.contains('active')) && await on(0));
  T('1. 教材: 体液からの感染・手袋を伝える', /血液や体液/.test(await page.innerText('#safety-0')) && /手袋/.test(await page.innerText('#safety-0')));
  const fits = [await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)];
  await tab(2); T('1. タブが切り替わる', await on(1) && !(await on(0)));
  await page.check('#sfc-before-0'); await page.reload(); await page.waitForTimeout(200);
  T('2. 今日のチェックは開き直しても残る', await page.$eval('#sfc-before-0', e => e.checked) && !(await page.$eval('#sfc-during-0', e => e.checked)));
  const next = await page.evaluate(() => { const R = Date; window.Date = class extends R { constructor(...a) { super(...(a.length ? a : [R.now() + 86400000])); } }; sfRenderChecklist(); const c = document.getElementById('sfc-before-0').checked; window.Date = R; return c; });
  T('2. 日付が変わると空に戻る', next === false);
  await page.click('.home-card >> text=安全・衛生（マダニ対策）'); await tab(3);
  await page.click('.em-btn >> text=まだ皮膚に付いている（吸着中）');
  const em = await page.innerText('#safety-2');
  T('3. 診断ではない・引き抜かない・受診・2週間を伝える', /診断を行うものではありません/.test(em) && /無理に引き抜かない/.test(em) && /医療機関/.test(em) && /2週間ほど/.test(em), em);
  fits.push(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await tab(4);
  T('4. 名前の欄が無く、すぐ4問に答えられる', !(await page.$('#safety-3 select, #safety-3 input')) && (await page.$$('#sfQuizList .quiz-card')).length === 4);
  const cs = await page.evaluate(() => SF_QUIZ.map(q => q.c));
  T('4. 正解の場所がかたよっていない', new Set(cs).size === 3, cs.join(','));
  for (let i = 0; i < 4; i++) { const c = i < 2 ? cs[i] : (cs[i] + 1) % 3; if (i === 3) T('4. 全部答えるまで結果は出ない', !(await page.isVisible('#sfResult'))); await page.click(`#sfOpt${i} button:nth-child(${c + 1})`); }
  const res = await page.innerText('#sfResult');
  T('4. 点数と説明が出る（2問正解）', /2 \/ 4 問 正解/.test(res) && (await page.$$('.quiz-why')).length === 4 && (await page.$$('.quiz-opt.ng')).length === 2, res);
  T('4. 答えた問題は選び直せない', await page.$$eval('#sfOpt0 button', b => b.every(x => x.disabled)));
  const h = await page.$$eval('#safety-3 button', b => Math.min(...b.map(x => x.getBoundingClientRect().height)));
  T('6. 押す所は44px以上', h >= 44, h);
  await page.click('.sf-again');
  T('4. もう一度やれる', !(await page.isVisible('#sfResult')) && await page.$$eval('.quiz-opt', b => b.length === 12 && b.every(x => !x.disabled && !x.classList.contains('ok'))));
  fits.push(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  T('6. 横にはみ出さない', fits.every(Boolean), fits.join());
  T('5. どこにも送らない', sent.length === 0, sent.join(' '));
  await page.click('#safety .back-btn'); await page.click('.home-card >> text=現場ルール・改善履歴');
  T('6. ほかの画面はそのまま開ける', await page.$eval('#rules', e => e.classList.contains('active')));
  T('6. ページエラーなし', errors.length === 0, errors.join(' / '));
  await browser.close();
  let pass = 0; for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (!ok && got ? '  [' + got.slice(0, 300) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
