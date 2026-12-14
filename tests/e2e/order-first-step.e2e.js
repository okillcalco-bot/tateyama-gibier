// 架空の4注文。実データ・実ネットワーク・状態変更は不要。
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(require.resolve('playwright', {paths:[__dirname, '/opt/node22/lib']}));
const local = file => pathToFileURL(path.resolve(__dirname,'../..',file)).href;
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME || '/opt/pw-browsers/chromium'});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    page.setDefaultTimeout(5000);
    const orders=['受注','確認済','発送済','受注'].map((status,i)=>({
      id:'f'+i,order_code:'TEST-'+i,customer_name:'架空食堂',status,total_amount:1500,order_items:[],items:[]
    }));
    const writes=[];
    await page.addInitScript(()=>localStorage.setItem('tg_staff_key','TEST_ONLY'));
    await page.route(/^https?:/,route=>{
      const r=route.request(), url=new URL(r.url());
      if(!url.pathname.includes('/rest/v1/')) return route.abort();
      if(!url.pathname.includes('/rpc/') && r.method()!=='GET') writes.push(r.method());
      const json=url.pathname.endsWith('/orders') ? orders :
        url.pathname.endsWith('/order_link_review_states') ? [{order_id:'f3',review_state:'needs_review'}] : [];
      return route.fulfill({json});
    });
    await page.goto(local('index.html'));
    const links=await page.locator('.header-nav a[href^="order-admin.html"],a.tab-btn[href^="order-admin.html"]').evaluateAll(as=>as.filter(a=>a.textContent.includes('受発注管理')).map(a=>a.getAttribute('href')));
    assert.deepEqual(links,['order-admin.html#shipping','order-admin.html#shipping']);
    await page.goto(local('order-admin.html')+'#shipping');
    await page.waitForSelector('#tab-shipping.active .ship-card');
    const cards=page.locator('#shippingList .ship-card');
    assert.equal(await cards.count(),3);
    const card=i=>cards.filter({hasText:'TEST-'+i});
    assert.match(await card(0).innerText(),/注文内容を確認/);
    assert.match(await card(1).innerText(),/出荷処理/);
    assert.match(await card(1).locator('details.ship-exception').textContent(),/手動で発送済に変更/);   // 例外として畳んで残す
    assert.match(await card(3).innerText(),/要確認/);
    assert.doesNotMatch(await card(3).innerText(),/確認済にする|発送済に変更/);
    assert.equal(await card(2).count(),0);
    await card(0).getByRole('button',{name:'注文内容を確認'}).click();
    assert.match(await page.locator('#odTitle').innerText(),/TEST-0/);
    assert.deepEqual(writes,[]);
    await page.goto(local('order.html'));
    const display=await page.evaluate(rows=>{
      activeOrders=rows; histOrders=rows;
      renderActiveOrders();renderHistory();
      return {text:document.querySelector('#myactive').textContent,
        amounts:[...document.querySelectorAll('#hist-rows .htotal')].map(el=>el.textContent)};
    },orders.slice(0,3).map(o=>o.status==='発送済'?{...o,shipments:[{shipment_date:'2026-12-14'}]}:o));   // 確定の根拠＝出荷の記録
    assert.doesNotMatch(display.text,/重さ・金額が決まりました/);
    assert.match(display.text,/確定後に/);
    assert.match(display.text,/発送しました/);
    assert.deepEqual(display.amounts.map(t=>t.includes('概算')),[true,true,false]);
    console.log('OK: 業務入口 → 未発送 → 詳細、要確認、取引先の概算と発送済');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
