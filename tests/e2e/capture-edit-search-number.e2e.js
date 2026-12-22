// 捕獲票「修正する記録を検索」: 個体番号・通し番号で探せる（2026-12-22）
//   無い列（individual_number）で探していて、番号の検索は毎回エラー、日付の検索も全部「番号なし」と出ていた。
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path'); const { make } = require('./helpers/mem-supabase');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const R = (l, s, d, del) => ({ id: l, label_id: 'TGC-08-' + l, serial_number: s, species: 'イノシシ', sex: 'オス', capture_date: d, created_at: d, recorder: '架空', deleted_at: del || null });
  const m = make({ individuals: [R('T901', 1190, '2026-12-01'), R('T902', 901, '2026-12-22'), R('シ918', null, '2026-12-05'), R('T903', 903, '2026-12-22', '2026-12-22')] });
  await p.clock.setFixedTime(new Date('2026-12-22T03:00:00Z')); await p.route('**/*', m.route);
  await p.goto('file://' + path.resolve(__dirname, '../../capture-form.html')); await p.waitForTimeout(400);
  const res = []; const ok = (n, c, e) => { res.push(c); console.log((c ? 'ok ' : 'NG ') + n + (c ? '' : ' → ' + JSON.stringify(e))); };
  const s = async (num, date) => p.evaluate(async ([n, d]) => { document.getElementById('editSearchPanel').style.display = ''; document.getElementById('editSearchDate').value = d; document.getElementById('editSearchNum').value = n; await searchForEdit(); return document.getElementById('editSearchResults').innerText; }, [num, date]);
  let t = await s('', '2026-12-22'); ok('日付で探すと番号が出る・消した記録は出ない', /T902（通し901）/.test(t) && !/番号なし/.test(t) && !/T903/.test(t), t);
  t = await s('Ｔ901', '2026-12-22'); ok('個体番号（全角でも）で、別の日の記録が見つかる', /T901/.test(t) && !/T902/.test(t), t);
  t = await s('901', '2026-12-22'); ok('数字だけなら 通し番号と個体番号の両方', /T901/.test(t) && /T902/.test(t), t);
  t = await s('シ918', '2026-12-22'); ok('シカの番号', /シ918/.test(t), t);
  ok('エラーなし', !errs.length, errs);
  await b.close(); console.log(`\n${res.filter(Boolean).length}/${res.length} passed`); process.exit(res.every(Boolean) ? 0 : 1);
})();
