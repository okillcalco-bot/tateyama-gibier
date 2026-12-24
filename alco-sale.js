/* TGC（館山ジビエセンター）からアルコへ、原料の肉を売った記録（2026-12-24 沖）
     「アルコ商品は肉もアルコに売ってから、その売り上げがアルコに入る形にして。アルコの価格はスタートメンバーで」
   惣菜・小売ライン（deli-line.html）で、アルコの商品に原料の袋をあけたときに自動で記録する。
   形はふつうの出荷（index.html の recordDirectShipment）と同じ: orders（発送済）→ order_items（在庫とつなぐ）→ shipments。
   注文番号は1日1枚 DIR-日付-ALCO。その日の注文にもう書類（請求書など）が出ていたら、足さずに -2 を作る */
const ALCO_BUYER = 'アルコ', ALCO_RANK = 'startmember';

/* ── 単価（index.html と同じもの。変えるときは両方。tests/e2e/deli-line.e2e.js が一致を見張る） ── */
function directShipPartBase(name) { return (name || '').replace(/\s*（[^（）]*）\s*$/, '').trim(); }
// 空白の有無だけ違う部位名（在庫「骨付き モモ」⇔ 価格マスタ「骨付きモモ」）を同じとみなす
const directShipPartKey = name => directShipPartBase(name).replace(/[\s　]+/g, '');
// 取引先ごとの単価（customer_prices）。あればランク別の価格マスタより優先する（2026-12-03 鹿島興産の枝肉1,200円）
function directShipCustomerPrice(cpList, item) {
  if (!cpList || !cpList.length) return null;
  const species = item.species || '';
  const hit = cpList.find(c => (c.species || '') === species && c.part_name === item.part_name)
    || cpList.find(c => (c.species || '') === species && directShipPartKey(c.part_name) === directShipPartKey(item.part_name));
  return hit && hit.unit_price != null ? Number(hit.unit_price) : null;
}
// 骨付き（骨付きロース・骨付き モモ（全体）・ロース骨付 など）は、元の部位の単価から1kgあたり300円引く（2026-12-04 沖）。
// 例: スタンダードのロース並 3,800円 → 骨付きロース 3,500円。価格ランク・肉ランクは元の部位と同じに引く
const BONE_IN_DISCOUNT = 300;
function directShipBoneBase(name) {
  const n = String(name || '');
  if (!/骨付/.test(n)) return null;
  const base = n.replace(/骨付き?/g, '').replace(/[\s　]+/g, ' ').trim();
  return base || null;
}
function directShipPrice(pmList, rank, item, cpList) {
  const cp = directShipCustomerPrice(cpList, item);
  if (cp != null) return cp;
  const boneBase = directShipBoneBase(item.part_name);
  if (boneBase) {
    const bp = directShipPriceFromMaster(pmList, rank, Object.assign({}, item, { part_name: boneBase }));
    return bp != null ? Math.max(0, bp - BONE_IN_DISCOUNT) : null;
  }
  return directShipPriceFromMaster(pmList, rank, item);
}
function directShipPriceFromMaster(pmList, rank, item) {
  const species = item.species || '';
  const grade = item.grade || '並';
  const exact = pmList.find(p => p.species === species && p.part_name === item.part_name && (p.grade || '並') === grade);
  const base = directShipPartBase(item.part_name);
  const byBase = exact || pmList.find(p => p.species === species && p.part_name === base && (p.grade || '並') === grade);
  // 価格マスタ側に（）付きの名前（ハツ（心臓）・タン（舌）・マメ（腎臓））があっても、在庫の「ハツ」等と一致させる
  const pm = byBase || pmList.find(p => p.species === species && p.part_name === base)
    || pmList.find(p => p.species === species && directShipPartBase(p.part_name) === base && (p.grade || '並') === grade)
    || pmList.find(p => p.species === species && directShipPartBase(p.part_name) === base)
    || pmList.find(p => p.species === species && directShipPartKey(p.part_name) === directShipPartKey(base) && (p.grade || '並') === grade)
    || pmList.find(p => p.species === species && directShipPartKey(p.part_name) === directShipPartKey(base));
  if (!pm) return null;
  return pm['price_' + rank] ?? pm.price_standard ?? null;
}
/* ── ここから売った記録 ── */
function alcoUnitPrice(pmList, inv) {   // 「バラ [小売]」「ロース [上]」のように部位名に印が付いているものは、印を外して引く
  return directShipPrice(pmList, ALCO_RANK, Object.assign({}, inv, { part_name: String(inv.part_name || '').replace(/\s*\[[^\]]*\]/g, '').trim() }), []);
}
function alcoErr(t) { const e = new Error(t); e.plain = true; return e; }
async function alcoOrderTotal(sb, orderId) {
  const all = await sb('GET', 'order_items', null, `?order_id=eq.${orderId}&select=subtotal`);
  const total = all.reduce((s, r) => s + (Number(r.subtotal) || 0), 0);
  await sb('PATCH', 'orders', { total_amount: total, updated_at: new Date().toISOString() }, `?id=eq.${orderId}`);
  return total;
}
async function alcoOrderToday(sb, op) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, base = `DIR-${day.replace(/-/g, '')}-ALCO`;
  for (let i = 1; i <= 30; i++) {
    const code = i === 1 ? base : `${base}-${i}`;
    const find = async () => (await sb('GET', 'orders', null, `?order_code=eq.${code}&select=id,status,order_code`))[0];
    let o = await find();
    if (o) {
      if (o.status !== '発送済') continue;
      const [x, y] = await Promise.all([sb('GET', 'documents', null, `?order_id=eq.${o.id}&select=id&limit=1`), sb('GET', 'document_orders', null, `?order_id=eq.${o.id}&select=id&limit=1`)]);
      if (x.length || y.length) continue;   // 書類を出したあとの注文には足さない
    } else {
      const cust = await sb('POST', 'rpc/staff_lookup_customer_id', { p_name: ALCO_BUYER });
      if (!cust || typeof cust !== 'string') throw alcoErr(`取引先「${ALCO_BUYER}」が顧客台帳に見つからないので、肉を売った記録をつけられません。事務所へ知らせてください`);
      try {
        o = (await sb('POST', 'orders', { order_code: code, customer_id: cust, customer_name: ALCO_BUYER, delivery_name: ALCO_BUYER, order_date: day, delivery_date: day, status: '発送済',
          channel: '直販（注文なし）', price_rank: ALCO_RANK, total_amount: 0, notes: `ロカで使う原料（惣菜・小売ラインから自動）${op ? ' / 担当:' + op : ''}` }))[0];
      } catch (e) { if (!(e.http && /23505|duplicate/i.test(e.message))) throw e; o = await find(); if (!o) throw e; }   // ほかの端末が先に作った
      o.cust = cust;
    }
    const s = await sb('GET', 'shipments', null, `?order_id=eq.${o.id}&select=id&limit=1`);
    if (!s.length) await sb('POST', 'shipments', Object.assign({ order_id: o.id, shipment_date: day, status: '出荷済', notes: 'ロカで使う原料（自社内・送料なし）' }, o.cust ? { customer_id: o.cust } : {}));
    return { id: o.id, code };
  }
  throw alcoErr('今日のアルコ向けの注文番号が足りません。事務所へ知らせてください');
}
/* 原料の袋を売った記録をつける。返り値 { orderId, code, rows:[{ id, kg, unit, yen }] }。途中で失敗したら、つけた分を取り消してから投げる */
async function alcoSaleAdd(sb, mats, pmList, op) {
  const o = await alcoOrderToday(sb, op);
  const rows = mats.map(m => { const kg = parseFloat(m.weight_kg != null ? m.weight_kg : m.weight) || 0, unit = alcoUnitPrice(pmList, m); return { id: m.id, m, kg, unit, yen: unit == null ? null : Math.round(kg * unit) }; });
  try {
    const has = await sb('GET', 'order_items', null, `?order_id=eq.${o.id}&inventory_id=in.(${rows.map(r => r.id).join(',')})&select=inventory_id`);
    const add = rows.filter(r => !has.some(h => h.inventory_id === r.id));
    if (add.length) await sb('POST', 'order_items', add.map(r => ({ order_id: o.id, inventory_id: r.id, part_name: r.m.part_name || '-', species: r.m.species || null, weight: r.kg, weight_kg: r.kg,
      grade_snapshot: r.m.grade || null, unit_price: r.unit, amount: r.yen, subtotal: r.yen, price_rank_applied: r.unit == null ? null : ALCO_RANK,
      price_source: r.unit == null ? '単価なし（スタートメンバーの単価が未登録）' : 'price_master', pick_method: 'scan' })));
    await alcoOrderTotal(sb, o.id);
  } catch (e) { await alcoSaleVoid(sb, o.id, rows.map(r => r.id), o.code); throw e; }
  return { orderId: o.id, code: o.code, rows };
}
/* 売った記録を取り消す（行は消さず0円にして、在庫とのつながりを外す） */
async function alcoSaleVoid(sb, orderId, ids, code) {
  try {
    await sb('PATCH', 'order_items', { weight: 0, weight_kg: 0, amount: 0, subtotal: 0, inventory_id: null, price_source: '取り消し（惣菜・小売ラインで原料を在庫に戻した）' }, `?order_id=eq.${orderId}&inventory_id=in.(${ids.join(',')})`);
    await alcoOrderTotal(sb, orderId);
  } catch (e) { throw alcoErr(`アルコへ売った記録（${code}）を取り消せませんでした。原料は使わずに、この番号を事務所へ知らせてください`); }
}
/* この袋は、もうアルコへ売ってあるか（出荷登録で先に売った袋も含む） */
async function alcoSoldFind(sb, inv) {
  const it = await sb('GET', 'order_items', null, `?inventory_id=eq.${inv.id}&select=order_id,subtotal`);
  for (const r of it) {
    const o = (await sb('GET', 'orders', null, `?id=eq.${r.order_id}&select=customer_name,status,order_code`))[0];
    if (o && o.customer_name === ALCO_BUYER && o.status !== 'キャンセル') return { orderId: r.order_id, code: o.order_code, yen: r.subtotal == null ? null : Number(r.subtotal) };
  }
  return null;
}
