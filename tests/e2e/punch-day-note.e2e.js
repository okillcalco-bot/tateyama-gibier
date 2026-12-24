// 退勤の画面から「今日の特記事項」を書くと、市役所の業務報告書（業務日誌の特筆事項）に載る（2026-12-16 沖）
//
//   ここで測ること（データはすべて架空）
//     1. 退勤の報告欄に「今日の特記事項」の入力欄がある
//     2. 書いて退勤すると daily_report_notes に その日・本文・書いた人・source=退勤 で1行入り、完了画面に出る
//     3. 空のまま退勤しても書き込まない
//     4. 保存に失敗したら完了画面に「保存できませんでした」と出す（黙って捨てない）。退勤そのものは記録される
//     5. 「報告だけ保存」でも特記事項が保存される
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = ymd(new Date());
const STAFF = [{ id: 's1', name: '山田太郎', default_break_min: 60 }];
const results = [];
const T = (n, ok, got) => results.push([n, ok, got == null ? '' : String(got)]);

async function punchPage(browser, opts) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); } catch (e) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.dismiss());
  const notes = [], patched = [];
  let row = { id: 'a1', work_date: TODAY, clock_in: '08:00', stopkill_count: null };
  await page.route('**/*', r => {
    const u = r.request().url(), m = r.request().method();
    if (u.startsWith('file:')) return r.continue();
    const J = b => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/\/rest\/v1\/staff/.test(u)) return J(STAFF);
    if (/\/rest\/v1\/daily_report_notes/.test(u)) {
      if (m === 'POST') {
        if (opts.noteFail) return r.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"42P01","message":"relation \\"daily_report_notes\\" does not exist"}' });
        notes.push(JSON.parse(r.request().postData() || '{}')); return J([{}]);
      }
      return J([]);
    }
    if (/\/rest\/v1\/attendance/.test(u)) {
      if (m === 'PATCH') { const b = JSON.parse(r.request().postData() || '{}'); patched.push(b); Object.assign(row, b); return J([row]); }
      return J([row]);
    }
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../punch.html'));
  await page.waitForTimeout(600);
  await page.evaluate(() => select('s1'));
  await page.waitForTimeout(800);
  return { page, ctx, errors, notes, patched };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  // A) 書いて退勤
  {
    const { page, ctx, errors, notes } = await punchPage(browser, {});
    const visible = await page.$eval('#day-note', e => !!e.offsetParent);
    T('1. 退勤の報告欄に「今日の特記事項」の入力欄がある', visible, '');
    await page.fill('#day-note', '〇〇高校の解体見学（10名）');
    await page.evaluate(() => punchOut()); await page.waitForTimeout(700);
    T('2. daily_report_notes に その日・本文・書いた人・source=退勤', notes.length === 1 && notes[0].note_date === TODAY && notes[0].note === '〇〇高校の解体見学（10名）' && notes[0].author === '山田太郎' && notes[0].source === '退勤', JSON.stringify(notes));
    const done = await page.evaluate(() => document.body.innerText);
    T('   完了画面に特記事項が出る', /特記事項: 〇〇高校の解体見学/.test(done), '');
    T('   画面エラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  // B) 空のまま退勤
  {
    const { page, ctx, notes, patched } = await punchPage(browser, {});
    await page.evaluate(() => punchOut()); await page.waitForTimeout(700);
    T('3. 空のまま退勤しても書き込まない（退勤は記録）', notes.length === 0 && patched.some(b => b.clock_out), JSON.stringify(patched).slice(0, 80));
    await ctx.close();
  }
  // C) 保存に失敗
  {
    const { page, ctx, notes, patched } = await punchPage(browser, { noteFail: true });
    await page.fill('#day-note', 'テスト');
    await page.evaluate(() => punchOut()); await page.waitForTimeout(700);
    const done = await page.evaluate(() => document.body.innerText);
    T('4. 保存に失敗したら「特記事項を保存できませんでした」と出す。退勤は記録される', /特記事項を保存できませんでした/.test(done) && patched.some(b => b.clock_out) && notes.length === 0, '');
    await ctx.close();
  }
  // D) 報告だけ保存
  {
    const { page, ctx, notes } = await punchPage(browser, {});
    await page.fill('#day-note', '冷凍庫の修理（業者来訪）');
    await page.evaluate(() => saveReportOnly()); await page.waitForTimeout(700);
    T('5. 「報告だけ保存」でも特記事項が保存され、入力欄は空に戻る', notes.length === 1 && notes[0].note === '冷凍庫の修理（業者来訪）' && (await page.$eval('#day-note', e => e.value)) === '', JSON.stringify(notes));
    await ctx.close();
  }
  await browser.close();
  let pass = 0;
  for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (got ? '  [' + got.slice(0, 200) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
