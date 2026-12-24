// node tests/e2e/field-voice.e2e.js
// CHROME=/path/to/chromium を指定すれば、同じスクリプトで端末幅の検査も行う。
// 全件架空。外部APIや本番アプリには接続しない。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const root = path.resolve(__dirname, '../..');
const script = fs.readFileSync(path.join(root, 'field-voice.js'), 'utf8');
const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const row = {event_id: 'evt_' + 'a'.repeat(32), revision: 1, date: '2024-02-29',
  purpose: 'hunting', individual_id: null, observation_count: 0, state: 'recorded'};
const held = {...row, event_id:'evt_' + 'b'.repeat(32), purpose:'survey', state:'held',
  observation_count: 3, individual_id:'TGC-99-シ987'};
const response = body => ({ok: true, json: async () => body});

class Element {
  constructor() { this.style = {}; this.handlers = {}; this.children = []; this.text = ''; }
  addEventListener(name, callback) { this.handlers[name] = callback; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  set textContent(t) { this.children=[]; this.text=t; }
  get textContent() { return this.text + this.children.map(node => node.textContent).join(' '); }
}

function ui() {
  const el = Object.fromEntries(['panel-fieldVoice','fv-status','fv-refresh','fv-held','fv-list']
    .map(id => [id, new Element()]));
  const s = {el, active:false, admin:true, logged:true, key:'test-key', calls:[],
    data: async () => response([row, held]), document:new Element(), window:new Element()};
  el['panel-fieldVoice'].classList = {contains: value => value === 'active' && s.active};
  s.document.getElementById = id => el[id];
  s.document.createElement = () => new Element();
  const env = {
    document:s.document, window:s.window, AbortController, setTimeout, clearTimeout,
    isAdminRole:() => s.admin, isLoggedIn:() => s.logged, staffKeyGet:() => s.key,
    SB_URL:'https://example.invalid', SB_KEY:'public-test',
    fetch:async (url,options) => {s.calls.push({url,options}); return s.data();},
    MutationObserver:class {
      constructor(fn) {s.notify = fn;}
      observe(panel) { assert.equal(panel,el['panel-fieldVoice']); }
    }
  };
  vm.runInNewContext(script,env);
  s.open = async () => {s.active=true; await s.notify();};
  s.refresh = el['fv-refresh'].handlers.click;
  s.status = () => el['fv-status'].textContent;
  s.list = () => el['fv-list'].textContent;
  return s;
}

test('基幹の台帳に管理者タブ、一覧、JSの入口がある', () => {
  assert.match(page,/data-tab="fieldVoice"/);
  assert.match(page,/const adminTabs = \{[^}]*fieldVoice:/);
  for(const id of ['panel-fieldVoice','fv-status','fv-refresh','fv-held','fv-list']) {
    assert.equal(page.split('id="'+id+'"').length,2);
  }
  assert.match(page,/src="field-voice\.js\?v=1"/);
});

test('非表示、未ログイン、管理者以外、スタッフキー未設定時は通信しない', async () => {
  const s = ui();
  assert.equal(s.calls.length,0);
  s.logged=false; await s.open();
  s.logged=true; s.admin=false; await s.open();
  s.admin=true; s.key=''; await s.open();
  assert.match(s.status(),/スタッフキー/);
  assert.equal(s.calls.length,0);
});

test('照会はスタッフキー付きのPOSTのみ。要確認の絞込で再取得しない', async () => {
  const s=ui(); await s.open();
  const {url,options}=s.calls[0];
  assert.equal(url,'https://example.invalid/rest/v1/rpc/staff_field_voice_list');
  assert.equal(options.method,'POST');
  assert.equal(options.cache,'no-store');
  assert.equal(options.redirect,'error');
  assert.deepEqual(JSON.parse(options.body), {p_staff_key:'test-key',p_limit:50});
  assert.match(s.status(),/受信 2件.*要確認 1件/);
  assert.match(s.list(),/狩猟.*受信済み.*生物記録 0件.*生物調査.*要確認.*生物記録 3件.*TGC-99-シ987/);
  s.el['fv-held'].checked=true; s.el['fv-held'].handlers.change();
  assert.doesNotMatch(s.list(),/狩猟/);
  assert.match(s.list(),/要確認/);
  assert.equal(s.calls.length,1);
});

test('訂正は最新の版を表示し、空配列と失敗を区別する',async () => {
  const s=ui(); s.data=()=>response([{...row,revision:2,state:'corrected'}]);
  await s.open();
  assert.match(s.list(),/訂正受信.*版 2/);
  s.data=()=>response([]); await s.refresh();
  assert.match(s.status(),/まだ報告/);
  s.data=()=>({ok:false,body:'private-key'}); await s.refresh();
  assert.match(s.status(),/確認できません/);
  assert.doesNotMatch(s.status(),/private-key/);
});

test('重複、漏出しうる未定義の項目、未検証ID、不正日時、過多件数は表示しない',async () => {
  const s=ui(); await s.open();
  for (const data of [[row,row],[{...row,shots:[]}],[{...row,site:'private'}],[{...row,individual_id:'<script>'}],
    [{...row,observation_count:-1}],[{...row,date:'2023-02-29'}],[{...row,state:'__proto__'}],
    [{...row,event_id:'bad'}],Array(51).fill(row),{},null]) {
    s.data=()=>response(data); await s.refresh();
    assert.match(s.status(),/確認できません/); assert.equal(s.list(),'');
  }
});

test('離脱・非表示で結果を消し、古い要求の遅延応答は使わない',async () => {
  const s=ui(); await s.open();
  let finish;
  s.data=()=>new Promise(resolve=>{finish=resolve;});
  const first=s.refresh();
  s.active=false; await s.notify();
  assert.equal(s.calls.at(-1).options.signal.aborted,true);
  s.data=()=>response([held]); await s.open();
  finish(response([row])); await first;
  assert.match(s.list(),/要確認/); assert.doesNotMatch(s.list(),/狩猟/);
  s.document.hidden=true; await s.document.handlers.visibilitychange();
  assert.equal(s.list(),''); assert.equal(s.status(),'');
});

test('通信中に権限が変わったら結果を破棄する',async () => {
  const s=ui(); s.data=()=>{s.admin=false;return response([row]);};
  await s.open();
  assert.equal(s.list(),'');
});

test('端末幅320pxと1280pxでの見切れ検査', {skip:!process.env.CHROME}, async () => {
  const {chromium}=require('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROME});
  try {
    const p=await browser.newPage({serviceWorkers:'block'});
    await p.route('**/*',async r=>{
      const uri=new URL(r.request().url());
      if (r.request().method() === 'OPTIONS') {
        return r.fulfill({status:204,headers:{
          'Access-Control-Allow-Origin':'https://example.invalid',
          'Access-Control-Allow-Methods':'GET,POST,OPTIONS',
          'Access-Control-Allow-Headers':r.request().headers()['access-control-request-headers']||'content-type'
        }});
      }
      if(uri.origin==='https://example.invalid' && uri.pathname==='/index.html')
        return r.fulfill({body:page,contentType:'text/html'});
      if(uri.origin==='https://example.invalid' && uri.pathname==='/field-voice.js')
        return r.fulfill({body:script,contentType:'application/javascript'});
      if(uri.pathname==='/rest/v1/rpc/staff_field_voice_list')
        return r.fulfill({json:[row,held],headers:{'Access-Control-Allow-Origin':'*'}});
      if(uri.pathname.startsWith('/rest/v1/'))
        return r.fulfill({json:[],headers:{'Access-Control-Allow-Origin':'*'}});
      return r.abort();
    });
    await p.addInitScript(()=>{
      sessionStorage.setItem('tg_access_v1','ok');
      sessionStorage.setItem('tg_role_v1','admin');
      sessionStorage.setItem('tg_staff_key','test-key');
    });
    await p.goto('https://example.invalid/index.html');
    await p.locator('[data-tab="fieldVoice"]').click();
    await p.waitForSelector('#fv-list li',{timeout:5000});
    for(const width of [320,1280]) {
      await p.setViewportSize({width,height:780});
      assert.ok(await p.locator('#panel-fieldVoice').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
  } finally { await browser.close(); }
});
