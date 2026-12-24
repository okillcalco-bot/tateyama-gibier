/* 小売の商品を「数だけ」で出したとき、在庫表の袋も古い順に同じ数だけ「出荷済」にする（2026-12-24 沖）
   納品や通販では商品の数だけを記録し、袋の番号は読まないことが多い。そのため在庫表には出した袋がずっと「在庫」で残り、
   12/24 の時点で店頭在庫 86袋に対して在庫表は 596袋になっていた。
   どの袋が出たかまでは分からないので、古いものから出たとみなす（QRの物語は、出荷済になっても変わらず開く） */
function retailBagQuery(name) {   // 商品名 → 在庫表の袋の探し方。袋の無い商品は null
  const n = String(name || '').trim(), e = encodeURIComponent, g = x => (parseInt(x, 10) / 1000);
  let m = n.match(/^イノシシ\s*(?:スライス|小間切れ)\s*([\d.]+)mm\s*(\d+)g$/);
  if (m) return `part_name=eq.${e(`スライス肉（${m[1]}mm）`)}&weight_kg=eq.${g(m[2])}&tier=eq.3`;
  m = n.match(/^イノシシ\s*ミンチ\s*(\d+)g$/);
  if (m) return `part_name=like.${e('ミンチ肉')}*&weight_kg=eq.${g(m[1])}&tier=eq.3`;
  m = n.match(/^イノシシ\s*(肩ロース|ロース|バラ|モモ)ブロック/);
  if (m) return `part_name=like.${e(m[1])}*${e('[小売]')}&tier=eq.2`;
  if (/^イノシシ\s/.test(n) || !n) return null;
  return `part_name=eq.${e(n)}&individual_code=like.TGC-DLB-*&tier=eq.3`;   // 惣菜・小売ラインで作った袋は、商品名をそのまま持っている
}
/* n袋を出荷済にする。except は、番号を読んで別に出荷済にする袋。返り値 = 出荷済にできた袋の数（在庫表に無ければ少ない） */
async function retailBagsOut(sb, name, n, except) {
  const q = retailBagQuery(name), skip = except || [];
  if (!q || !(n > 0)) return 0;
  const rows = await sb('GET', 'inventory', null, `?${q}&status=eq.${encodeURIComponent('在庫')}&deleted_at=is.null&select=id&order=processed_at.asc,id.asc&limit=${n + skip.length}`);
  const ids = rows.map(r => r.id).filter(id => !skip.includes(id)).slice(0, n);
  if (!ids.length) return 0;
  const r = await sb('PATCH', 'inventory', { status: '出荷済', updated_at: new Date().toISOString() }, `?id=in.(${ids.join(',')})&status=eq.${encodeURIComponent('在庫')}`);
  return r.length;
}
