// 捕獲票: 1頭登録したら、次の1頭に前の個体の値が残らない（2026-12-25）
//   体長の欄が「登録後に空にする」一覧から漏れていて、前の個体の体長が次の個体にそのまま保存されていた。
//   欄を足したときに同じ漏れが起きないよう、画面の入力欄を全部埋めてから登録し、残ったものを数える。
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith('file:')) return r.continue();
    if (/cdn|jsdelivr/.test(u)) return r.fulfill({ contentType: 'application/javascript', body: 'window.JsBarcode=function(){};' });
    return r.fulfill({ contentType: 'application/json', body: '[]' });
  });
  await p.goto('file://' + path.resolve(__dirname, '../../capture-form.html'));
  await p.waitForTimeout(800);
  const out = []; const ck = (n, c, e) => out.push((c ? 'PASS ' : 'FAIL ') + n + (c || e === undefined ? '' : ' — ' + JSON.stringify(e)));

  // 日付・時刻（今を入れ直す）、検索の欄、写真で測るときのメジャーの長さは、残ってよい
  const KEEP = ['captureDate', 'captureTime', 'editSearchDate', 'editSearchNum', 'oazaSearch', 'blFile', 'blKnownCm'];
  const filled = await p.evaluate(keep => {
    const ids = [];
    document.querySelectorAll('input[id],textarea[id],select[id]').forEach(e => {
      if (keep.includes(e.id) || ['file', 'hidden', 'button', 'date'].includes(e.type)) return;
      if (e.type === 'checkbox') e.checked = true;
      else if (e.type === 'time') e.value = '03:33';
      else if (e.type === 'number') e.value = '60';
      else if (e.tagName === 'SELECT') { const o = document.createElement('option'); o.value = o.textContent = '前の個体'; e.appendChild(o); e.value = '前の個体'; }
      else e.value = '前の個体';
      ids.push(e.id);
    });
    toggleStomach('稲・米');
    mapState.marker = { lat: 34.9, lng: 139.8 }; capMapStatus();
    resetForm();
    return ids;
  }, KEEP);
  await p.waitForTimeout(200);
  ck('体長・体重・わな番号・餌・胃のメモの欄を埋めて試している', ['bodyLength', 'weight', 'trapNumber', 'baitType', 'stomachNote'].every(x => filled.includes(x)), filled);
  const left = await p.evaluate(ids => ids.filter(id => { const e = document.getElementById(id); return e.type === 'checkbox' ? e.checked : /前の個体|^60$|^03:33$/.test(e.value); }), filled);
  ck('登録したあと、前の個体の値が残る欄は無い', left.length === 0, left);
  ck('胃の内容の選択も消える', await p.evaluate(() => getStomachContents() === null && !document.querySelector('#stomachChips .active')));
  ck('地図の印も消える（前の個体の緯度経度が入らない）', await p.evaluate(() => mapState.marker === null));
  const pos = await p.evaluate(async () => {
    const at = async (lat, lng) => { await _onPickupPosition({ coords: { latitude: lat, longitude: lng } }); const m = mapState.marker; mapState.marker = null; return m; };
    return { center: await at(34.9543, 139.8638), field: await at(CENTER.lat + 0.03, CENTER.lng) };
  });
  ck('センター（実際に受入で記録された位置）で押した現在地は、捕獲地点として残さない', pos.center === null, pos);
  ck('山で押した現在地は、これまでどおり残す', !!pos.field && pos.field.lat > 0, pos);
  ck('体長の欄に、どこからどこまで測るかが書いてある', /鼻先から尾の付け根/.test(await p.$eval('#bodyLength', e => e.closest('.form-row').innerText)));
  const w = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ck('スマホ幅で横にはみ出さない', w <= 0, w);
  ck('JSエラーなし', errs.length === 0, errs);
  console.log(out.join('\n')); await b.close();
  process.exit(out.some(x => x.startsWith('FAIL')) ? 1 : 0);
})();
