/* 袋のラベルの個体番号が、在庫の個体と違うときの注意書きと貼り替え
   （2026-12-26 沖「付け直しておいて。今あるのをスキャンした時に注意書き出るように」）

   精肉で個体を選び間違えると、袋には違う個体番号のラベルが貼られる。あとで在庫の個体（individual_id）だけを
   正しい個体へ付け替えると、袋に刷ってある番号＝ ident_code の頭（TGC-08-T539-RO の TGC-08-T539）と食い違う。
   その食い違いがそのまま「貼り替えがまだ」の印になる。表も列も足していない。

     labelMismatch(inv)        違っていれば {printed, right}、合っていれば null
     labelMmMark(inv)          一覧の行に付ける短い印（HTML）
     labelMmNotice(inv, use)   スキャンしたときの注意書き。閉じるまで消えない。use='kakou' は加工で使い切る袋（貼り替え不要）
     labelMmPrint(id)          正しい番号でラベルを刷る（刷っただけでは在庫の番号は変えない）
     labelMmDone(id)           貼り替えました → 在庫の番号（ident_code・lot_code）と加工記録を新しい番号にする。8桁のバーコードは変えない

   惣菜・小売ライン（deli-line.html）と店舗納品（outlet.html）でも labelMismatch / labelMmText だけを使う。 */

const LABEL_KANA = { 'ア': 'A', 'ウ': 'U', 'キ': 'KI', 'コ': 'KO', 'シ': 'SHI', 'タ': 'TA', 'ハ': 'HA' };   // 個体番号に使っているカナ
const labelMmShort = s => String(s || '').replace(/^TGC-\d{2}-/i, '');
const labelMmEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function labelMismatch(inv) {
  if (!inv) return null;
  // 袋に刷る形は「個体番号-部位」。旧ラベル（X-428-RO）・加工品・ロットは対象にしない
  const p = /^(TGC-(\d{2})-[A-Z]+(\d+))-/.exec(String(inv.ident_code || '').toUpperCase());
  const right = String(inv.individual_id || '');
  const a = right.toUpperCase().replace(/[^\x20-\x7e]/g, ch => LABEL_KANA[ch] || '?');
  const r = /^TGC-(\d{2})-[A-Z?]+(\d+)$/.exec(a);
  if (!p || !r || p[1] === a) return null;
  if (a.includes('?') && p[2] === r[1] && p[3] === r[2]) return null;   // 読み替え表に無いカナ。番号が同じなら同じ個体とみなす
  return { printed: p[1], right, rightAscii: a };
}
function labelMmText(inv) {
  const mm = labelMismatch(inv);
  return mm ? `ラベルの個体番号は「${labelMmShort(mm.printed)}」ですが、正しくは「${labelMmShort(mm.right)}」です` : '';
}
function labelMmMark(inv) {
  const mm = labelMismatch(inv);
  return mm ? `<span class="label-mm-mark" style="display:inline-block;margin-left:4px;padding:1px 6px;border-radius:4px;background:#b3261e;color:#fff;font-size:11px;font-weight:700;white-space:nowrap;">⚠ ラベル${labelMmEsc(labelMmShort(mm.printed))} → 正しくは${labelMmEsc(labelMmShort(mm.right))}</span>` : '';
}

/* ── 注意書き（業務アプリ） ── */
const labelMmList = new Map();   // 在庫id → { row, use, next, busy }
let labelMmBack = null;          // 読み取り欄。注意書きのボタンを押したあと、ここへ戻す
/* ハンディスキャナは文字のあとに Enter を送る。ボタンに残ったままだと、次の袋を読んだときに同じボタンがもう一度押され、
   番号はどこにも入らない。押したら必ず読み取り欄へ戻す */
function labelMmFocus() {
  try { if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#label-mm')) document.activeElement.blur(); } catch (e) {}
  if (labelMmBack && labelMmBack.isConnected && !labelMmBack.disabled && labelMmBack.offsetParent) labelMmBack.focus();
}
function labelMmNotice(inv, use) {
  if (!labelMismatch(inv)) return false;
  const el = document.activeElement;
  if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) labelMmBack = el;
  const old = labelMmList.get(String(inv.id));
  labelMmList.set(String(inv.id), Object.assign({ next: null }, old, { row: inv, use: use || '' }));
  labelMmRender();
  return true;
}
function labelMmClose() { labelMmFocus(); labelMmList.clear(); labelMmRender(); }
function labelMmRender() {
  let box = document.getElementById('label-mm');
  if (!labelMmList.size) { if (box) box.remove(); return; }
  if (!box) {
    box = document.createElement('div');
    box.id = 'label-mm'; box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:12px;z-index:9500;box-sizing:border-box;width:min(560px,calc(100vw - 24px));max-height:70vh;overflow:auto;'
      + 'background:#fff;color:#222;border:3px solid #b3261e;border-radius:10px;padding:12px 14px;box-shadow:0 8px 30px rgba(0,0,0,.35);font-size:14px;line-height:1.6;';
    document.body.appendChild(box);
  }
  const btn = (fn, id, text, main, busy) => `<button type="button" ${busy ? 'disabled' : ''} onclick="${fn}('${labelMmEsc(id)}')" style="min-height:44px;padding:8px 14px;border-radius:8px;border:1px solid #b3261e;font-size:14px;font-weight:700;cursor:pointer;${main ? 'background:#b3261e;color:#fff;' : 'background:#fff;color:#b3261e;'}">${text}</button>`;
  box.innerHTML = '<div style="font-weight:800;color:#b3261e;font-size:16px;">⚠ ラベルの個体番号が違います</div>'
    + [...labelMmList].reverse().map(([id, x]) => {
      const mm = labelMismatch(x.row); if (!mm) return '';
      const kg = parseFloat(x.row.weight != null ? x.row.weight : x.row.weight_kg) || 0;
      const head = `<div>この袋のラベルは <b>${labelMmEsc(labelMmShort(mm.printed))}</b>、正しくは <b style="font-size:18px;">${labelMmEsc(labelMmShort(mm.right))}</b> です。<br>
        <span style="color:#555;">${labelMmEsc(x.row.part_name || '')}${kg ? ' ' + kg.toFixed(2) + 'kg' : ''}・${labelMmEsc(x.row.ident_code)}${x.row.scan_code ? '（' + labelMmEsc(x.row.scan_code) + '）' : ''}</span></div>`;
      const body = x.use === 'kakou' ? `<div>加工に使い切る袋は、そのまま使えます。記録は ${labelMmEsc(labelMmShort(mm.right))} で付きます。</div>`
        : x.next ? `<div>新しいラベル <b>${labelMmEsc(x.next.ident)}</b> を刷りました。古いラベルをはがして貼ったら「貼り替えました」を押してください。</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">${btn('labelMmDone', id, x.busy ? '保存中…' : '貼り替えました', true, x.busy)}${btn('labelMmPrint', id, 'もう一度刷る', false, x.busy)}</div>`
        : `<div>お客さんに渡す前に、正しい番号のラベルを貼ってください。</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">${btn('labelMmPrint', id, x.busy ? '準備中…' : '🖨 正しいラベルを刷る', true, x.busy)}</div>`;
      return `<div class="label-mm-row" data-id="${labelMmEsc(id)}" style="border-top:1px solid #ddd;margin-top:8px;padding-top:8px;">${head}${body}</div>`;
    }).join('')
    + '<div style="text-align:right;margin-top:8px;"><button type="button" onclick="labelMmClose()" style="min-height:44px;padding:8px 16px;border-radius:8px;border:1px solid #999;background:#fff;color:#333;font-size:14px;cursor:pointer;">閉じる</button></div>';
}

/* ── 正しい番号でラベルを刷る ──
   ここでは在庫を変えない。刷れなかった・貼らなかったのに「直った」ことにすると、注意書きが二度と出なくなるため。 */
async function labelMmPrint(id) {
  id = String(id);
  const x = labelMmList.get(id);
  if (!x || x.busy) return;
  labelMmFocus();
  const ng = t => { playFeedbackSound(false); alert(t); };
  x.busy = true; labelMmRender();
  try {
    const row = (await sb('GET', 'inventory', null, `?id=eq.${encodeURIComponent(id)}&select=*`))[0];
    if (!row || row.deleted_at) { ng('この袋は在庫から消えています。ラベルは刷っていません。'); return; }
    x.row = Object.assign({}, x.row, row, { part_name: x.row.part_name || row.part_name });
    const mm = labelMismatch(row);
    if (!mm) { labelMmList.delete(id); toast('この袋は、もう正しい番号になっています'); return; }
    if (row.status !== '在庫' && row.status !== '引当済') { ng(`この袋はもう「${row.status}」です。ラベルは刷っていません。`); return; }
    if (!/^\d{8}$/.test(String(row.scan_code || ''))) { ng(`${row.ident_code} には8桁の番号が無いため、読めるラベルを刷れません。`); return; }
    const ind = (await sb('GET', 'individuals', null, `?label_id=eq.${encodeURIComponent(mm.right)}&deleted_at=is.null&select=*`))[0];
    if (!ind) { ng(`個体 ${mm.right} が台帳に見つからないため、ラベルを刷っていません。`); return; }
    if (!x.next) {
      // 正しい個体の空いている番号を取る。一度使った番号（消した番号も）は採り直さない
      const base = mm.rightAscii + '-' + (row.barcode_num || row.ident_code.slice(mm.printed.length + 1).replace(/-\d+$/, ''));
      const used = new Set((await sb('GET', 'inventory', null, `?ident_code=like.${encodeURIComponent(base + '*')}&select=ident_code`)).map(r => r.ident_code));
      labelMmList.forEach(o => { if (o.next) used.add(o.next.ident); });   // 刷って、まだ貼っていない分
      let ident = base; for (let n = 2; used.has(ident); n++) ident = base + '-' + n;
      x.next = { ident, lot: row.lot_code ? String(row.lot_code).replace(/^[^-]+/, labelMmShort(mm.rightAscii)) : row.lot_code };
    }
    const w = parseFloat(row.weight != null ? row.weight : row.weight_kg) || 0;
    const part = x.row.part_name || '', baseName = part.replace(/^骨付き /, '').replace(/ \[[^\]]*\]/g, '');
    const labelWeight = (/\[小売\]/.test(part) && PM_RETAIL_WEIGHTS[baseName]) ? PM_RETAIL_WEIGHTS[baseName] : w;
    pmPrintLabel(w, x.next.lot || '', x.next.ident, part, labelWeight, row.scan_code, row.grade || '並', row.processed_at || row.created_at, ind);
  } catch (e) { ng('ラベルを刷れませんでした（通信）。もう一度押してください。\n' + sbSafeMsg(e)); }
  finally { x.busy = false; labelMmRender(); }
}

/* ── 貼り替えました ── */
async function labelMmDone(id) {
  id = String(id);
  const x = labelMmList.get(id);
  if (!x || !x.next || x.busy) return;
  labelMmFocus();
  const from = x.row.ident_code, to = x.next.ident;
  x.busy = true; labelMmRender();
  try {
    const done = await sb('PATCH', 'inventory', { ident_code: to, lot_code: x.next.lot }, `?id=eq.${encodeURIComponent(id)}&ident_code=eq.${encodeURIComponent(from)}`);
    if (Array.isArray(done) && !done.length) throw new Error('この袋の番号が、ほかの画面で変わっています。画面を開き直してください');
  } catch (e) {
    x.busy = false;
    playFeedbackSound(false);
    if (/duplicate|unique|23505/i.test(String(e && e.message || e))) {
      x.next = null; labelMmRender();
      alert(`${to} は、ほかの袋に先に使われました。今のラベルは捨てて、もう一度「正しいラベルを刷る」を押してください。`);
    } else { labelMmRender(); alert('番号を保存できませんでした。もう一度「貼り替えました」を押してください。\n' + sbSafeMsg(e)); }
    return;
  }
  // 袋の番号で結んでいる記録も新しい番号へ。失敗しても個体とのつながり（individual_id）は残る
  const fail = [];
  const q = c => `?${c}=eq.${encodeURIComponent(from)}`;
  try { await sb('PATCH', 'processing_log', { child_ident_code: to }, q('child_ident_code')); await sb('PATCH', 'processing_log', { parent_ident_code: to }, q('parent_ident_code')); } catch (e) { fail.push('加工記録'); }
  try { await sb('PATCH', 'sale_event_items', { ident_code: to }, `?inventory_id=eq.${encodeURIComponent(id)}`); } catch (e) { fail.push('出店の持ち出し表'); }
  labelMmApply(id, from, to);
  labelMmList.delete(id); labelMmRender();
  playFeedbackSound(true);
  toast(`ラベルを貼り替えました: ${to}`);
  if (fail.length) alert(`袋の番号は ${to} になりましたが、${fail.join('・')}の番号を直せませんでした。\n「${from} → ${to}」を管理者に伝えてください。`);
}
/* 開いている画面が古い番号のまま登録しないように、手元の一覧も新しい番号にする */
function labelMmApply(id, from, to) {
  const up = (get, redraw) => {
    try {
      const hit = (get() || []).filter(r => r && (String(r.inventory_id || r.id || '') === id || (!r.id && r.ident_code === from)));
      hit.forEach(r => { r.ident_code = to; });
      if (hit.length) redraw();
    } catch (e) { console.warn('一覧の番号を直せませんでした', e); }
  };
  up(() => shipDirectItems, () => shipDirectRender());
  up(() => kkMaterials, () => kkRenderMaterials());
  up(() => evItems, () => evRenderItems());
  up(() => invData, () => renderInventory());
  up(() => pmCompletedParts, () => { if (pmIndividual) { pmUsedIdents.add(to); pmRenderCompleted(); } });
}
