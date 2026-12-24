// この肉の物語（s.html）の多言語（2026-12-01 沖「多言語対応にして。とりあえず英語と台湾語」）
//
//   ここで測ること（データはすべて架空）
//     1. ブラウザの言語で最初の言語が決まる（日本語→日本語／英語→English／中国語→繁體中文）。?lang= で上書きできる
//     2. 画面の言葉だけでなく、DBから来る値（獣種・性別・捕獲方法・部位・検査結果・スタンプ）も訳して出す
//     3. 人が書いた文章（感想・料理名・ニックネーム）は訳さずにそのまま出す
//     4. スタンプは訳して見せても、送る値は日本語のまま（集計を言語で割らない）
//     5. 切り替えボタンで言語が変わり、次に開いたときも同じ言語（端末に覚える）
//     6. 書きかけの感想は、言語を切り替えても消えない
//     7. 出店の一覧・お弁当のメニューの画面も訳す
//     8. スマホの幅で横にはみ出さない／切り替えボタンが押しやすい大きさ／ページエラーなし
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

const IND = {
  label: 'X-T901', species: 'イノシシ', sex: 'メス', weight_total: 26.3,
  capture_date: '2026/08/17', place: '館山市 架空', method: 'くくり罠',
  radiation_date: '2026/08/22', radiation_result: '検出下限値以下', processed_date: '2026/08/21', aging_days: 4
};
const PACK = {
  product: { name: '骨付き バラ [小売]', kg: 0.83, ident: 'TGC-08-X901-BA' },
  individual: IND,
  parts: [{ part: 'ロース', kg: 1.2 }, { part: 'スライス肉（2mm）', kg: 0.5 }, { part: 'ペットフード用（なし）', kg: 0.4 }],
  voices: [{ nickname: '架空の田中', rating: 5, dish: 'ぼたん鍋', comment: 'やわらかかった', stamps: ['うまい！'], at: '2026/08/25' }],
  voice_count: 1
};
const EVENT = {
  event: { venue: '架空マルシェ', date: '2026/12/06' },
  individuals: [{ label: 'X-T901', place: '南房総市 架空', species: 'シカ', sex: 'オス', capture_date: '2026/11/30', parts: ['モモ（ソト）'] }],
  lots: [{ name: 'ミンチ肉（粗挽き）', qty: 12, members: [{ label: 'X-T901', place: '館山市 架空' }] }]
};
const MENU = { menu: { title: '架空のお弁当', date: '2026/12/06' }, dishes: [{ name: 'ぼたん汁', count: 2, avg: 4.5, stamps: { 'くさみゼロ': 2 } }] };

async function open(query, opts) {
  const o = opts || {};
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const ctx = await browser.newContext({ locale: o.locale || 'en-US', viewport: { width: 390, height: 844 } });
  if (o.storage) await ctx.addInitScript(v => { try { localStorage.setItem('story_lang', v); } catch (e) {} }, o.storage);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = [];
  await page.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith('file:')) return r.continue();
    const m = u.match(/\/rest\/v1\/rpc\/(\w+)/);
    if (m) {
      let body = {}; try { body = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
      calls.push({ fn: m[1], body });
      const res = o.reply ? o.reply(m[1], body) : null;
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(res == null ? null : res) });
    }
    return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
  await page.goto('file://' + path.resolve(__dirname, '../../s.html') + query);
  await page.waitForTimeout(500);
  return { browser, ctx, page, errors, calls };
}
const packReply = (fn) => fn === 'story_get' ? PACK : fn === 'story_add_voice' ? { ok: true, voice_count: 2 } : null;

(async () => {
  const results = [];
  const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);

  // ── 1) 英語のブラウザで開く → English ──
  {
    const { browser, page, errors, calls } = await open('?c=10009901', { reply: packReply });
    const lang = await page.evaluate(() => document.documentElement.lang);
    const head = await page.$eval('header', el => el.innerText);
    const txt = await page.$eval('#main', el => el.innerText);
    T('1. 英語のブラウザなら最初から English（html lang=en）', lang === 'en' && /The Story of This Meat/.test(head), lang + ' / ' + head.replace(/\n/g, ' ').slice(0, 80));
    T('1. タイトルも英語', /The Story of This Meat/.test(await page.title()), await page.title());
    T('2. 獣種・性別・捕獲方法を訳す（Wild boar (female)・Snare trap）', /Wild boar \(female\)/.test(txt) && /Snare trap/.test(txt), '');
    T('2. 検査結果を訳す（Below the detection limit）', /Below the detection limit/.test(txt), '');
    T('2. 捕獲地は市名を訳し、地区名はそのまま（Tateyama City – 架空）', /Tateyama City – 架空/.test(txt), (txt.match(/Where caught.*$/m) || [''])[0]);
    T('2. 商品名「骨付き バラ [小売]」を Bone-in Belly [retail] に', /Bone-in Belly \[retail\]/.test(txt), (txt.split('\n')[0] || ''));
    T('2. 部位「スライス肉（2mm）」「ペットフード用（なし）」も訳す', /Sliced meat \(2mm\)/.test(txt) && /Pet food \(boneless\)/.test(txt), '');
    T('2. ねかせた日数（aged 4 days）', /aged 4 days/.test(txt), '');
    T('2. スタンプのボタンを訳して出す', /Delicious!/.test(txt) && /No gamey smell/.test(txt), '');
    T('3. 感想・料理名・ニックネームは訳さない', /やわらかかった/.test(txt) && /ぼたん鍋/.test(txt) && /架空の田中/.test(txt), '');
    T('2. 日本語の見出しが残っていない（獲れた場所・安全性の検査）', !/獲れた場所|安全性の検査|このお肉になった一頭/.test(txt), '');
    T('2. 購入の案内とフッターも英語', /Buy this meat/.test(await page.$eval('#shopH', el => el.textContent)) && /ALCO LLC/.test(await page.$eval('footer', el => el.textContent)), '');

    // 4) 送信: 英語で押したスタンプも、送る値は日本語
    await page.click('#stamps button[data-s="うまい！"]');
    await page.fill('#comment', 'Great taste');
    await page.click('#send'); await page.waitForTimeout(500);
    const sent = calls.find(c => c.fn === 'story_add_voice');
    T('4. 送るスタンプの値は日本語のまま（うまい！）', sent && JSON.stringify(sent.body.p_stamps) === '["うまい！"]', JSON.stringify(sent && sent.body.p_stamps));
    const msg = await page.$eval('#msg', el => el.textContent);
    T('4. お礼の文も英語（voice no. 2）', /Thank you\./.test(msg) && /voice no\. 2/.test(msg), msg);
    T('8. ページエラーなし(1)', errors.length === 0, errors.join(' / '));
    await browser.close();
  }

  // ── 5) 切り替えボタン → 繁體中文。次に開いても繁體中文 ──
  {
    const { browser, ctx, page, errors } = await open('?c=10009901', { reply: packReply });
    await page.fill('#comment', '書きかけの感想');
    await page.click('#langSw button[data-l="zh-TW"]'); await page.waitForTimeout(300);
    const txt = await page.$eval('#main', el => el.innerText);
    T('5. ボタンで繁體中文に切り替わる（這塊肉的故事・html lang=zh-TW）', /這塊肉的故事/.test(await page.$eval('header h1', el => el.textContent)) && (await page.evaluate(() => document.documentElement.lang)) === 'zh-TW', '');
    T('5. 獣種・捕獲方法・部位も繁體中文（山豬・套索陷阱・里肌肉）', /山豬/.test(txt) && /套索陷阱/.test(txt) && /里肌肉/.test(txt), '');
    T('5. 押したボタンが選択中の表示（aria-pressed=true）', await page.$eval('#langSw button[data-l="zh-TW"]', b => b.getAttribute('aria-pressed') === 'true' && b.classList.contains('on')), '');
    T('6. 書きかけの感想が切り替えで消えない', (await page.$eval('#comment', el => el.value)) === '書きかけの感想', await page.$eval('#comment', el => el.value));
    const page2 = await ctx.newPage();
    await page2.route('**/*', r => { const u = r.request().url(); if (u.startsWith('file:')) return r.continue(); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(/story_get/.test(u) ? PACK : null) }); });
    await page2.goto('file://' + path.resolve(__dirname, '../../s.html') + '?c=10009901'); await page2.waitForTimeout(500);
    T('5. 次に開いたときも繁體中文（端末に覚える）', /這塊肉的故事/.test(await page2.$eval('header h1', el => el.textContent)), '');
    T('8. ページエラーなし(5)', errors.length === 0, errors.join(' / '));
    await browser.close();
  }

  // ── 1) 日本語のブラウザは日本語のまま／中国語のブラウザは繁體中文／?lang= で上書き ──
  {
    const a = await open('?c=10009901', { reply: packReply, locale: 'ja-JP' });
    const ja = await a.page.$eval('#main', el => el.innerText);
    T('1. 日本語のブラウザは今までどおり日本語（獲れた場所・館山市 架空）', /獲れた場所/.test(ja) && /館山市 架空/.test(ja) && /骨付き バラ \[小売\]/.test(ja), '');
    await a.browser.close();
    const b = await open('?c=10009901', { reply: packReply, locale: 'zh-TW' });
    T('1. 中国語のブラウザは繁體中文', /這塊肉的故事/.test(await b.page.$eval('header h1', el => el.textContent)), '');
    await b.browser.close();
    const c = await open('?c=10009901&lang=ja', { reply: packReply, locale: 'en-US', storage: 'zh-TW' });
    T('1. ?lang=ja が端末の記憶とブラウザの言語より優先', /この肉の物語/.test(await c.page.$eval('header h1', el => el.textContent)), '');
    await c.browser.close();
  }

  // ── 7) 出店の一覧・メニュー ──
  {
    const { browser, page, errors } = await open('?e=00000000-0000-0000-0000-000000000001', { reply: fn => fn === 'story_get_event' ? EVENT : null });
    const txt = await page.$eval('#main', el => el.innerText);
    T("7. 出店の一覧も英語（Today's Gibier・Sika deer・Minamiboso City）", /Today's Gibier/.test(await page.$eval('header h1', el => el.textContent)) && /Sika deer \(male\)/.test(txt) && /Minamiboso City – 架空/.test(txt), '');
    T('7. 部位と小分け商品も訳す（Leg (outside round)・Ground meat (coarse)・12 pcs）', /Leg \(outside round\)/.test(txt) && /Ground meat \(coarse\)/.test(txt) && /12 pcs/.test(txt), '');
    T('8. ページエラーなし(7a)', errors.length === 0, errors.join(' / '));
    await browser.close();
  }
  {
    const { browser, page, errors, calls } = await open('?m=x01', { locale: 'zh-TW', reply: fn => fn === 'story_get_menu' ? MENU : fn === 'story_add_voice_menu' ? { ok: true } : null });
    const txt = await page.$eval('#main', el => el.innerText);
    T('7. メニューの画面も繁體中文（野味料理的感想）、料理名はそのまま', /野味料理的感想/.test(await page.$eval('header h1', el => el.textContent)) && /ぼたん汁/.test(txt) && /完全沒有腥味×2/.test(txt), txt.slice(0, 80));
    await page.click('#mstamps-0 button[data-s="くさみゼロ"]'); await page.click('#send'); await page.waitForTimeout(400);
    const sent = calls.find(c => c.fn === 'story_add_voice_menu');
    T('4. メニューでも送るスタンプは日本語のまま', sent && JSON.stringify(sent.body.p_stamps) === '["くさみゼロ"]', JSON.stringify(sent && sent.body));
    T('8. ページエラーなし(7b)', errors.length === 0, errors.join(' / '));
    await browser.close();
  }

  // ── 8) スマホの幅・ボタンの大きさ（3言語とも） ──
  {
    const { browser, page, errors } = await open('?c=10009901', { reply: packReply });
    for (const l of ['ja', 'en', 'zh-TW']) {
      await page.click(`#langSw button[data-l="${l}"]`); await page.waitForTimeout(250);
      const over = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
      T(`8. スマホの幅で横にはみ出さない（${l}）`, over === 0, over);
    }
    const h = await page.$$eval('#langSw button', bs => bs.map(b => Math.round(b.getBoundingClientRect().height)));
    T('8. 切り替えボタンは高さ40px以上（押しやすい）', h.every(x => x >= 40), JSON.stringify(h));
    T('8. ページエラーなし(8)', errors.length === 0, errors.join(' / '));
    await browser.close();
  }

  let pass = 0;
  for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (got && !ok ? '  [' + got.slice(0, 200) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
