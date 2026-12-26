/* 送り状の画面（ヤマト・佐川）。データの並びは waybill-core.js。
   2026-12-26 沖「クロネコヤマトと佐川急便の送り状を出せるようにして欲しい」。
   - 出荷待ちの注文と、最近の出荷の記録を並べて、まとめて（1件だけでも）データを出す
   - 住所・電話は、注文に書かれたお届け先 → 顧客台帳 の順で入る。ここで直しても台帳は変わらない
   - 足りない・長すぎる・印刷できない文字があるときは出さずに、どの行の何が足りないかを出す */
const WB = { rows: [], days: 3, note: '', loading: false, single: null, seq: 0 };
const WB_BILL = 'wb_yamato_bill', WB_DONE = 'wb_done_v1';
const wbGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const wbSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
const wbDone = () => { try { return JSON.parse(wbGet(WB_DONE) || '{}') || {}; } catch (e) { return {}; } };
const wbCarrier = s => /佐川/.test(s || '') ? '佐川' : /ヤマト|クロネコ/.test(s || '') ? 'ヤマト' : '';
const wbTime = s => { const t = String(s || '').replace(/[〜～]/g, '-'); if (!t || t === '0000') return ''; const m = { '午前中': '0812', '14-16時': '1416', '16-18時': '1618', '18-20時': '1820', '19-21時': '1921' }; return m[t] || t; };

function wbRowFrom(o, s) {   // o=注文（顧客台帳つき） s=出荷の記録（無ければ null）
  const c = o.customers || {}, today = ymdLocal(new Date()), day = s && s.shipment_date > today ? s.shipment_date : today, notes = (s && s.notes) || '';
  // 注文にお届け先が書かれていれば、それを使う（贈り物など、台帳の住所と違うことがある）。混ぜない
  const own = !!String(o.delivery_address || '').trim(), gift = own && o.delivery_name && c.name && o.delivery_name !== c.name;   // gift=台帳と別の人あて。電話を台帳から補わない
  return { key: s ? 's' + s.id : 'o' + o.id, code: o.order_code || '', sub: s ? `${s.shipment_date.slice(5).replace('-', '/')} 出荷ずみの記録` : '出荷待ち',
    name: own ? (o.delivery_name || o.customer_name || c.name || '') : (c.name || o.delivery_name || o.customer_name || ''), honorific: gift ? '様' : (c.honorific || '様'),
    postal: own ? (o.delivery_postal || '') : '', address: own ? o.delivery_address : (c.address || ''), building: own ? (o.delivery_building || '') : (c.building || ''), phone: own ? (o.delivery_phone || (gift ? '' : c.phone) || '') : (c.phone || o.delivery_phone || ''),
    carrier: wbCarrier(s ? s.carrier : o.carrier) || wbCarrier((c.default_carriers || [])[0]) || 'ヤマト', temp: s && s.is_cool === false ? '常温' : '冷凍', pay: /着払/.test(notes) ? '着払い' : '元払い',
    count: (s && s.package_count) || 1, shipDate: day, deliveryDate: o.delivery_date && String(o.delivery_date).slice(0, 10) >= day ? String(o.delivery_date).slice(0, 10) : '', time: wbTime(o.delivery_time_zone), item: '冷凍ジビエ肉' };
}
const WB_OSEL = 'id,order_code,status,customer_id,customer_name,carrier,delivery_date,delivery_time_zone,delivery_postal,delivery_address,delivery_building,delivery_name,delivery_phone,channel,customers(name,address,building,phone,honorific,default_carriers)';

async function waybillOpenBatch(only) {
  WB.single = only || null; WB.rows = []; WB.note = ''; WB.loading = true; const seq = ++WB.seq;
  wbShell(); wbRender();
  const key = await staffKeyEnsure();   // 顧客台帳（住所・電話）はスタッフキーが無いと読めない
  if (seq !== WB.seq) return;
  try {
    let skipHand = 0, skipNo = 0;
    if (only && only.row) WB.rows = [only.row];
    else if (only && only.orderId) {
      const os = await sb('GET', 'orders', null, `?id=eq.${encodeURIComponent(only.orderId)}&select=${WB_OSEL}`), ss = await sb('GET', 'shipments', null, `?order_id=eq.${encodeURIComponent(only.orderId)}&select=id,shipment_date,carrier,is_cool,package_count,notes&order=shipment_date.desc&limit=1`);
      WB.rows = os.map(o => wbRowFrom(o, ss[0] || null));
      if (!os.length) WB.note = 'この注文が見つかりませんでした';
    } else {
      const since = ymdLocal(new Date(Date.now() - (WB.days - 1) * 86400000));
      const [os, ss] = await Promise.all([
        sb('GET', 'orders', null, `?status=in.(受注,確認済)&select=${WB_OSEL}&order=delivery_date.asc.nullslast,created_at.asc&limit=200`),
        sb('GET', 'shipments', null, `?shipment_date=gte.${since}&select=id,order_id,shipment_date,carrier,is_cool,package_count,notes,orders(${WB_OSEL})&order=shipment_date.desc,created_at.desc&limit=300`)]);
      const A = os.map(o => wbRowFrom(o, null)), B = [];
      ss.forEach(s => {
        if (!s.orders || s.orders.status === 'キャンセル') return;
        if (!wbCarrier(s.carrier)) { skipHand++; return; }
        if (/\d{4}-?\d{4}-?\d{4}/.test(s.notes || '')) { skipNo++; return; }
        B.push(wbRowFrom(s.orders, s));
      });
      WB.rows = [...A, ...B];
      WB.note = [skipNo ? `送り状番号がもう入っている ${skipNo}件` : '', skipHand ? `取りに来た・持って行った ${skipHand}件` : ''].filter(Boolean).join('、');
      if (WB.note) WB.note += ' は出していません';
    }
    const done = wbDone();
    WB.rows.forEach(r => { r.done = done[r.key] || null; r.sel = !!WB.single || !r.done; });
    if (seq !== WB.seq) return;
    WB.failed = ''; WB.noKey = !key && WB.rows.some(r => !r.address);
  } catch (e) { if (seq !== WB.seq) return; WB.failed = sbSafeMsg(e); }
  WB.loading = false; wbRender();
}
function waybillOpenFromOrder(orderId) { waybillOpenBatch({ orderId }); }
function waybillOpenFromCustomer(id) {
  const c = customersRegData.find(x => String(x.id) === String(id)); if (!c) return;
  const r = wbRowFrom({ id: 'c' + c.id, order_code: c.code || '', customers: c }, null); r.sub = '顧客台帳から'; waybillOpenBatch({ row: r });
}
function wbClose() { const m = document.getElementById('waybillModal'); if (m) m.style.display = 'none'; WB.seq++; }
function wbShell() {
  let m = document.getElementById('waybillModal');
  if (!m) {
    m = document.createElement('div'); m.id = 'waybillModal';
    m.style.cssText = 'display:none;position:fixed;inset:0;z-index:600;background:rgba(0,0,0,.7);overflow-y:auto;';
    m.innerHTML = '<div id="wb-box" style="max-width:860px;margin:20px auto 60px;background:var(--surface);border-radius:var(--radius);border:1px solid var(--gold2);padding:18px 16px;"></div>';
    document.body.appendChild(m);
  }
  m.style.display = 'block';
}
const wbCheck = r => WaybillCore.build(r.carrier, r, orgInfo, { yamatoBill: wbGet(WB_BILL) });
const wbOpt = (list, v) => list.map(([a, b]) => `<option value="${esc2(a)}"${a === v ? ' selected' : ''}>${esc2(b)}</option>`).join('');
function wbRowHtml(r, i) {
  const chk = wbCheck(r), errs = chk.errors.filter(e => !/^ヤマトの請求先コード/.test(e));   // 請求先コードは下の欄で1回だけ言う
  const F = (k, label, extra) => `<div class="form-group" style="margin:0;${extra || ''}"><label>${label}</label><input class="form-input" data-wb="${k}" value="${esc2(r[k])}" onchange="wbEdit(${i},'${k}',this.value)"></div>`;
  const S = (k, label, list) => `<div class="form-group" style="margin:0;"><label>${label}</label><select class="form-input" data-wb="${k}" style="min-width:92px;" onchange="wbEdit(${i},'${k}',this.value)">${wbOpt(list, r[k])}</select></div>`;
  return `<div class="wb-row" data-key="${esc2(r.key)}" style="border:1px solid ${errs.length ? 'rgba(200,80,80,.5)' : 'var(--border)'};border-radius:var(--radius);padding:10px 12px;margin-bottom:8px;background:var(--surface2);">
    <label style="display:flex;gap:10px;align-items:flex-start;cursor:pointer;"><input type="checkbox" data-wb="sel" style="width:20px;height:20px;margin-top:2px;flex:none;"${r.sel ? ' checked' : ''} onchange="wbEdit(${i},'sel',this.checked)">
      <span style="min-width:0;overflow-wrap:anywhere;"><strong style="font-size:15px;">${esc2(r.name || '（名前なし）')} ${esc2(r.honorific)}</strong> <span style="font-size:12px;color:var(--text2);">${esc2(r.sub)}${r.code ? '・' + esc2(r.code) : ''}</span>${r.done ? ` <span class="badge badge-green">データ出力ずみ ${esc2(r.done.t)}（${esc2(r.done.c)}）</span>` : ''}
      <br><span style="font-size:13px;color:var(--text2);">〒${esc2(WaybillCore.postalOf(r.postal, r.address) || '？')} ${esc2(WaybillCore.streetOf(r.address))} ${esc2(r.building)}　TEL ${esc2(r.phone || '？')}</span></span></label>
    ${errs.length ? `<div role="alert" style="margin-top:6px;color:var(--red);font-size:13px;">⚠ ${errs.map(esc2).join('／')}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">${S('carrier', '業者', [['ヤマト', 'ヤマト'], ['佐川', '佐川']])}${S('temp', '温度', WaybillCore.TEMPS)}${S('pay', '運賃', [['元払い', '元払い'], ['着払い', '着払い']])}
      <div class="form-group" style="margin:0;"><label>箱の数</label><input class="form-input" type="number" min="1" max="99" data-wb="count" style="width:76px;" value="${esc2(r.count)}" onchange="wbEdit(${i},'count',this.value)"></div></div>
    <details style="margin-top:8px;"${r.open ? ' open' : ''} ontoggle="WB.rows[${i}]&&(WB.rows[${i}].open=this.open)"><summary style="cursor:pointer;font-size:13px;color:var(--gold);">✏ 届け先・日時を直す</summary>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px;">${F('name', 'お名前')}${S('honorific', '敬称', [['様', '様'], ['御中', '御中']])}${F('postal', '郵便番号（住所に入っていれば空でよい）')}${F('phone', '電話番号')}${F('address', '住所', 'grid-column:1/-1;')}${F('building', '建物名', 'grid-column:1/-1;')}
      <div class="form-group" style="margin:0;"><label>出荷日</label><input class="form-input" type="date" data-wb="shipDate" value="${esc2(r.shipDate)}" onchange="wbEdit(${i},'shipDate',this.value)"></div>
      <div class="form-group" style="margin:0;"><label>お届け希望日</label><input class="form-input" type="date" data-wb="deliveryDate" value="${esc2(r.deliveryDate)}" onchange="wbEdit(${i},'deliveryDate',this.value)"></div>${S('time', '時間帯', WaybillCore.TIMES)}${F('item', '品名')}</div>
      <div style="font-size:12px;color:var(--text3);margin-top:6px;">ここで直しても、顧客台帳は変わりません。次からも使う住所は、顧客台帳のほうを直してください。</div></details></div>`;
}
function wbRender() {
  const box = document.getElementById('wb-box'); if (!box) return;
  const n = c => WB.rows.filter(r => r.sel && r.carrier === c).length, y = n('ヤマト'), s = n('佐川'), anyY = WB.rows.some(r => r.carrier === 'ヤマト' && r.pay !== '着払い'), bill = wbGet(WB_BILL);
  box.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;"><div style="font-size:17px;font-weight:700;color:var(--gold);">🚚 送り状を作る（ヤマト・佐川）</div><button class="btn btn-sm" onclick="wbClose()" aria-label="閉じる">✕ 閉じる</button></div>
    <div style="font-size:13px;color:var(--text2);line-height:1.8;margin:8px 0 10px;">① 出す荷物に印をつける → ② 下のボタンでデータを出す → ③ ヤマトは「B2クラウド」、佐川は「e飛伝Ⅲ」で読み込んで印刷する</div>
    ${WB.single ? '' : `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px;font-size:13px;color:var(--text2);">出荷の記録は <select class="form-input" id="wb-days" style="width:auto;" onchange="WB.days=+this.value;waybillOpenBatch()">${wbOpt([['1', '今日'], ['3', '3日以内'], ['7', '7日以内'], ['14', '14日以内']], String(WB.days))}</select> を出す</div>`}
    ${WB.loading ? '<div class="loading"><span class="spin"></span>読み込み中...</div>'
      : WB.failed ? `<div role="alert" style="color:var(--red);padding:10px;border:1px solid rgba(200,80,80,.5);border-radius:var(--radius);">⚠ 読み込めませんでした（${esc2(WB.failed)}）。出す荷物が無いとは限りません <button class="btn btn-sm" onclick="waybillOpenBatch(WB.single)">🔄 もう一度</button></div>`
      : `${WB.noKey ? '<div role="alert" style="color:var(--red);font-size:13px;margin-bottom:8px;">⚠ この端末にスタッフキーが入っていないので、顧客台帳の住所と電話を読めません。閉じて開き直すと、入れる画面が出ます。</div>' : ''}
        <div id="wb-list">${WB.rows.map(wbRowHtml).join('') || '<div class="empty-state">送り状を作る荷物はありません</div>'}</div>${WB.note ? `<div style="font-size:12px;color:var(--text3);margin-bottom:8px;">${esc2(WB.note)}</div>` : ''}
        ${anyY ? `<div style="padding:10px 12px;border:1px solid ${bill ? 'var(--border)' : 'rgba(200,80,80,.5)'};border-radius:var(--radius);margin:10px 0;font-size:13px;color:var(--text2);"><label>ヤマトの請求先コード（お客さまコード。初回だけ入れれば、この端末が覚えます）<br><input class="form-input" id="wb-bill" inputmode="numeric" style="max-width:220px;margin-top:4px;" value="${esc2(bill)}" onchange="wbBill(this.value)"></label><div style="font-size:12px;color:var(--text3);">ヤマトから毎月届く「Ｗｅｂ請求書掲載のお知らせ」のメールに書いてあります。</div></div>` : ''}
        <div id="wb-err" role="alert" style="color:var(--red);font-size:13px;"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;"><button class="btn btn-primary" id="wb-y"${y ? '' : ' disabled'} onclick="waybillCSV('ヤマト')">⬇ ヤマト用データ（${y}件）</button><button class="btn btn-primary" id="wb-s"${s ? '' : ' disabled'} onclick="waybillCSV('佐川')">⬇ 佐川用データ（${s}件）</button><button class="btn" onclick="waybillPrint()">🖨 仮の宛名を印刷（白い紙）</button></div>
        <details style="margin-top:14px;font-size:13px;color:var(--text2);line-height:1.9;"><summary style="cursor:pointer;color:var(--gold);">📖 データを出したあとのやり方</summary>
          <strong>ヤマト（B2クラウド）</strong><br>1. ヤマトビジネスメンバーズにログインして「送り状発行システムB2クラウド」を開く<br>2. 「外部データから発行」→ 取込みパターンは「基本レイアウト（CSV）」、取込み開始行は「2行目」<br>3. 出したファイルを選んで取り込む → 内容を確かめて印刷<br>
          <strong>佐川（e飛伝Ⅲ）</strong><br>1. スマートクラブにログインして「e飛伝Ⅲ」を開く<br>2. 「送り状データ取込」→ テンプレートは共通の「標準_飛脚宅配便_CSV_ヘッダ有」<br>3. 出したファイルを選んで取り込む → 内容を確かめて印刷<br>
          <span style="color:var(--text3);">この画面でデータを出しただけでは、集荷の依頼や出荷の登録はされません。「仮の宛名」は送り状の代わりにはなりません。</span></details>`}`;
}
function wbEdit(i, k, v) {
  const r = WB.rows[i]; if (!r) return;
  r[k] = k === 'count' ? (parseInt(v, 10) || 0) : v;
  if (k === 'temp' && /^(冷凍|冷蔵|)ジビエ肉$/.test(r.item)) r.item = (v === '常温' ? '' : v) + 'ジビエ肉';
  wbRender();
}
function wbBill(v) { const s = String(v || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\D/g, ''); if (!wbSet(WB_BILL, s)) toast('この端末に請求先コードを覚えられませんでした', 'error'); wbRender(); }
function waybillCSV(carrier) {
  const pick = WB.rows.filter(r => r.sel && r.carrier === carrier), out = pick.map(r => ({ r, b: wbCheck(r) })), ng = out.filter(x => !x.b.ok), el = document.getElementById('wb-err');
  if (!pick.length) { toast(carrier + 'で出す荷物に印がついていません', 'error'); return; }
  if (ng.length) {   // 一部だけ出すと、残りを出し忘れる。直すか印を外してもらう
    if (el) el.innerHTML = `⚠ まだ出していません。次を直すか、印を外してください。<br>` + ng.map(x => `・${esc2(x.r.name || '（名前なし）')}: ${x.b.errors.map(esc2).join('／')}`).join('<br>');
    toast(`直すところが${ng.length}件あります`, 'error'); return;
  }
  let bytes; try { bytes = WaybillCore.toCsv(carrier, out.map(x => x.b.row)); } catch (e) { toast('データを作れませんでした: ' + e.message, 'error'); return; }
  const now = new Date(), day = ymdLocal(now), t = `${day.slice(5).replace('-', '/')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'text/csv' }));
  a.download = `${carrier}送り状_${day.replace(/-/g, '')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}_${pick.length}件.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  const done = wbDone(), old = Date.now() - 30 * 86400000; Object.keys(done).forEach(k => { if (!(done[k].at > old)) delete done[k]; });
  pick.forEach(r => { r.done = done[r.key] = { c: carrier, t, at: Date.now() }; r.sel = false; }); wbSet(WB_DONE, JSON.stringify(done));
  wbRender();
  toast(`${carrier}の送り状データを${pick.length}件出しました。${carrier === 'ヤマト' ? 'B2クラウド' : 'e飛伝Ⅲ'}で読み込んで印刷してください`);
}
function waybillPrint() {
  const pick = WB.rows.filter(r => r.sel);
  if (!pick.length) { toast('印刷する荷物に印をつけてください', 'error'); return; }
  const miss = pick.filter(r => !r.name || !WaybillCore.streetOf(r.address)); if (miss.length) { toast('名前か住所が無い荷物があります: ' + (miss[0].name || '名前なし'), 'error'); return; }
  const one = r => `<div class="lbl"><div><span class="cool">${r.temp === '常温' ? '通常便' : 'クール便・' + esc2(r.temp)}</span><span style="font-size:12px;">${esc2(r.carrier)}・${esc2(r.pay)}・${esc2(r.count)}箱　品名: ${esc2(r.item)}</span></div>
    <div class="to-post">〒${esc2(WaybillCore.postalOf(r.postal, r.address))}</div><div class="to-addr">${esc2(WaybillCore.streetOf(r.address))}${r.building ? '<br>' + esc2(r.building) : ''}</div><div class="to-name">${esc2(r.name)} ${esc2(r.honorific)}</div>
    <div class="to-post">TEL: ${esc2(r.phone)}${r.deliveryDate ? '　お届け希望: ' + esc2(r.deliveryDate) : ''} ${esc2((WaybillCore.TIMES.find(t => t[0] && t[0] === r.time) || ['', ''])[1])}</div>
    <div class="from">ご依頼主: ${esc2(orgInfo.org_name)}　〒${esc2(orgInfo.org_postal)}<br>${esc2(orgInfo.org_address)}　TEL ${esc2(orgInfo.org_phone)}</div><div class="from">管理番号: ${esc2(r.code)}　出荷日: ${esc2(r.shipDate)}</div></div>`;
  const w = window.open('', '_blank'); if (!w) { toast('ポップアップがブロックされました', 'error'); return; }
  w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>仮の宛名</title><style>body{font-family:'Noto Sans JP',sans-serif;padding:20px;color:#111}.lbl{border:2px solid #111;border-radius:8px;padding:16px 20px;max-width:560px;margin-bottom:20px;page-break-inside:avoid;overflow-wrap:anywhere}.to-post{font-size:14px}.to-addr{font-size:17px;line-height:1.6;margin:4px 0}.to-name{font-size:26px;font-weight:700;margin:6px 0}.cool{display:inline-block;border:2px solid #111;padding:2px 12px;font-weight:700;font-size:15px;margin-right:8px}.from{border-top:1px solid #999;margin-top:8px;padding-top:6px;font-size:12px;color:#333;line-height:1.6}</style></head><body>${pick.map(one).join('')}</body></html>`);
  w.document.close(); setTimeout(() => w.print(), 300);
}
/* 受発注管理からの引き継ぎ（index.html?tab=shipping&waybill=1 で一覧、&waybill=<注文id> でその1件） */
(function () {
  let q; try { q = new URLSearchParams(location.search); } catch (e) { return; }
  const w = q.get('waybill'); if (q.get('tab') !== 'shipping' || !w) return;
  try { const u = new URL(location.href); u.searchParams.delete('waybill'); history.replaceState(null, '', u); } catch (e) {}
  setTimeout(() => waybillOpenBatch(w === '1' ? null : { orderId: w }), 900);
})();
