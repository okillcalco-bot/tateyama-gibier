// 個体と料理をつなぐ（2026-12-25 沖「#477 提案で先に」= 個体⇄料理の部分だけ先に）
//
//   きっかけ
//     料理ページ（dishes.html）には使った個体の番号が出るのに、その一頭の物語・感想へ行けず、逆もたどれなかった。
//     本番の掲載は2品・個体とつながるのは1品（2026-12-24 実測）。全部の個体に「料理を探す」と出すと行き止まりになる。
//
//   ここで測ること（データはすべて架空）
//     1. 個体の物語: その一頭を使った料理があるときだけ出し、押すと料理ページでその料理だけが見える
//     2. 料理が無い個体・読めないときは何も出さず、物語はそのまま見える
//     3. 混ぜた商品は、入っている頭のどれかの料理を出す。英語・繁体字でも出る。料理名のHTMLは文字として出る
//     4. 料理ページ: 個体からその一頭の物語へ行ける。絞り込みを解除できる。掲載が無い番号で開いても全部の料理を見せる
//     5. 書きかけの感想は消えない／スマホの幅で横にはみ出さない／押す所は44px以上／ページエラーなし
//     6. 業務アプリの「個体の一生」から、食べた人が見るページを開ける
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
const url = f => 'file://' + path.resolve(__dirname, '../..', f);
const IND = l => ({ label: l, species: 'イノシシ', sex: 'メス', weight_total: 26.3, capture_date: '2026/08/17', place: '館山市 架空', method: 'くくり罠', radiation_result: '検出下限値以下', radiation_date: '2026/08/22' });
const gi = l => ({ label_id: l, species: 'イノシシ', sex: 'メス', capture_month: '2026年8月', capture_city: '館山市', capture_method: 'くくり罠' });
const DISHES = [
  { id: 'd1', dish_name: '架空の猪鍋<img src=x onerror="window.__xss=1">', photo_path: 'p/1.jpg', shop: { name: '架空亭', area: '東京都' }, individuals: [gi('X-T901')] },
  { id: 'd2', dish_name: '架空の鹿料理', photo_path: 'p/2.jpg', shop: { name: '架空食堂' }, individuals: [Object.assign(gi('X-シ1'), { species: 'シカ' })] },
  { id: 'd3', dish_name: '番号なしの料理', photo_path: 'p/3.jpg', shop: { name: '架空軒' }, individuals: [] },
];
(async () => {
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const errors = [];
  const open = async (file, o = {}) => {
    const ctx = await browser.newContext({ locale: 'ja-JP', viewport: { width: 375, height: 800 } });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); } catch (e) {} });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(file + ': ' + e.message));
    await page.route('**/*', r => {
      const u = decodeURIComponent(r.request().url()); if (u.startsWith('file:')) return r.continue();
      const J = (b, st) => r.fulfill({ status: st || 200, contentType: 'application/json', body: JSON.stringify(b) });
      if (/public_dish_gallery/.test(u)) return o.fail ? J({ message: 'x' }, 500) : J(DISHES);
      if (/rpc\/story_get_individual/.test(u)) { const l = r.request().postDataJSON().p_label; return J({ individual: IND(l), parts: [], voices: [], voice_count: 0 }); }
      if (/rpc\/story_get/.test(u)) return J({ product: { name: 'ミンチ' }, blend: [IND('X-T900'), IND('X-T901')], voices: [] });
      if (/dish-photos/.test(u)) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"/>' });
      return J([]);
    });
    await page.goto(url(file)); await page.waitForTimeout(500);
    return page;
  };
  const fits = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  let p = await open('s.html?i=X-T901');
  let t = await p.$eval('#dish-links', e => e.innerText);
  T('1. 使った料理と店の名前が出る（ほかの個体の料理は出ない）', /この一頭が、こんな料理になりました/.test(t) && /架空の猪鍋/.test(t) && /架空亭/.test(t) && !/鹿料理|番号なし/.test(t), t);
  T('3. 料理名のHTMLは文字として出る', /<img src=x/.test(t) && !(await p.evaluate(() => window.__xss)) && !(await p.$('#dish-links img')));
  T('5. 物語のページ: 横にはみ出さない・押す所は44px以上', await fits(p) && (await p.$eval('#dish-links .lnk', e => e.getBoundingClientRect().height)) >= 44);
  await p.fill('#comment', '書きかけの感想');
  await p.evaluate(() => { const b = [...document.querySelectorAll('#langSw button')].find(b => b.dataset.l === 'en'); b.click(); }); await p.waitForTimeout(200);
  const en = await p.evaluate(() => [document.getElementById('dish-links').innerText, document.getElementById('comment').value]);
  T('3・5. 英語に切り替えても料理が出て、書きかけの感想は残る', /Dishes made with this animal/.test(en[0]) && en[1] === '書きかけの感想', JSON.stringify(en));
  await p.click('#dish-links .lnk'); await p.waitForTimeout(600);
  const g = await p.evaluate(() => ({ n: document.querySelectorAll('#grid .card').length, a: document.getElementById('animal').innerText, u: location.search }));
  T('1. 押すと、その一頭を使った料理だけが見える', g.n === 1 && /X-T901 を使った料理/.test(g.a) && /X-T901/.test(decodeURIComponent(g.u)), JSON.stringify(g));
  T('5. 料理ページ: 横にはみ出さない・押す所は44px以上', await fits(p) && await p.$$eval('#animal a,#animal button,.ind .go', es => es.length === 3 && es.every(e => e.getBoundingClientRect().height >= 44)));
  await p.click('#grid .ind .go'); await p.waitForTimeout(500);
  T('4. 料理ページの個体から、その一頭の物語へ行ける', /s\.html\?i=X-T901$/.test(p.url()) && /X-T901/.test(await p.$eval('#main', e => e.innerText)), p.url());
  await p.goBack(); await p.waitForTimeout(500); await p.click('#animal button');
  T('4. 絞り込みを解除すると全部の料理が見える', await p.evaluate(() => document.querySelectorAll('#grid .card').length === 3 && document.getElementById('animal').hidden && location.search === ''));
  await p.context().close();

  p = await open('dishes.html?i=X-T999');
  const nf = await p.evaluate(() => [document.querySelectorAll('#grid .card').length, document.getElementById('animal').innerText]);
  T('4. 掲載が無い番号で開いても、そう伝えて全部の料理を見せる', nf[0] === 3 && /いま掲載していません/.test(nf[1]), JSON.stringify(nf)); await p.context().close();
  p = await open('dishes.html');
  T('4. 番号なしで開いたときは今までどおり（3品・案内なし）', await p.evaluate(() => document.querySelectorAll('#grid .card').length === 3 && document.getElementById('animal').hidden)); await p.context().close();
  p = await open('s.html?i=X-T902');
  T('2. 料理が無い個体には出さない（物語はそのまま）', await p.evaluate(() => document.getElementById('dish-links').innerHTML === '' && /X-T902/.test(document.getElementById('main').innerText))); await p.context().close();
  p = await open('s.html?i=X-T901', { fail: true });
  T('2. 料理を読めなくても物語は見える', await p.evaluate(() => document.getElementById('dish-links').innerHTML === '' && /X-T901/.test(document.getElementById('main').innerText))); await p.context().close();
  p = await open('s.html?c=10000001&lang=zh-TW');
  t = await p.$eval('#dish-links', e => e.innerText);
  T('3. 混ぜた商品は、入っている頭の料理を出す（繁体字）', /這項商品/.test(t) && /架空の猪鍋/.test(t) && /i=X-T901/.test(await p.$eval('#dish-links .lnk', e => e.getAttribute('href'))), t); await p.context().close();
  p = await open('index.html');
  const life = await p.evaluate(() => { indLifeData = { ind: { label_id: 'X-T901', species: 'イノシシ' }, parts: [], packs: [], orders: [], custs: [], items: [], voices: [], ships: [], logs: [], members: [] }; indLifeRender(); const a = document.querySelector('#ind-life-body a[href^="s.html"]'); return a && a.getAttribute('href'); });
  T('6. 業務アプリの「個体の一生」から公開ページを開ける', life === 's.html?i=X-T901', life); await p.context().close();
  T('5. ページエラーなし', errors.length === 0, errors.join(' / '));
  await browser.close();
  let pass = 0; for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (!ok && got ? '  [' + got.slice(0, 400) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
