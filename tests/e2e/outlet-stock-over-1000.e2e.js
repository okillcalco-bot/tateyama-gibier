// 道の駅の店頭在庫: 出入りの記録が1,000件を超えても、数がずれないこと（2026-12-25）
//
//   きっかけ: 1回の応答は最大1,000行で切れる。店頭在庫は出入りの全件の足し算なのに limit=3000 と書いて1回しか
//   読んでいなかった。2026-12-24 時点で897行・月に約115行ふえており、1月中に黙って数がずれるところだった。
//
//   ここで測ること（納品先・商品は架空。応答は本番と同じく1,000行で切る）
//     1. 2,300件の納品・販売を最後まで読み、在庫数が正しい
//     2. ちょうど1,000件のときも正しい（次のページが空で止まる）
//     3. 途中のページで失敗したら、途中までの数を出さずに「読み込めませんでした」と出す
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const out = []; const ck = (n, c, e) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' — ' + e));
  const run = async (total, failAt) => {
    const ctx = await b.newContext(); const p = await ctx.newPage(); let gets = 0;
    // 奇数番目=納品3、偶数番目=販売1（最後のほうの行にも両方がある）
    const rows = Array.from({ length: total }, (_, i) => ({ product_id: 'p1', movement_type: i % 2 ? '店頭販売' : '納品', qty: i % 2 ? 1 : 3, destination: '架空道の駅' }));
    await p.route('**/*', rt => {
      const url = decodeURIComponent(rt.request().url()); if (url.startsWith('file:')) return rt.continue();
      const J = (x, s) => rt.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(x) });
      if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
      if (/\/retail_outlets/.test(url)) return J([{ id: 'o1', name: '架空道の駅', delivery_notes: '' }]);
      if (/\/products/.test(url)) return J([{ id: 'p1', name: '架空ジャーキー', unit: '袋', stock_qty: 5, price: 800 }]);
      if (/\/product_movements/.test(url) && /destination=not\.is\.null/.test(url)) { gets++;
        const off = Number((url.match(/offset=(\d+)/) || [])[1] || 0), lim = Math.min(1000, Number((url.match(/limit=(\d+)/) || [])[1] || 1000));
        if (failAt != null && off >= failAt) return J({ message: 'x' }, 503);
        return J(rows.slice(off, off + lim)); }
      return J([]);
    });
    await p.goto('file://' + path.resolve(__dirname, '../../outlet.html')); await p.waitForTimeout(900);
    const r = await p.evaluate(() => ({ v: stockMap['p1|架空道の駅'], a: (document.querySelector('#chips [role=alert]') || {}).innerText || '' }));
    await ctx.close(); return { ...r, gets, want: rows.reduce((s, x) => s + (x.movement_type === '納品' ? x.qty : -x.qty), 0) };
  };
  const a = await run(2300); ck('1. 2,300件でも在庫数が正しい', a.v === a.want, JSON.stringify(a)); ck('1. 3回に分けて読む', a.gets === 3, a.gets);
  const c = await run(1000); ck('2. ちょうど1,000件でも正しい', c.v === c.want, JSON.stringify(c));
  const d = await run(2300, 1000); ck('3. 途中で失敗したら、途中までの数を出さず失敗と出す', d.v == null && /読み込めませんでした/.test(d.a), JSON.stringify(d));
  await b.close(); console.log(out.join('\n')); const f = out.filter(x => x.startsWith('FAIL')).length; console.log(`\n${out.length - f}/${out.length} passed`); process.exit(f ? 1 : 0);
})();
