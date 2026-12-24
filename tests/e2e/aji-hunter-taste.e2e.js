// 1頭ごとの味の記録（aji.html・捕獲者向け／地元新聞から入る・2026-12-10 沖。名前は出さない＝B案）
//   データはすべて架空。
//   1. 声が届いた個体だけを集め、捕獲日の新しい順にカードで出す（声の無い個体・メニューの声は出さない）
//   2. 捕獲した月ごと・体重ごとに声の数・星の平均・よく押されたひとことを出す
//   3. 声が少ないうちは「傾向とは言えない」と正直に書く
//   4. 個体番号で探せる（t9・Ｔ９０１・TGC-08-T901 を同じに扱う／数字だけは注意を出す／見つからないと出す）
//   5. 捕獲者名・承認したスタッフ名がページのどこにも出ない（関数が誤って返しても表示しない）
//   6. 読み込み失敗は画面に出す
//   7. スマホ幅で横にはみ出さない、新聞から来た人向けの説明がある
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');

const SECRET_HUNTER = '架空猟友太郎', SECRET_STAFF = '架空職員花子';
const VOICES = [
  { individual_label: 'TGC-08-T901', nickname: 'たべる人', rating: 5, moderated_by: SECRET_STAFF },
  { individual_label: 'TGC-08-T901', nickname: 'もう一人', rating: 3, moderated_by: SECRET_STAFF },
  { individual_label: 'TGC-08-M902', nickname: 'ぼたん', rating: 4, moderated_by: SECRET_STAFF },
  { individual_label: null, nickname: 'お弁当の人', rating: 5, product: '🍱 ジビエ弁当', moderated_by: SECRET_STAFF },
];
const STORIES = {
  'TGC-08-T901': { individual_label: 'TGC-08-T901', hunter_name: SECRET_HUNTER,
    individual: { label: 'TGC-08-T901', species: 'イノシシ', sex: 'メス', weight_total: 32.5, capture_date: '2026/11/03', place: '館山市 架空地区', method: '箱罠', aging_days: 4, hunter_public: true, hunter_name: SECRET_HUNTER },
    parts: [{ part: 'ロース', kg: 1.2 }, { part: 'モモ', kg: 2.3 }],
    voices: [{ nickname: 'たべる人', rating: 5, dish: '架空のぼたん鍋', comment: 'くさみが全然なかった', stamps: ['くさみゼロ', 'うまい！'], at: '2026/11/20' },
             { nickname: 'もう一人', rating: 3, dish: '焼肉', comment: '', stamps: ['うまい！'], at: '2026/11/22' }] },
  'TGC-08-M902': { individual_label: 'TGC-08-M902',
    individual: { label: 'TGC-08-M902', species: 'イノシシ', sex: 'オス', weight_total: 65, capture_date: '2026/07/15', place: '南房総市 架空', method: 'くくり罠' },
    parts: [], voices: [{ nickname: 'ぼたん', rating: 4, dish: '架空のカレー', comment: '脂が甘い', stamps: ['また食べたい'], at: '2026/08/01' }] },
  'TGC-08-T903': { individual_label: 'TGC-08-T903',
    individual: { label: 'TGC-08-T903', species: 'イノシシ', sex: 'オス', weight_total: 18, capture_date: '2026/12/01', place: '館山市 架空' },
    parts: [{ part: 'バラ', kg: 0.8 }], voices: [] },
};

const results = [];
const T = (n, ok, got) => results.push([n, ok, got == null ? '' : String(got)]);

async function open(browser, opt = {}) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const calls = [];
  await page.route('**/*', async r => {
    const u = r.request().url();
    if (u.startsWith('file:')) return r.continue();
    const J = b => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    const body = JSON.parse(r.request().postData() || '{}');
    if (/rpc\/staff_voices_list/.test(u)) { calls.push(['list', body]); return opt.fail ? r.fulfill({ status: 500, body: 'x' }) : J(VOICES); }
    if (/rpc\/story_get_individual/.test(u)) { calls.push(['story', body.p_label]); return J(STORIES[body.p_label] || null); }
    return J([]);
  });
  await page.goto('file://' + path.resolve(__dirname, '../../aji.html') + (opt.qs || ''));
  await page.waitForTimeout(900);
  return { ctx, page, errors, calls };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  {
    const { ctx, page, errors, calls } = await open(browser);
    T('   公開済みだけを読む', calls.some(([k, b]) => k === 'list' && b.p_status === 'published'), JSON.stringify(calls[0]));
    const cards = await page.$$eval('#list article .no', es => es.map(e => e.textContent));
    T('1. 声が届いた個体だけ・捕獲日の新しい順', cards.join(',') === 'T901,M902', cards.join(','));
    const honest = await page.$eval('#honest', e => e.textContent);
    T('3. 少ないうちは正直に書く（2頭・3件）', /2頭・3件/.test(honest) && /傾向/.test(honest), honest);
    const months = await page.$$eval('#months tr', trs => trs.map(t => t.textContent.replace(/\s+/g, '')));
    const nov = months.find(m => m.startsWith('11月')), jul = months.find(m => m.startsWith('7月'));
    T('2. 11月は声2件・平均4.0・うまい！(2)', /2/.test(nov) && /4\.0/.test(nov) && /うまい！\(2\)/.test(nov), nov);
    T('2. 7月は1件・4.0', /^7月夏1/.test(jul) && /4\.0/.test(jul), jul);
    T('2. 月は4月始まりで12か月', months.length === 12 && months[0].startsWith('4月'), months.length);
    const sizes = await page.$$eval('#sizes tr', trs => trs.map(t => t.textContent.replace(/\s+/g, '')));
    T('2. 体重ごと（20〜40kg 2件／60kg〜 1件）', /^20〜40kg2/.test(sizes[1]) && /^60kg〜1/.test(sizes[3]), sizes.join(' | '));
    const card = await page.$eval('#list article', e => e.textContent);
    T('   カードに性別・体重・捕獲日・場所・パック数', /メス/.test(card) && /32.5kg/.test(card) && /2026\/11\/03/.test(card) && /館山市 架空地区/.test(card) && /精肉 2パック・3.5kg/.test(card), card.slice(0, 200));
    T('   物語ページへのリンク', await page.$eval('#list article a.more', a => a.getAttribute('href')) === 's.html?i=TGC-08-T901');
    const lead = await page.textContent('body');
    T('7. 新聞から来た人向けの説明がある', /新聞をご覧になった方へ/.test(lead) && /個体番号/.test(lead), '');
    // 探す
    const find = async v => { await page.fill('#find-no', v); await page.click('#find-form button'); await page.waitForTimeout(300); return page.$eval('#find-result', e => e.textContent); };
    let r = await find('Ｔ９０１');
    T('4. 全角 Ｔ９０１ で見つかる', /T901/.test(r) && /くさみが全然なかった/.test(r), r.slice(0, 80));
    r = await find('tgc-08-t901');
    T('4. TGC-08-T901 形式でも見つかる', /T901/.test(r), r.slice(0, 40));
    r = await find('T903');
    T('4. 声がまだない個体は「まだ届いていません」', /T903/.test(r) && /まだこの1頭の声は届いていません/.test(r), r.slice(0, 120));
    r = await find('901');
    T('4. 数字だけは T/M を入れるよう注意', /T か M/.test(r), r);
    r = await find('T999');
    T('4. 見つからないと出す', /見つかりませんでした/.test(r), r);
    const html = await page.content();
    T('5. 捕獲者名・スタッフ名がどこにも出ない', !html.includes(SECRET_HUNTER) && !html.includes(SECRET_STAFF), '');
    T('5. メニューの声は1頭の一覧に混ざらない', !html.includes('お弁当の人'), '');
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    T('7. スマホ幅(375)で横にはみ出さない', sw <= 375, sw);
    const btn = await page.$eval('#find-form button', b => b.getBoundingClientRect().height);
    T('   「見る」ボタンは押しやすい高さ', btn >= 44, btn);
    T('   画面エラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, { qs: '?no=M902' });
    const r = await page.$eval('#find-result', e => e.textContent);
    T('4. ?no=M902 で開くとその1頭を表示（記事の個別リンク用）', /M902/.test(r) && /脂が甘い/.test(r), r.slice(0, 60));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, { fail: true });
    const st = await page.$eval('#status', e => e.textContent);
    T('6. 読み込み失敗は画面に出す', /読み込めませんでした/.test(st), st);
    await ctx.close();
  }
  await browser.close();
  let fail = 0;
  for (const [n, ok, got] of results) { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  → ' + got}`); if (!ok) fail++; }
  console.log(`\n${results.length - fail}/${results.length} passed`);
  process.exit(fail ? 1 : 0);
})();
