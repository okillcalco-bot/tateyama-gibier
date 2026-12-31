/* 道の駅の在庫の数字をタップしたとき、先に「納品で持ってきた」か「数え直した」かを選んでもらう（2026-12-31 沖）。
   以前は数字を直接打ち替えられたので、納品した袋を「0 → 15」と入れると、センター在庫から引かれないまま残った。
   outlet.html と index.html で共通。戻り値: null（やめた）／{ kind:'納品', qty }／{ kind:'数え直し', next }
   画面を閉じるまで何も記録しない（記録は呼んだ側） */
function outletStockAsk(o) {
  return new Promise(resolve => {
    const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const back = document.activeElement;
    const wrap = document.createElement('div');
    wrap.id = 'osa';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:14px;';
    const B = 'display:block;width:100%;min-height:56px;padding:12px;margin-top:10px;border-radius:10px;font-family:inherit;font-weight:700;font-size:17px;line-height:1.5;cursor:pointer;text-align:left;';
    const MAIN = B + 'background:#8d6a1d;color:#fff;border:2px solid #8d6a1d;', SUB = B + 'background:#fff;color:#23271c;border:2px solid #b9bfa9;';
    const SMALL = 'display:block;font-weight:400;font-size:13px;';
    const box = html => {
      wrap.innerHTML = `<div role="dialog" aria-modal="true" aria-label="${E(o.product)} の在庫" style="width:100%;max-width:420px;max-height:92vh;overflow:auto;background:#fff;color:#23271c;border-radius:12px;padding:16px;font-size:15px;line-height:1.7;">
        <div style="font-weight:700;font-size:16px;">${E(o.product)}</div>
        <div>${E(o.outlet)}　今の記録 <strong>${E(o.cur)}</strong>　／　センター <strong>${E(o.center)}</strong></div>${html}
        <button type="button" data-a="cancel" style="display:block;width:100%;min-height:48px;margin-top:10px;border:0;background:none;color:#626854;font-family:inherit;font-size:15px;cursor:pointer;">やめる</button></div>`;
    };
    const $ = s => wrap.querySelector(s);
    const done = v => { document.removeEventListener('keydown', key); wrap.remove(); try { back && back.focus && back.focus(); } catch (_) {} resolve(v); };
    const key = e => { if (e.key === 'Escape') done(null); };
    let kind = null, next = 0;
    const start = () => {
      box(`<div style="margin-top:10px;font-weight:700;">どちらですか？</div>
        <button type="button" data-a="deliver" style="${MAIN}">🚚 納品で持ってきた<span style="${SMALL}">センターの在庫から引かれます</span></button>
        <button type="button" data-a="count" style="${SUB}">🔢 店の袋を数え直した<span style="${SMALL}">店の数だけ直します（センターは変わりません）</span></button>`);
      $('[data-a=deliver]').focus();
    };
    const ask = k => {
      kind = k;
      box(`<label for="osa-n" style="display:block;margin-top:10px;font-size:15px;font-weight:700;color:#23271c;">${k === '納品' ? '何袋 持ってきましたか？' : '今、店に何袋ありますか？'}</label>
        <input id="osa-n" type="number" inputmode="numeric" min="0" step="1" style="width:100%;box-sizing:border-box;padding:12px;margin-top:4px;font-size:22px;text-align:right;border:2px solid #b9bfa9;border-radius:8px;background:#fff;color:#23271c;">
        <div id="osa-e" role="alert" style="color:#b93d3d;font-weight:700;"></div>
        <button type="button" data-a="ok" style="${MAIN}text-align:center;">${k === '納品' ? '納品の画面へ進む' : 'この数に直す'}</button>`);
      $('#osa-n').focus();
    };
    const ok = () => {
      const raw = $('#osa-n').value.trim(), n = Number(raw);
      if (raw === '' || !Number.isInteger(n) || n < (kind === '納品' ? 1 : 0)) { $('#osa-e').textContent = (kind === '納品' ? '1' : '0') + '以上の数を入れてください'; $('#osa-n').focus(); return; }
      if (kind === '納品') return done({ kind, qty: n });
      if (n === o.cur) return done(null);
      if (n < o.cur) return done({ kind, next: n });
      next = n;   // 店の袋が増えるのは、ふつうは納品したとき。もう一度だけ確かめる
      box(`<div style="margin-top:10px;font-weight:700;">店の袋が ${n - o.cur}袋 増えます。納品した分ではありませんか？</div>
        <button type="button" data-a="more-deliver" style="${MAIN}">🚚 納品した分（${n - o.cur}袋）<span style="${SMALL}">センターの在庫から引かれます</span></button>
        <button type="button" data-a="more-count" style="${SUB}">🔢 納品ではない（前の数が間違い）<span style="${SMALL}">センターは変わりません</span></button>`);
      $('[data-a=more-deliver]').focus();
    };
    wrap.addEventListener('click', e => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      ({ cancel: () => done(null), deliver: () => ask('納品'), count: () => ask('数え直し'), ok,
         'more-deliver': () => done({ kind: '納品', qty: next - o.cur }), 'more-count': () => done({ kind: '数え直し', next }) })[b.dataset.a]();
    });
    wrap.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'osa-n') { e.preventDefault(); ok(); } });
    document.addEventListener('keydown', key);
    document.body.appendChild(wrap);
    start();
  });
}
