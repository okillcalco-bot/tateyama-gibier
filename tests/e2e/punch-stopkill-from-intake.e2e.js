// 止めさし・引取回数を捕獲票の「引き取り者」から自動で入れる（2026-12-10 沖
// 「引き取り者も下記から基本選べるようにして。選ばれた回数は止めさし回数へ自動で入力されるように」）
//
//   ここで測ること（データはすべて架空）
//   punch.html
//     1. その日に捕獲・搬入方法が引取で、引き取り者がこの人の個体の数が回数欄に入る
//     2. 姓だけ（「山田」）とフルネーム（「山田太郎」）を同じ人として数える／持込は数えない／別人は数えない
//     3. どの個体を数えたか（番号）が画面に出る
//     4. 退勤で その回数が attendance.stopkill_count に保存される
//     5. すでに回数が保存済みの日は上書きしない
//     6. 読み込み失敗は画面に出る（黙って0にしない）
//   capture-form.html
//     7. 4人の選択ボタンが出て、押すと引き取り者欄にフルネームが入る／押した人が選択状態になる
//     8. もう一度押すと外れる、手入力も残せる
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = ymd(new Date());
const STAFF = [{ id: 's1', name: '山田太郎', default_break_min: 60 }, { id: 's2', name: '鈴木花子', default_break_min: 60 }];
const INDS = [
  { label_id: 'TGC-08-T901', intake_staff: '山田太郎', intake_method: '引取' },
  { label_id: 'TGC-08-M902', intake_staff: '山田', intake_method: '引取' },
  { label_id: 'TGC-08-T903', intake_staff: '山田太郎', intake_method: '持込' },
  { label_id: 'TGC-08-T904', intake_staff: '鈴木花子', intake_method: '引取' },
];

const results = [];
const T = (n, ok, got) => results.push([n, ok, got == null ? '' : String(got)]);

async function punchPage(browser, opts) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); } catch (e) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.dismiss());
  const patched = []; const indQ = [];
  let row = opts.att || null;
  await page.route('**/*', r => {
    const u = r.request().url(), m = r.request().method();
    if (u.startsWith('file:')) return r.continue();
    const J = b => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    const q = decodeURIComponent(u.split('?')[1] || '');
    if (/\/rest\/v1\/staff/.test(u)) return J(STAFF);
    if (/\/rest\/v1\/individuals/.test(u)) {
      indQ.push(q);
      if (opts.indFail) return r.fulfill({ status: 500, body: 'x' });
      return J(q.includes(`capture_date=eq.${TODAY}`) ? INDS : []);
    }
    if (/\/rest\/v1\/attendance/.test(u)) {
      if (m === 'POST') { row = Object.assign({ id: 'a1' }, JSON.parse(r.request().postData() || '{}')); return J([row]); }
      if (m === 'PATCH') { const b = JSON.parse(r.request().postData() || '{}'); patched.push(b); Object.assign(row || {}, b); return J([row]); }
      return J(row ? [row] : []);
    }
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../punch.html'));
  await page.waitForTimeout(600);
  await page.evaluate(id => select(id), opts.staff || 's1');
  await page.waitForTimeout(800);
  return { page, ctx, errors, patched, indQ };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });

  // A) 出勤済み・回数未保存
  {
    const { page, ctx, errors, patched, indQ } = await punchPage(browser, { att: { id: 'a1', work_date: TODAY, clock_in: '08:00', stopkill_count: null } });
    const v = await page.$eval('#stopkill-count', e => e.value);
    T('1. 引取×この人の個体数が入る（2）', v === '2', v);
    T('   読み込みはその日・削除なしで絞る', indQ.some(q => q.includes(`capture_date=eq.${TODAY}`) && q.includes('deleted_at=is.null')), indQ[0]);
    const hint = await page.$eval('#stopkill-auto', e => (e.offsetParent ? e.textContent : ''));
    T('3. 数えた個体の番号が出る', /T901/.test(hint) && /M902/.test(hint) && !/T903/.test(hint) && !/T904/.test(hint), hint);
    T('2. 持込・別人は数えない（文言にも出ない）', !/T903|T904/.test(hint), hint);
    await page.evaluate(() => punchOut());
    await page.waitForTimeout(600);
    T('4. 退勤で stopkill_count=2 を保存', patched.some(b => b.stopkill_count === 2), JSON.stringify(patched));
    T('   画面エラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  // A2) 手で直した値は消えない（再計算で上書きしない）
  {
    const { page, ctx } = await punchPage(browser, { att: { id: 'a1', work_date: TODAY, clock_in: '08:00', stopkill_count: null } });
    await page.fill('#stopkill-count', '3');
    await page.evaluate(() => fillStopkillFromIntake());
    await page.waitForTimeout(300);
    const v = await page.$eval('#stopkill-count', e => e.value);
    T('   本人が直した値（3）は自動で戻さない', v === '3', v);
    await ctx.close();
  }
  // B) 別の人（鈴木）
  {
    const { page, ctx } = await punchPage(browser, { staff: 's2', att: { id: 'a2', work_date: TODAY, clock_in: '08:00', stopkill_count: null } });
    const v = await page.$eval('#stopkill-count', e => e.value);
    T('2. 鈴木花子は自分の1件だけ', v === '1', v);
    await ctx.close();
  }
  // C) 保存済みの日は上書きしない
  {
    const { page, ctx } = await punchPage(browser, { att: { id: 'a1', work_date: TODAY, clock_in: '08:00', stopkill_count: 5 } });
    const v = await page.$eval('#stopkill-count', e => e.value);
    const hint = await page.$eval('#stopkill-auto', e => e.textContent);
    T('5. 保存済み（5）を上書きしない', v === '5' && /保存済み/.test(hint) && /2件/.test(hint), `${v} / ${hint}`);
    await ctx.close();
  }
  // D) 読込失敗
  {
    const { page, ctx } = await punchPage(browser, { indFail: true, att: { id: 'a1', work_date: TODAY, clock_in: '08:00', stopkill_count: null } });
    const v = await page.$eval('#stopkill-count', e => e.value);
    const hint = await page.$eval('#stopkill-auto', e => (e.offsetParent ? e.textContent : ''));
    T('6. 読込失敗は画面に出し、勝手に0を入れない', v === '' && /読み込めません/.test(hint), `${v} / ${hint}`);
    await ctx.close();
  }
  // E) capture-form の選択ボタン
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); } catch (e) {} });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.dismiss());
    await page.route('**/*', r => {
      const u = r.request().url();
      if (u.startsWith('file:')) return r.continue();
      return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.goto('file://' + path.resolve(__dirname, '../../capture-form.html'));
    await page.waitForTimeout(1200);
    await page.evaluate(() => { document.getElementById('intakeStaffRow').style.display = ''; });
    const names = await page.$$eval('[data-intake-pick]', bs => bs.map(b => b.textContent));
    T('7. 4人の選択ボタンが出る', names.join(',') === '今泉貴雄,大和田薫,沖浩志,白石秀一', names.join(','));
    await page.click('[data-intake-pick="大和田薫"]');
    let st = await page.evaluate(() => ({ v: document.getElementById('intakeStaff').value,
      on: [...document.querySelectorAll('[data-intake-pick].active')].map(b => b.dataset.intakePick) }));
    T('7. 押すとフルネームが入り、その人が選択状態', st.v === '大和田薫' && st.on.join() === '大和田薫', JSON.stringify(st));
    const box = await page.$$eval('[data-intake-pick]', bs => bs.map(b => { const r = b.getBoundingClientRect(); return [r.width, r.height, b.scrollWidth <= b.clientWidth]; }));
    T('   ボタンは押しやすい大きさで文字がはみ出ない', box.every(([w, h, fit]) => h >= 44 && w >= 100 && fit), JSON.stringify(box));
    await page.click('[data-intake-pick="大和田薫"]');
    st = await page.evaluate(() => document.getElementById('intakeStaff').value);
    T('8. もう一度押すと外れる', st === '', st);
    await page.fill('#intakeStaff', '佐藤');
    st = await page.evaluate(() => ({ v: document.getElementById('intakeStaff').value, on: document.querySelectorAll('[data-intake-pick].active').length }));
    T('8. 手入力も残せる（ボタンは非選択）', st.v === '佐藤' && st.on === 0, JSON.stringify(st));
    T('   画面エラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  let fail = 0;
  for (const [n, ok, got] of results) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  → ' + got}`); if (!ok) fail++; }
  console.log(`\n${results.length - fail}/${results.length} passed`);
  process.exit(fail ? 1 : 0);
})();
