// 食べた人の声の共有ページ voices.html（2026-11-29 沖「Amazonレビューみたいに見やすくしたリンク」）
//
//   ここで測ること（声はすべて架空）
//     1. 平均の星・件数・星ごとの割合が出る（星の棒を押すとその星だけに絞り込める）
//     2. よく押されたひとこと（スタンプ）を多い順に出し、押すと絞り込める
//     3. 1件ずつ: ニックネーム・星・料理・感想・スタンプ・個体（捕獲地・日付）・この肉の物語へのリンク
//     4. 種類（精肉／お弁当）と並び順（星が多い順）で切り替わる
//     5. 新しい関数がまだ無い（404）ときは今ある関数で公開済みだけを読む（承認待ちは頼まない）
//     6. 読めなかったら赤で知らせる（空のページに見せない）／感想の中の記号でページが壊れない
//     7. スマホの幅で横にはみ出さない／ページエラーなし
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const FEED = [
  { nickname: '架空A', rating: 5, dish: '架空カレー', comment: 'とてもおいしい<script>x</script>', stamps: ['うまい！', 'くさみゼロ'], at: '2026/11/20', at_ts: '2026-11-20T10:00:00', scan_code: '19999991', kind: 'pack', product: 'ロース', individual: { label: 'TGC-08-T999', species: 'イノシシ', place: '架空市 架空', capture_date: '2026/11/10' } },
  { nickname: '架空B', rating: 4, dish: '架空からあげ', comment: '', stamps: ['うまい！'], at: '2026/11/21', at_ts: '2026-11-21T10:00:00', scan_code: null, kind: 'menu', product: '架空弁当', individual: null },
  { nickname: '架空C', rating: 5, dish: '架空シュウマイ', comment: '長めの感想です。家族みんなで食べました。', stamps: ['うまい！', 'また食べたい'], at: '2026/11/19', at_ts: '2026-11-19T10:00:00', scan_code: null, kind: 'menu', product: '架空弁当', individual: null },
];
async function open(browser, mode) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const seen = [];
  await page.route('**/*', rt => {
    const url = decodeURIComponent(rt.request().url());
    if (url.startsWith('file:')) return rt.continue();
    const J = (x, s) => rt.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(x) });
    const fn = (url.split('/rpc/')[1] || '').split('?')[0];
    if (fn) seen.push({ fn, body: rt.request().postData() });
    if (mode === 'fail') return J({ message: 'テスト用の失敗' }, 500);
    if (fn === 'public_voices_feed') return mode === 'old' ? J({ code: 'PGRST202', message: 'Could not find the function public.public_voices_feed' }, 404) : J(FEED);
    if (fn === 'staff_voices_list') return J([{ nickname: '旧A', rating: 3, dish: '旧料理', comment: '旧の感想', at: '2026/11/01 10:00', product: '🍱 架空弁当', individual_label: null }]);
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../voices.html'));
  await page.waitForTimeout(500);
  return { page, errors, seen, ctx };
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  let { page, errors, seen } = await open(browser, 'new');
  const avg = await page.textContent('#avg-num'), cnt = await page.textContent('#avg-cnt');
  T('1. 平均の星と件数（(5+4+5)/3=4.7・3件）', avg === '4.7' && /3件/.test(cnt), avg + ' ' + cnt);
  const pct = await page.evaluate(() => [...document.querySelectorAll('#bars button')].map(b => b.querySelector('.pct').textContent));
  T('1. 星ごとの割合（5:67% 4:33%）', pct[0] === '67%' && pct[1] === '33%' && pct[4] === '0%', pct.join(','));
  await page.click('#bars [data-star="4"]'); await page.waitForTimeout(150);
  let names = await page.$$eval('#list .nm', a => a.map(x => x.textContent));
  T('1. 星の棒を押すとその星だけ', names.join() === '架空B', names.join());
  await page.click('#clear-filter'); await page.waitForTimeout(150);
  const tags = await page.$$eval('#top-tags .tag', a => a.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  T('2. ひとことを多い順（うまい！3件が先頭）', tags[0] === 'うまい！ 3', tags.join(' / '));
  await page.click('#top-tags [data-tag="また食べたい"]'); await page.waitForTimeout(150);
  names = await page.$$eval('#list .nm', a => a.map(x => x.textContent));
  T('2. ひとことを押すと絞り込める', names.join() === '架空C', names.join());
  await page.click('#clear-filter'); await page.waitForTimeout(150);
  const first = await page.$$eval('#list article', a => (a.find(x => /架空A/.test(x.innerText)) || {}).innerText || '');
  T('3. 1件に料理・感想・スタンプ・個体の捕獲地と日付', /架空カレー/.test(first) && /とてもおいしい/.test(first) && /くさみゼロ/.test(first) && /T999（イノシシ）/.test(first) && /架空市 架空で捕獲/.test(first) && /2026\/11\/10/.test(first), first.replace(/\n/g, ' / '));
  // 並び順の初期は新しい順: B(11/21) A(11/20) C(11/19)
  names = await page.$$eval('#list .nm', a => a.map(x => x.textContent));
  T('4. 初期は新しい順', names.join() === '架空B,架空A,架空C', names.join());
  const link = await page.$eval('#list article:nth-child(2) .origin a', a => a.getAttribute('href')).catch(() => '');
  T('3. この肉の物語へのリンク', link === 's.html?c=19999991', link);
  await page.selectOption('#sort', 'high'); await page.waitForTimeout(150);
  names = await page.$$eval('#list .nm', a => a.map(x => x.textContent));
  T('4. 星が多い順', names[2] === '架空B', names.join());
  await page.click('[data-kind="pack"]'); await page.waitForTimeout(150);
  names = await page.$$eval('#list .nm', a => a.map(x => x.textContent));
  T('4. 精肉だけに切り替え（件数も変わる）', names.join() === '架空A' && /1件/.test(await page.textContent('#avg-cnt')), names.join());
  T('6. 感想の中の記号でページが壊れない（文字として出る）', await page.evaluate(() => !document.querySelector('#list script') && /<script>x<\/script>/.test(document.querySelector('#list').innerText)), '');
  const over = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
  T('7. スマホの幅で横にはみ出さない', over === 0, over);
  T('7. ページエラーなし', errors.length === 0, errors.join(' / '));
  await page.context().close();

  ({ page, errors, seen } = await open(browser, 'old'));
  const old = await page.$eval('#list', a => a.innerText).catch(() => '');
  const sv = seen.find(s => s.fn === 'staff_voices_list');
  T('5. 新しい関数が無いときは公開済みだけを今ある関数で読む', /旧の感想/.test(old) && sv && /"p_status":"published"/.test(sv.body), sv ? sv.body : 'no call');
  await page.context().close();

  ({ page, errors, seen } = await open(browser, 'fail'));
  const st = await page.$eval('#status', a => ({ t: a.textContent, r: a.getAttribute('role') }));
  T('6. 読めなかったら知らせる', /読み込めませんでした/.test(st.t) && st.r === 'alert', JSON.stringify(st));
  await browser.close();
  let pass = 0;
  for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (got ? '  [' + got.slice(0, 220) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
