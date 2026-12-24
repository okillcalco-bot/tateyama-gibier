/* 商品ラベルの組版（outlet.html と deli-line.html で共通。2026-12-25 に outlet.html から切り出した）
   使う側に必要なもの: esc() / productCodes（{products.id: JANまたは自前の番号}） / JsBarcode
   変えたら、読み込む側の ?v= も上げる（sw.js が .js をキャッシュ優先で返すため、上げないと古いまま残る） */
/* 原材料名の産地（2026-12-24 沖「ロットごとに館山市産・南房総市産を分けて。両方入った時は千葉県産で」）
   登録してある原材料名の「千葉県○○産」を、その袋の原料に合わせて差し替える。「国産」などはそのまま。
   どの個体の肉か分からないラベル（道の駅の画面から刷るもの）は「千葉県産」にする */
function labelOriginOf(cities) {   // 原料の個体の捕獲市町村（分からないものは空）→ 表示する産地
  const c = (cities || []).map(x => String(x || '').trim()), one = [...new Set(c)];
  return one.length === 1 && /[市町村]$/.test(one[0]) ? `千葉県${one[0]}産` : '千葉県産';
}
function labelRaw(raw, origin) { return String(raw || '').replace(/千葉県[^（）、産]{0,8}産/g, origin || '千葉県産'); }
function labelExpiry(item, base) {
  const d = new Date(base || Date.now());
  if (item.days) d.setDate(d.getDate() + item.days);
  else {
    const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + (item.months || 0));
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));   // 8/31+6か月→2/28
  }
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}
// プラスチック製容器包装の識別マーク（簡略。正式な版下が届いたら差し替える）
const PLA_MARK_SVG = '<svg viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="#000" stroke-width="6"><path d="M12 22 V14 Q12 8 18 8 H44"/><path d="M48 38 V46 Q48 52 42 52 H16"/></g><path d="M40 1 L54 8 L40 15 Z"/><path d="M20 45 L6 52 L20 59 Z"/><text x="30" y="38" font-size="20" font-weight="bold" text-anchor="middle" font-family="sans-serif">プラ</text></svg>';
function barcodeSvg(code, h) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  // 13桁はJAN（EAN-13）で刷る。道の駅のレジでも読める。8桁（自前の番号）はCODE128のまま
  const isJan = /^\d{13}$/.test(code);
  JsBarcode(svg, code, isJan ? { format: 'EAN13', width: 2, height: h || 70, displayValue: false, margin: 0, marginLeft: 24, marginRight: 16, flat: true }
                             : { format: 'CODE128', width: 2, height: 60, displayValue: false, margin: 0 });
  // JsBarcode のSVGには viewBox が無く、CSSで縮めると端が切れていた。viewBox を付けて全体を縮める
  svg.setAttribute('viewBox', `0 0 ${parseFloat(svg.getAttribute('width'))} ${parseFloat(svg.getAttribute('height'))}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  return svg.outerHTML;
}
// 商品ラベル 小（40×60mm・精肉ラベルと同じ用紙）
function skuLabelHtml(list, labels, today) {
  labels = labels || {};
  const items = labels.items || {}, mk = labels.maker || {}, fc = labels.factory || {};
  const body = list.map(({ product, n, origin }) => {
    const code = productCodes[product.id];
    const it = items[product.id];
    const m = String(product.name).match(/^(.*?)\s*(\d+\s*g)$/);
    const nm = m ? m[1] : product.name, amt = m ? m[2] : '';
    let one;
    if (it) {
      one = `<div class="lb full" data-pid="${esc(product.id)}"><div class="t">${esc(it.title || nm)}</div><div class="tb">
        <div class="r"><b>名称</b> ${esc(it.kind || '')}</div>
        <div class="r"><b>原材料名</b> ${esc(labelRaw(it.raw, origin))}</div>
        ${(it.extra || []).map(([k, v]) => `<div class="r"><b>${esc(k)}</b> ${esc(v)}</div>`).join('')}
        <div class="r"><b>内容量</b> <span class="big">${esc(it.amount || amt)}</span>　<b class="nw">保存方法</b> <span class="nw">${esc(it.storage || '−18℃以下')}</span></div>
        <div class="r"><b>賞味期限</b> <span class="big">${labelExpiry(it, today)}</span></div>
        <div class="r"><b>製造者</b> ${esc([mk.name, mk.addr, mk.tel ? 'TEL' + mk.tel : ''].filter(Boolean).join(' '))}</div>
        ${fc.name || fc.addr ? `<div class="r"><b>製造所</b> ${esc([fc.name, fc.addr].filter(Boolean).join(' '))}</div>` : ''}</div>
        <div class="note"><span>${esc(it.note || '中心まで十分加熱してください')}</span></div>
        <div class="sp"></div><div class="foot"><div class="fb"><div class="bc">${barcodeSvg(code, 60)}</div><div class="bct">${esc(code)}</div></div><div class="pm">${PLA_MARK_SVG}</div></div></div>`;
    } else {
      one = `<div class="lb"><div class="o">館山産　ジビエ</div><div class="p">${esc(nm)}</div>${amt ? `<div class="w">${esc(amt)}</div>` : ''}
        <div class="sp"></div><div class="bc">${barcodeSvg(code)}</div><div class="bct">${esc(code)}</div><div class="mk">館山ジビエセンター</div></div>`;
    }
    return one.repeat(Math.max(0, n));
  }).join('');
  const css = `@page { size: 40mm 60mm; margin: 0; } * { box-sizing:border-box; margin:0; padding:0; }
    .lb { width:40mm; height:60mm; font-family:'Meiryo','Yu Gothic',sans-serif; padding:3mm .5mm 3mm 4.5mm; display:flex; flex-direction:column; overflow:hidden; page-break-after:always; }
    .o { font-size:8.5pt; font-weight:bold; border-bottom:.5pt solid #000; padding-bottom:.4mm; white-space:nowrap; }
    .p { font-size:12pt; font-weight:bold; margin-top:1mm; line-height:1.25; }
    .w { font-size:15pt; font-weight:bold; margin-top:.5mm; }
    .sp { flex:1 1 auto; }
    .bc { flex:0 0 17mm; display:flex; align-items:center; justify-content:center; }
    .bc svg { display:block; width:34mm !important; height:16mm !important; }
    .bct { font-size:8pt; font-weight:bold; text-align:center; font-family:monospace; letter-spacing:.5px; }
    .mk { font-size:5pt; color:#444; text-align:center; margin-top:.5mm; }
    .lb.full { padding:1mm .5mm 1mm 4.5mm; }
    .full .t { font-size:8pt; font-weight:bold; line-height:1.1; border-bottom:.5pt solid #000; padding-bottom:.4mm; }
    .full .tb { margin-top:.5mm; border:.4pt solid #000; padding:.4mm .6mm; }
    .full .r { font-size:5.5pt; line-height:1.22; }
    .full .big { font-size:6.5pt; font-weight:bold; }
    .full .nw { white-space:nowrap; }
    .full .note { font-size:5.5pt; line-height:1.2; margin-top:.4mm; }
    .full .foot { display:flex; align-items:flex-end; justify-content:space-between; gap:.6mm; }
    .full .fb { flex:0 0 29mm; }
    .full .pm svg { display:block; width:5.5mm; height:5.5mm; }
    .full .bc { flex:none; height:8mm; }
    .full .bc svg { width:29mm !important; height:8mm !important; }
    .full .bct { font-size:6pt; }`;
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>商品ラベル</title><style>${css}</style></head><body>${body}</body></html>`;
}
// 大きい紙のラベル（80×110mm）。中身は小さいラベルと同じ app_settings.product_labels から作る。
//   文字は7.5pt、JANは基本寸法（1モジュール0.33mm・バーの高さ22.85mm）で刷る。小さい紙ではバーが29×8mmまで縮んでいる
//   表のデザインラベルは別にあるので、これは裏に貼る表示用（2026-12-11 沖「表ラベルはあるから裏だけ」）
function skuLabelHtmlLarge(list, labels, today) {
  const items = labels.items || {}, mk = labels.maker || {}, fc = labels.factory || {};
  const row = (k, v) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`;
  const body = list.map(({ product, n, packs, origin }) => {
    const code = productCodes[product.id], it = items[product.id];
    const m = String(product.name).match(/(\d+\s*g)$/), title = it.title || product.name;
    const one = q => `<div class="lb full lg" data-pid="${esc(product.id)}"><div class="t${title.length > 15 ? ' s' : ''}">${esc(title)}</div><table class="tb">
      ${row('名称', esc(it.kind || ''))}
      ${row('原材料名', esc(labelRaw(it.raw, origin)))}
      ${(it.extra || []).map(([k, v]) => row(k, esc(v))).join('')}
      ${row('内容量', `<b class="big">${esc(it.amount || (m ? m[1] : ''))}</b>`)}
      ${row('賞味期限', `<b class="big">${labelExpiry(it, today)}</b>`)}
      ${row('保存方法', esc(it.storage || '−18℃以下'))}
      ${row('製造者', [mk.name, mk.addr, mk.tel ? 'TEL ' + mk.tel : ''].filter(Boolean).map(x => `<span class="nw">${esc(x)}</span>`).join(' '))}
      ${fc.name || fc.addr ? row('製造所', [fc.name, fc.addr].filter(Boolean).map(x => `<span class="nw">${esc(x)}</span>`).join(' ')) : ''}</table>
      <div class="note">${esc(it.note || '中心まで十分加熱してください')}</div>
      <div class="sp"></div>
      <div class="foot"><div class="pm">${PLA_MARK_SVG}</div>${q}<div class="fb"><div class="bc">${barcodeSvg(code, 140)}</div><div class="bct">${esc(code)}</div></div></div></div>`;
    // 袋ごとの番号（在庫表の8桁）があるときは、その袋の物語ページへのQRを1枚ずつ変えて刷る
    return packs ? packs.map(c => one(bagQrHtml(c))).join('') : one('').repeat(Math.max(0, n));
  }).join('');
  const css = `@page { size: 80mm 110mm; margin: 0; } * { box-sizing:border-box; margin:0; padding:0; }
    .lb { width:80mm; height:110mm; font-family:'Meiryo','Yu Gothic','Noto Sans JP',sans-serif; color:#000; padding:3mm; display:flex; flex-direction:column; overflow:hidden; page-break-after:always; }
    .lb > * { flex:none; }
    .t { font-size:13pt; font-weight:bold; line-height:1.25; padding-bottom:1mm; border-bottom:.8pt solid #000; }
    .t.s { font-size:11pt; }
    .nw { display:inline-block; }
    .tb { width:100%; border-collapse:collapse; font-size:7.5pt; line-height:1.35; margin-top:1mm; }
    .tb th { width:20mm; text-align:left; vertical-align:top; font-weight:bold; padding:.4mm 1mm .4mm 0; }
    .tb td { padding:.4mm 0; overflow-wrap:anywhere; }
    .tb tr + tr th, .tb tr + tr td { border-top:.3pt solid #999; }
    .big { font-size:10pt; }
    .note { margin-top:1.5mm; border:.8pt solid #b3261e; color:#b3261e; font-weight:bold; font-size:8.5pt; text-align:center; padding:.8mm; }
    .lb > .sp { flex:1 1 auto; }
    .foot { display:flex; align-items:flex-end; justify-content:space-between; }
    .pm svg { display:block; width:9mm; height:9mm; }
    .qr { width:21mm; text-align:center; line-height:1.15; }
    .qr svg { display:block; margin:0 auto; width:20mm; height:20mm; }
    .qr .c { font-size:5.5pt; margin-top:-.8mm; white-space:nowrap; }
    .qr .k { font-size:8pt; font-weight:bold; font-family:monospace; letter-spacing:.3px; }
    .bc svg { display:block; width:37.95mm; height:22.85mm; }
    .bct { font-size:8.5pt; font-weight:bold; text-align:center; font-family:monospace; letter-spacing:1px; line-height:1.2; }`;
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>商品ラベル</title><style>${css}</style></head><body>${body}</body></html>`;
}
// 袋ごとのQR。読むと「この肉の物語」が開く。納品のときにこのQRを読めば、在庫表でもその袋が出荷済になる
function bagQrHtml(scanCode) {
  const c = String(scanCode || '');
  if (!/^\d{8}$/.test(c)) return '';
  return `<div class="qr" data-code="${c}">${makeQRSVG('https://tateyama-gibier.vercel.app/s.html?c=' + c, 20)}<div class="c">この肉の物語</div><div class="k">${c}</div></div>`;
}
/* QRコード（バイトモード・誤り訂正M・バージョン1〜6）。index.html の makeQRSVG と同じもの（テストで一致を見張る） */
function makeQRSVG(text, sizeMm) {
  // ---- GF(256) ----
  const EXP = new Array(512), LOG = new Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const gmul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];
  function rsGen(n) {
    let g = [1];
    for (let i = 0; i < n; i++) {
      const ng = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= gmul(g[j], EXP[i]); }
      g = ng;
    }
    return g;
  }
  function rsEncode(data, n) {
    const g = rsGen(n), res = new Array(n).fill(0);
    for (const d of data) {
      const f = d ^ res[0];
      res.shift(); res.push(0);
      for (let i = 0; i < n; i++) res[i] ^= gmul(g[i + 1], f);
    }
    return res;
  }
  // v1..v6 / EC=M : [データ語数, ブロック数, 1ブロックのEC語数]
  const SPEC = { 1: [16, 1, 10], 2: [28, 1, 16], 3: [44, 1, 26], 4: [64, 2, 18], 5: [86, 2, 24], 6: [108, 4, 16] };
  const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34] };

  const bytes = Array.from(new TextEncoder().encode(String(text)));
  let ver = 0;
  for (let v = 1; v <= 6; v++) { if (Math.ceil((12 + 8 * bytes.length) / 8) <= SPEC[v][0]) { ver = v; break; } }
  if (!ver) return '';
  const [dataWords, blocks, ecPer] = SPEC[ver];

  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  push(0b0100, 4); push(bytes.length, 8);
  bytes.forEach(b => push(b, 8));
  for (let i = 0; i < 4 && bits.length < dataWords * 8; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const dw = [];
  for (let i = 0; i < bits.length; i += 8) dw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  const PADS = [0xEC, 0x11];
  for (let i = 0; dw.length < dataWords; i++) dw.push(PADS[i % 2]);

  const per = dataWords / blocks;
  const dBlocks = [], eBlocks = [];
  for (let b = 0; b < blocks; b++) {
    const chunk = dw.slice(b * per, (b + 1) * per);
    dBlocks.push(chunk); eBlocks.push(rsEncode(chunk, ecPer));
  }
  const finalWords = [];
  for (let i = 0; i < per; i++) for (const b of dBlocks) finalWords.push(b[i]);
  for (let i = 0; i < ecPer; i++) for (const b of eBlocks) finalWords.push(b[i]);

  const N = 17 + 4 * ver;
  const M = Array.from({ length: N }, () => new Array(N).fill(null));
  const RES = Array.from({ length: N }, () => new Array(N).fill(false));  // true=機能パターン
  const set = (r, c, v) => { M[r][c] = v; RES[r][c] = true; };

  const finder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const rr = r0 + r, cc = c0 + c;
      if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
      const on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6))
        || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
      set(rr, cc, on ? 1 : 0);
    }
  };
  finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
  for (let i = 8; i < N - 8; i++) { const v = i % 2 === 0 ? 1 : 0; set(6, i, v); set(i, 6, v); }
  const ac = ALIGN[ver];
  for (const r of ac) for (const c of ac) {
    if ((r <= 8 && c <= 8) || (r <= 8 && c >= N - 9) || (r >= N - 9 && c <= 8)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++)
      set(r + dr, c + dc, (Math.max(Math.abs(dr), Math.abs(dc)) !== 1) ? 1 : 0);
  }
  set(N - 8, 8, 1);
  for (let i = 0; i < 9; i++) { if (!RES[8][i]) set(8, i, 0); if (!RES[i][8]) set(i, 8, 0); }
  for (let i = 0; i < 8; i++) { if (!RES[8][N - 1 - i]) set(8, N - 1 - i, 0); if (!RES[N - 1 - i][8]) set(N - 1 - i, 8, 0); }

  const dataBits = [];
  finalWords.forEach(w => { for (let i = 7; i >= 0; i--) dataBits.push((w >> i) & 1); });
  let bi = 0, up = true;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let k = 0; k < N; k++) {
      const row = up ? N - 1 - k : k;
      for (const c of [col, col - 1]) {
        if (RES[row][c]) continue;
        M[row][c] = bi < dataBits.length ? dataBits[bi++] : 0;
      }
    }
    up = !up;
  }

  const MASKS = [
    (i, j) => (i + j) % 2 === 0, (i, j) => i % 2 === 0, (i, j) => j % 3 === 0,
    (i, j) => (i + j) % 3 === 0, (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
    (i, j) => (i * j) % 2 + (i * j) % 3 === 0, (i, j) => ((i * j) % 2 + (i * j) % 3) % 2 === 0,
    (i, j) => ((i + j) % 2 + (i * j) % 3) % 2 === 0
  ];
  function penalty(g) {
    let p = 0;
    for (let i = 0; i < N; i++) {
      for (const line of [g[i], g.map(r => r[i])]) {
        let run = 1;
        for (let j = 1; j < N; j++) {
          if (line[j] === line[j - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
          else run = 1;
        }
        const s = line.join('');
        for (const pat of ['10111010000', '00001011101']) {
          let idx = s.indexOf(pat);
          while (idx !== -1) { p += 40; idx = s.indexOf(pat, idx + 1); }
        }
      }
    }
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < N - 1; j++) {
      const a = g[i][j];
      if (a === g[i][j + 1] && a === g[i + 1][j] && a === g[i + 1][j + 1]) p += 3;
    }
    let dark = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (g[i][j]) dark++;
    p += Math.floor(Math.abs(dark * 100 / (N * N) - 50) / 5) * 10;
    return p;
  }
  function fmtBits(mask) {
    let d = (0b00 << 3) | mask, v = d << 10;   // 0b00 = 誤り訂正レベルM
    for (let i = 4; i >= 0; i--) if ((v >> (i + 10)) & 1) v ^= 0x537 << i;
    return ((d << 10) | v) ^ 0x5412;
  }

  let best = null, bestP = Infinity;
  for (let m = 0; m < 8; m++) {
    const g = M.map((row, i) => row.map((v, j) => RES[i][j] ? v : (v ^ (MASKS[m](i, j) ? 1 : 0))));
    const f = fmtBits(m);
    for (let i = 0; i < 15; i++) {
      const b = (f >> i) & 1;
      // 左上のコピー（bit0が(0,8)、bit14が(8,0)）
      if (i <= 5) g[i][8] = b;
      else if (i === 6) g[7][8] = b;
      else if (i === 7) g[8][8] = b;
      else if (i === 8) g[8][7] = b;
      else g[8][14 - i] = b;
      // 右上・左下のコピー
      if (i <= 7) g[8][N - 1 - i] = b;
      else g[N - 15 + i][8] = b;
    }
    g[N - 8][8] = 1;
    const p = penalty(g);
    if (p < bestP) { bestP = p; best = g; }
  }

  const Q = 4, T = N + Q * 2;   // Qは静穏帯（規格の最小4モジュール）
  let rects = '';
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++)
    if (best[i][j]) rects += '<rect x="' + (j + Q) + '" y="' + (i + Q) + '" width="1" height="1"/>';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + T + ' ' + T + '" shape-rendering="crispEdges"'
    + ' style="display:block;width:' + sizeMm + 'mm;height:' + sizeMm + 'mm;">'
    + '<rect width="' + T + '" height="' + T + '" fill="#fff"/><g fill="#000">' + rects + '</g></svg>';
}
