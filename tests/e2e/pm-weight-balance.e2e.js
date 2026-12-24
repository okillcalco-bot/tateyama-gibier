// 精肉の「体重との釣り合い」チェック（2026-12-10 沖「今後、精肉するものでバランス見てチェックするようにして」）
//
//   きっかけ: 12/8 に別の個体の肉を T498 の番号で登録していた（枝肉2つ 23.3kg を出したあとに精肉 13.4kg）。
//   ここで測ること（個体・在庫は架空）
//     1. 個体の在庫の合計と捕獲時の体重を並べて出す（枝肉の分も内訳で出す）
//     2. 合計が体重の65%以下なら普通の表示（赤くしない）
//     3. 65%を超えたら赤で知らせ、登録直後なら1回だけトーストと音で知らせる（同じ個体で何度も鳴らさない）
//     4. 体重が無い個体は「釣り合いは見られない」と出す（黙って0%にしない）
//     5. 在庫を読めなかったら読めなかったと出す（サイレント失敗にしない）
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); } catch (e) {} });
  const net = { rows: [], fail: false };
  await ctx.route('**/*', rt => {
    const u = decodeURIComponent(rt.request().url());
    if (u.startsWith('file:')) return rt.continue();
    const J = (x, st) => rt.fulfill({ status: st || 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (/jsdelivr|cdn/.test(u)) return rt.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    if (/\/rest\/v1\/inventory\?/.test(u) && /individual_id=eq\.TGC-08-T900/.test(u)) return net.fail ? J({ message: 'テスト用の通信失敗' }, 503) : J(net.rows);
    return J([]);
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '../../index.html'));
  await page.waitForTimeout(700);
  const run = async (rows, live, afterSave) => {
    net.rows = rows;
    return page.evaluate(async ([live, afterSave]) => {
      pmIndividual = { label_id: 'TGC-08-T900', species: 'イノシシ', weight_total: live };
      const toasts = []; const orig = window.toast; window.toast = (m, k) => { toasts.push([m, k]); };
      await pmBalanceCheck(afterSave);
      window.toast = orig;
      const b = document.getElementById('pmBalance');
      return { shown: b.style.display !== 'none', text: b.innerText, level: b.dataset.level, toasts };
    }, [live, afterSave]);
  };
  // 1・2: 精肉 13.4kg / 体重 42.7kg → 31%
  let r = await run([{ part_name: 'ロース', weight: 2.58 }, { part_name: 'バラ', weight: 1 }, { part_name: 'モモ（全体）', weight: 9.82 }], '42.7', true);
  T('1. 合計と体重を並べて出す（13.40kg ／ 42.7kg・31%）', r.shown && /13\.40kg/.test(r.text) && /42\.7kg/.test(r.text) && /31%/.test(r.text), r.text);
  T('2. 65%以下は赤くしない・トーストも出さない', r.level === 'ok' && r.toasts.length === 0, JSON.stringify(r));
  // 3: 枝肉 23.3kg ＋ 精肉 13.4kg / 42.7kg → 86%
  const over = [{ part_name: '枝肉（全体）', weight: 11.8 }, { part_name: '枝肉（全体）', weight: 11.5 }, { part_name: 'ロース', weight: 2.58 }, { part_name: 'モモ（全体）', weight: 10.82 }];
  r = await run(over, '42.7', true);
  T('3. 体重の65%を超えたら赤で知らせる（86%・枝肉の内訳つき）', r.level === 'over' && /86%/.test(r.text) && /枝肉 23\.3kg/.test(r.text) && /付け間違い/.test(r.text), r.text);
  T('3. 登録直後はトーストで1回知らせる', r.toasts.length === 1 && r.toasts[0][1] === 'error' && /86%/.test(r.toasts[0][0]), JSON.stringify(r.toasts));
  r = await run(over, '42.7', true);
  T('3. 同じ個体で2回目はトーストを鳴らさない（表示は赤のまま）', r.level === 'over' && r.toasts.length === 0, JSON.stringify(r.toasts));
  // 4
  r = await run([{ part_name: 'ロース', weight: 1 }], null, true);
  T('4. 体重が無い個体は「釣り合いは見られない」と出す', r.level === 'unknown' && /見られません/.test(r.text), r.text);
  // 5
  net.fail = true;
  r = await run([], '42.7', true);
  T('5. 在庫を読めなかったら読めなかったと出す', r.shown && /読み込めませんでした/.test(r.text), r.text);
  T('pageerror なし', errors.length === 0, errors.join(' / '));
  await browser.close();
  let pass = 0;
  for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (!ok && got ? '  [' + got.slice(0, 300) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
