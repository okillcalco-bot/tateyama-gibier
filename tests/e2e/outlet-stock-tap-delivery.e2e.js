// 道の駅の在庫の数字を押したとき、納品が「数の打ち替え」で済まされないようにする（2026-12-31 沖「納品で引かれてないのが気になる」）
//   実測（12月）: 店の在庫を増やした記録は、納品 18件・90袋、数字の打ち替え（棚卸調整）14件・85袋。打ち替えではセンター在庫が引かれない。
//   1. 店の数字を押すと「納品で持ってきた／数え直した」を先に選ぶ（prompt は出ない）
//   2. 納品を選ぶ → 納品の画面が開き、その商品に数が入る。記録すると 納品 とセンター在庫の減りが両方入る
//   3. 数え直しで増えるときは、納品ではないかをもう一度聞く。減るとき・納品でないときは今までどおり棚卸調整だけ
//   4. やめる・Esc・空欄・小数では何も記録しない
//   5. センターの数字は今までどおり prompt で直す
//   6. 業務トップの表も同じ。店頭在庫は1000行を超えても最後まで読む
//   7. スマホ幅（390px）で、はみ出さず、ボタンは44px以上
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
  const open = async (file, moves) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_access_v1', 'ok'); sessionStorage.setItem('tg_role_v1', 'admin'); localStorage.setItem('tg_staff_key', 'TESTKEY'); } catch (e) {} });
    const page = await ctx.newPage(); const st = { w: [], dlg: [], err: [], stock: 20, answer: '18' };
    page.on('pageerror', e => st.err.push(e.message));
    page.on('dialog', d => { st.dlg.push(d.type()); d.type() === 'prompt' ? d.accept(st.answer) : d.accept(); });
    await page.route('**/*', rt => {
      const q = rt.request(), url = decodeURIComponent(q.url()), m = q.method();
      if (url.startsWith('file:')) return rt.continue();
      if (!/\/rest\/v1\//.test(url)) return rt.fulfill({ status: 200, contentType: 'text/plain', body: '' });
      const J = x => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
      const t = url.match(/v1\/([\w/]+)/)[1];
      if (m !== 'GET') { const b = q.postDataJSON(); if (/^(product_movements|products)$/.test(t)) st.w.push({ m, t, b }); if (t === 'products' && b.stock_qty != null) st.stock = b.stock_qty; return J(Array.isArray(b) ? b : [b]); }
      if (t === 'retail_outlets') return J([{ id: 'o1', name: 'テスト道の駅', delivery_notes: '裏口から' }]);
      if (t === 'products') return J([{ id: 'p1', name: '架空みそ 250g', unit: '袋', stock_qty: st.stock, price: 1000 }, { id: 'p2', name: '架空ジャーキー 50g', unit: '袋', stock_qty: 9, price: 800 }]);
      if (t === 'staff') return J([{ name: '架空 太郎' }]);
      if (t === 'product_movements' && /destination=not\.is\.null/.test(url)) { const o = +(url.match(/offset=(\d+)/) || [0, 0])[1]; return J(moves.slice(o, o + 1000)); }
      return J([]);
    });
    await page.goto('file://' + path.resolve(__dirname, '../../' + file)); await page.waitForTimeout(700);
    return { ctx, page, st };
  };
  const mv = (qty, type = '納品') => ({ product_id: 'p1', movement_type: type, qty, destination: 'テスト道の駅' });

  // ── 道の駅ページ ──
  {
    const { ctx, page, st } = await open('outlet.html', [mv(5)]);
    await page.evaluate(() => pick('テスト道の駅')); await page.waitForTimeout(400);
    const tap = async () => { await page.click('#stock-body tr:first-child td:nth-child(2)'); await page.waitForSelector('#osa'); };
    await tap();
    T('1. 店の数字 → 「納品で持ってきた／数え直した」。prompt は出ない', await page.isVisible('[data-a=deliver]') && await page.isVisible('[data-a=count]') && !st.dlg.length, st.dlg.join());
    const g = await page.evaluate(() => { const d = document.querySelector('#osa [role=dialog]').getBoundingClientRect(); return { l: d.left, r: d.right, h: [...document.querySelectorAll('#osa button')].map(b => b.getBoundingClientRect().height), sw: document.documentElement.scrollWidth }; });
    T('7. 390px ではみ出さない・ボタン44px以上', g.l >= 0 && g.r <= 390 && g.sw <= 390 && g.h.every(h => h >= 44), JSON.stringify(g));
    if (process.env.SHOT) { await page.screenshot({ path: process.env.SHOT + '/ask.png' }); }
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    T('4. Esc で閉じて何も記録しない', !(await page.$('#osa')) && !st.w.length, st.w.length);
    await tap(); await page.click('[data-a=deliver]');
    await page.click('[data-a=ok]'); const e1 = await page.textContent('#osa-e');
    await page.fill('#osa-n', '1.5'); await page.click('[data-a=ok]'); const e2 = await page.textContent('#osa-e');
    T('4. 空欄・小数では進まない', /1以上/.test(e1) && /1以上/.test(e2) && !st.w.length, e1 + e2);
    await page.fill('#osa-n', '3'); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
    const f = await page.evaluate(() => ({ t: document.getElementById('form-title').textContent, v: document.querySelector('.f-qty[data-pid=p1]').value, o: document.querySelector('.f-qty[data-pid=p2]').value }));
    T('2. 納品の画面が開き、その商品だけ数が入る（まだ記録しない）', /テスト道の駅 へ納品/.test(f.t) && f.v === '3' && f.o === '' && !st.w.length, JSON.stringify(f));
    await page.selectOption('#f-staff', '架空 太郎'); await page.click('#f-save'); await page.waitForTimeout(700);
    const mvw = st.w.filter(x => x.t === 'product_movements').flatMap(x => x.b);
    T('2. 納品3袋と、センター 20→17 が記録される（棚卸調整は無い）', mvw.length === 1 && mvw[0].movement_type === '納品' && mvw[0].qty === 3 && mvw[0].destination === 'テスト道の駅' && st.stock === 17, JSON.stringify(st.w));
    const res = await page.textContent('#delivery-result');
    T('2. 記録のあと、センターから引いた数を画面に出す', /センターの在庫から引きました: 架空みそ 250g 20 → 17/.test(res), res);

    st.w.length = 0; await tap(); await page.click('[data-a=count]'); await page.fill('#osa-n', '12'); await page.click('[data-a=ok]');
    T('3. 数え直しで増える → 納品ではないかを聞く（まだ記録しない）', await page.isVisible('[data-a=more-deliver]') && !st.w.length);
    if (process.env.SHOT) { await page.screenshot({ path: process.env.SHOT + '/more.png' }); }
    await page.click('[data-a=more-deliver]'); await page.waitForTimeout(400);
    T('3. 「納品した分」→ 増えた7袋で納品の画面', await page.inputValue('.f-qty[data-pid=p1]') === '7' && !st.w.length);
    await page.evaluate(() => closeForm());
    await tap(); await page.click('[data-a=count]'); await page.fill('#osa-n', '6'); await page.click('[data-a=ok]'); await page.click('[data-a=more-count]'); await page.waitForTimeout(300);
    T('3. 「納品ではない」→ 棚卸調整 +1 だけ。センターは変えない', st.w.length === 1 && st.w[0].b.movement_type === '棚卸調整' && st.w[0].b.qty === 1 && st.w[0].b.destination === 'テスト道の駅', JSON.stringify(st.w));
    st.w.length = 0; await tap(); await page.click('[data-a=count]'); await page.fill('#osa-n', '2'); await page.click('[data-a=ok]'); await page.waitForTimeout(300);
    T('3. 減るときは聞かずに棚卸調整 -3', st.w.length === 1 && st.w[0].b.qty === -3, JSON.stringify(st.w));
    const top = await page.evaluate(() => { const a = document.getElementById('btn-nohin').getBoundingClientRect(), b = document.getElementById('notes-card').getBoundingClientRect(); return a.bottom <= b.top; });
    T('納品ボタンは店を選んだ直後のいちばん上', top);
    if (process.env.SHOT) { await page.evaluate(() => document.querySelectorAll('.toast').forEach(x => x.remove())); await page.screenshot({ path: process.env.SHOT + '/page.png', fullPage: true }); }
    st.w.length = 0; st.dlg.length = 0; await page.evaluate(() => pick('__center__')); await page.waitForTimeout(300);
    await page.click('#stock-body tr:first-child td:nth-child(2)'); await page.waitForTimeout(400);
    T('5. センターは今までどおり prompt で直す（17→18）', st.dlg.includes('prompt') && st.stock === 18, st.dlg + ' ' + st.stock);
    T('道の駅ページ: ページエラーなし', !st.err.length, st.err.join(' | '));
    await ctx.close();
  }
  // ── 業務トップ ──
  {
    const { ctx, page, st } = await open('index.html', Array.from({ length: 1205 }, () => mv(1)));
    await page.evaluate(() => loadOutletStock()); await page.waitForTimeout(400);
    const n = await page.evaluate(() => outletStockMap['p1|テスト道の駅']);
    T('6. 店頭在庫は1000行を超えても全件を足す（1205）', n === 1205, n);
    st.dlg.length = 0; st.w.length = 0;
    await page.evaluate(() => { outletStockEdit('p1', 'テスト道の駅'); }); await page.waitForSelector('#osa');
    await page.click('[data-a=deliver]'); await page.fill('#osa-n', '4'); await page.click('[data-a=ok]'); await page.waitForTimeout(400);
    const f = await page.evaluate(() => ({ t: document.getElementById('outletMoveTitle').textContent, d: document.getElementById('outletMoveModal').style.display, o: document.getElementById('om-outlet').value, v: document.querySelector('.om-qty[data-pid=p1]').value }));
    T('6. 業務トップも納品の画面へ（店と数が入る・prompt なし）', /納品を記録/.test(f.t) && f.d === 'block' && f.o === 'テスト道の駅' && f.v === '4' && !st.dlg.length && !st.w.length, JSON.stringify(f));
    await page.selectOption('#om-staff', '架空 太郎'); await page.evaluate(() => outletMoveSave()); await page.waitForTimeout(600);
    T('6. 記録すると 納品4袋・センター 20→16', st.w.some(x => x.t === 'product_movements' && x.b[0] && x.b[0].movement_type === '納品' && x.b[0].qty === 4) && st.stock === 16, JSON.stringify(st.w));
    T('業務トップ: ページエラーなし', !st.err.length, st.err.join(' | '));
    await ctx.close();
  }
  await browser.close();
  let pass = 0; results.forEach(([n, ok, g]) => { console.log((ok ? '✅' : '❌') + ' ' + n + (ok ? '' : '  → ' + g)); if (ok) pass++; });
  console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
})();
