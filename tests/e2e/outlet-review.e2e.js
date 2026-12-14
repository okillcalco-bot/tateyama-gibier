// 架空の売場・商品。カメラから先の処理を検証し、外部通信は全て遮断する。
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', { paths: [__dirname, '/opt/node22/lib'] }));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    page.setDefaultTimeout(4000);
    const moves = [], bags = [], dialogs = [];
    let fail = '';
    const jan = '4570203410017';
    page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
    await page.route(/^https?:/, route => {
      const req = route.request(), url = new URL(req.url());
      if (!url.pathname.includes('/rest/v1/')) return route.abort();
      const table = url.pathname.split('/').pop();
      const send = json => route.fulfill({ json });
      if (req.method() !== 'GET' && table === fail) return route.abort();
      if (req.method() === 'POST' && table === 'product_movements') moves.push(...req.postDataJSON());
      if (req.method() === 'PATCH' && table === 'inventory') {
        const filter = url.searchParams.get('id');
        bags.push(filter);
        return send(fail === 'emptyUpdate' ? [] : filter.slice(4,-1).split(',').map(id => ({id})));
      }
      if (req.method() !== 'GET') return send([]);
      if (table === 'retail_outlets') return send([{id:'shop',name:'架空の売場'}]);
      if (table === 'staff') return send([{name:'テスト担当'}]);
      if (table === 'products') return send([{id:'a',name:'テスト スライス2mm 300g',stock_qty:20}]);
      if (table === 'inventory') {
        const code = url.searchParams.get('scan_code').slice(3);
        return send([{id:'i'+code,scan_code:code,status:'在庫',process_type:'スライス肉（2mm）',weight_kg:0.3}]);
      }
      if (table === 'app_settings') return send([{value:{map:{a:jan}}}]);
      return send([]);
    });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../../outlet.html')).href);
    await page.evaluate(() => pick('架空の売場'));
    const open = async () => {
      await page.click('#btn-nohin');
      await page.selectOption('#f-staff','テスト担当');
    };
    await open();
    const qty = page.locator('.f-qty').first();
    const save = () => page.evaluate(() => saveForm());
    const read = async code => {
      await page.fill('#scan-in',code);
      await page.press('#scan-in','Enter');
      await page.evaluate(() => scanQueue);
    };
    await read('https://example.invalid/?c=10000001');
    await read('10000002');
    await read('10000003');
    await qty.fill('2');
    await save();
    assert.equal(moves.length,0,'スキャン数より少ない数量は確認に同意しても保存不可');
    await page.click('[data-remove-code="10000002"]');
    assert.equal(await qty.inputValue(),'2');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await save();
    assert.equal(moves[0].qty,2);
    assert.deepEqual(bags,['in.(i10000001,i10000003)']);
    assert.doesNotMatch(moves[0].note,/10000002/);
    await open();
    await page.evaluate(() => {
      window.ZXing = {DecodeHintType:{},BarcodeFormat:{},BrowserMultiFormatReader:class {
        decodeFromConstraints(c,v,fn){window.readCamera = code => fn({getText:()=>code});}
        reset(){}
      }};
    });
    await page.click('#scan-cam-btn');
    await page.evaluate(async code => { readCamera(code); await scanQueue; },jan);
    assert.ok(!(await qty.inputValue()),'袋モードではJANを加算しない');
    await page.click('#scan-cam-btn');
    await page.click('#scan-sku-btn');
    await page.evaluate(async code => { readCamera(code); readCamera(code); await scanQueue; },jan);
    assert.equal(await qty.inputValue(),'1');
    assert.match(await page.textContent('#scan-total'),/数量のみ.*1/);
    await save();
    assert.equal(bags.length,1);
    assert.equal(moves.length,2);
    assert.doesNotMatch(dialogs.at(-1),/出荷済/);
    for (const table of ['products','product_movements','inventory','emptyUpdate']) {
      await open();
      await read('10000004');
      const before = moves.length;
      fail = table;
      await save();
      assert.match(await page.textContent('#delivery-result'), table==='product_movements' ? /確認できません/ : /納品は記録済み/);
      assert.equal(await page.isDisabled('#f-save'),true);
      await save();
      assert.equal(moves.length, before + Number(table !== 'product_movements'));
      await page.reload();
      await page.evaluate(() => pick('架空の売場'));
      assert.equal(await page.isDisabled('#btn-nohin'),true);
      await page.click('#delivery-clear');
      fail = '';
    }
    console.log('OK: 390px / 除外・数量・カメラ・通信中断3段階・更新0件');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
