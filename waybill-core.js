/* 送り状データ（ヤマト B2クラウド・佐川 e飛伝Ⅲ）を作る部品。画面とは切り離してある（tests/e2e/waybill-core.test.js で全項目を検査）。
   2026-12-26 沖「クロネコヤマトと佐川急便の送り状を出せるようにして欲しい」。
   それまでのCSVは独自の並びで、区分も「冷凍」「発払い」という言葉のままだったので、どちらのソフトでもそのままは取り込めなかった。
   - ヤマト: 「基本レイアウト」97項目。1行目は見出し、2行目からデータ
   - 佐川: 共通テンプレート「標準_飛脚宅配便_CSV_ヘッダ有」74項目
   - 文字コードはどちらも Shift_JIS（日本語Windowsの標準） */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.WaybillCore = make(); })(typeof self !== 'undefined' ? self : this, function () {
  const YAMATO = ['お客様管理番号', '送り状種類', 'クール区分', '伝票番号', '出荷予定日', 'お届け予定日', '配達時間帯', 'お届け先コード', 'お届け先電話番号', 'お届け先電話番号枝番',
    'お届け先郵便番号', 'お届け先住所', 'お届け先アパートマンション名', 'お届け先会社・部門１', 'お届け先会社・部門２', 'お届け先名', 'お届け先名(ｶﾅ)', '敬称', 'ご依頼主コード', 'ご依頼主電話番号',
    'ご依頼主電話番号枝番', 'ご依頼主郵便番号', 'ご依頼主住所', 'ご依頼主アパートマンション', 'ご依頼主名', 'ご依頼主名(ｶﾅ)', '品名コード１', '品名１', '品名コード２', '品名２',
    '荷扱い１', '荷扱い２', '記事', 'ｺﾚｸﾄ代金引換額（税込)', '内消費税額等', '止置き', '営業所コード', '発行枚数', '個数口表示フラグ', '請求先顧客コード',
    '請求先分類コード', '運賃管理番号', 'クロネコwebコレクトデータ登録', 'クロネコwebコレクト加盟店番号', 'クロネコwebコレクト申込受付番号１', 'クロネコwebコレクト申込受付番号２', 'クロネコwebコレクト申込受付番号３', 'お届け予定ｅメール利用区分', 'お届け予定ｅメールe-mailアドレス', '入力機種',
    'お届け予定ｅメールメッセージ', 'お届け完了ｅメール利用区分', 'お届け完了ｅメールe-mailアドレス', 'お届け完了ｅメールメッセージ', 'クロネコ収納代行利用区分', '予備', '収納代行請求金額(税込)', '収納代行内消費税額等', '収納代行請求先郵便番号', '収納代行請求先住所',
    '収納代行請求先住所（アパートマンション名）', '収納代行請求先会社・部門名１', '収納代行請求先会社・部門名２', '収納代行請求先名(漢字)', '収納代行請求先名(カナ)', '収納代行問合せ先名(漢字)', '収納代行問合せ先郵便番号', '収納代行問合せ先住所', '収納代行問合せ先住所（アパートマンション名）', '収納代行問合せ先電話番号',
    '収納代行管理番号', '収納代行品名', '収納代行備考', '複数口くくりキー', '検索キータイトル１', '検索キー１', '検索キータイトル２', '検索キー２', '検索キータイトル３', '検索キー３',
    '検索キータイトル４', '検索キー４', '検索キータイトル５', '検索キー５', '予備', '予備', '投函予定メール利用区分', '投函予定メールe-mailアドレス', '投函予定メールメッセージ', '投函完了メール（お届け先宛）利用区分',
    '投函完了メール（お届け先宛）e-mailアドレス', '投函完了メール（お届け先宛）メールメッセージ', '投函完了メール（ご依頼主宛）利用区分', '投函完了メール（ご依頼主宛）e-mailアドレス', '投函完了メール（ご依頼主宛）メールメッセージ', '連携管理番号', '通知メールアドレス'];
  const nums = (p, n) => Array.from({ length: n }, (_, i) => p + String(i + 1).replace(/\d/g, d => '０１２３４５６７８９'[d]));
  const SAGAWA = ['お届け先コード取得区分', 'お届け先コード', 'お届け先電話番号', 'お届け先郵便番号', 'お届け先住所１', 'お届け先住所２', 'お届け先住所３', 'お届け先名称１', 'お届け先名称２', 'お客様管理番号',
    'お客様コード', '部署ご担当者コード取得区分', '部署ご担当者コード', '部署ご担当者名称', '荷送人電話番号', 'ご依頼主コード取得区分', 'ご依頼主コード', 'ご依頼主電話番号', 'ご依頼主郵便番号', 'ご依頼主住所１',
    'ご依頼主住所２', 'ご依頼主名称１', 'ご依頼主名称２', '荷姿', ...nums('品名', 5), '荷札荷姿', ...nums('荷札品名', 11), '出荷個数', 'スピード指定', 'クール便指定', '配達日', '配達指定時間帯', '配達指定時間（時分）', '代引金額', '消費税', '決済種別',
    '保険金額', ...nums('指定シール', 3), '営業所受取', 'SRC区分', '営業所受取営業所コード', '元着区分', 'メールアドレス', 'ご不在時連絡先', '出荷日', 'お問い合せ送り状No.', '出荷場印字区分', '集約解除指定',
    '編集０１', '編集０２', '編集０３', '編集０４', '編集０５', '編集０６', '編集０７', '編集０８', '編集０９', '編集１０'];

  // 時間帯: 画面と注文はヤマトの番号（0812 など）で持つ
  const TIMES = [['', '指定なし'], ['0812', '午前中'], ['1416', '14〜16時'], ['1618', '16〜18時'], ['1820', '18〜20時'], ['1921', '19〜21時']];
  const SAGAWA_TIME = { '0812': '01', '1416': '14', '1618': '16', '1820': '18', '1921': '19' };
  const TEMPS = [['冷凍', '冷凍'], ['冷蔵', '冷蔵'], ['常温', 'なし（常温）']];

  /* ── 文字 ── */
  const FIX = { '〜': '～', '−': '－', '—': '―', '‐': '-', '‑': '-', '–': '-', '\u00a0': ' ', '\u3000': '　', '¥': '￥' };
  const clean = s => String(s == null ? '' : s).normalize('NFC').replace(/[〜−—‐‑–\u00a0¥]/g, c => FIX[c]).replace(/[\r\n\t]+/g, ' ').trim();
  const half = s => clean(s).replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/　/g, ' ');
  const width = s => [...s].reduce((n, c) => n + (/[\x00-\x7e｡-ﾟ]/.test(c) ? 1 : 2), 0);   // 半角1・全角2
  let SJ = null;
  function sjisMap() {   // ブラウザが持っている変換表を逆に引く（外部の部品は使わない）
    if (SJ) return SJ;
    SJ = new Map(); const dec = new TextDecoder('shift_jis');
    for (let i = 0; i < 0x80; i++) SJ.set(String.fromCharCode(i), [i]);
    for (let i = 0xA1; i <= 0xDF; i++) SJ.set(dec.decode(new Uint8Array([i])), [i]);
    for (let a = 0x81; a <= 0xFC; a++) {
      if ((a > 0x9F && a < 0xE0) || a === 0xED || a === 0xEE || (a >= 0xF0 && a <= 0xF9)) continue;
      for (let b = 0x40; b <= 0xFC; b++) { if (b === 0x7F) continue; const c = dec.decode(new Uint8Array([a, b])); if ([...c].length === 1 && c !== '\uFFFD' && !SJ.has(c)) SJ.set(c, [a, b]); }
    }
    return SJ;
  }
  const badChars = s => [...new Set([...s].filter(c => !sjisMap().has(c)))];
  function sjis(s) { const m = sjisMap(), o = []; for (const c of s) { const b = m.get(c); if (!b) throw new Error('送り状に使えない文字: ' + c); o.push(...b); } return new Uint8Array(o); }

  /* ── 住所・電話・名前 ── */
  const POSTAL = /〒?\s*([0-9０-９]{3})\s*[-－ー‐−]?\s*([0-9０-９]{4})(?![0-9０-９])/;
  function postalOf(postal, address) {
    const m = half(postal).match(/^〒?\s*(\d{3})-?(\d{4})$/) || (String(address || '').match(new RegExp('^\\s*' + POSTAL.source)) || []).map(half);
    return m && m[1] ? m[1] + '-' + m[2] : '';
  }
  const streetOf = address => clean(String(address || '').replace(new RegExp('^\\s*' + POSTAL.source), ''));
  function phoneOf(p) { const s = half(p).replace(/[()\s]/g, '-').replace(/ー/g, '-').replace(/^\+81-?0?/, '0').replace(/-+/g, '-').replace(/^-|-$/g, ''); return s; }
  // max（半角の幅）までで切る。番地（数字とハイフンの並び）の途中では切らない。空白があればそこで切る
  function takeHead(s, max) {
    if (width(s) <= max) return [s, ''];
    let n = 0, i = 0; const cs = [...s]; while (i < cs.length && n + width(cs[i]) <= max) n += width(cs[i++]);
    let cut = i; for (let k = i; k > i / 2; k--) if (/[ 　]/.test(cs[k - 1])) { cut = k; break; }
    if (cut === i) { const num = /[0-9０-９\-－]/; let k = i; while (k > 0 && num.test(cs[k - 1]) && cs[k] && num.test(cs[k])) k--; if (k > i / 2) cut = k; }
    return [cs.slice(0, cut).join('').trim(), cs.slice(cut).join('').trim()];
  }
  function cutHard(s, max) { let n = 0, i = 0; const cs = [...s]; while (i < cs.length && n + width(cs[i]) <= max) n += width(cs[i++]); return [cs.slice(0, i).join(''), cs.slice(i).join('').trim()]; }
  // まず読みやすい所で切る。それで入りきらないときだけ、幅いっぱいに詰める。入りきらない分は rest に残す（捨てない）
  function split(s, sizes) {
    const run = f => { const o = []; let r = s; for (const z of sizes) { const [h, t] = f(r, z); o.push(h); r = t; } return { parts: o, rest: r }; };
    const nice = run(takeHead); return nice.rest ? run(cutHard) : nice;
  }

  const d8 = s => String(s || '').slice(0, 10).replace(/-/g, '');
  const ds = s => String(s || '').slice(0, 10).replace(/-/g, '/');
  const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '').slice(0, 10));
  // 佐川の管理番号は半角16字まで。注文番号は19字あるので、頭の DIR- とハイフンを外して入れる
  function sagawaCode(c) { let s = half(c).replace(/[^\x21-\x7e]/g, ''); if (s.length > 16) s = s.replace(/^[A-Z]+-/, ''); if (s.length > 16) s = s.replace(/-/g, ''); return s.slice(-16); }

  /* ── 1件分を整える ──
     v = { code, name, honorific, postal, address, building, phone, temp:冷凍|冷蔵|常温, pay:元払い|着払い, count, shipDate, deliveryDate, time, item }
     返り値 = { ok, errors:[直してほしいこと], row:[項目の並び] } */
  function build(carrier, v, org, opt) {
    const E = [], y = carrier === 'ヤマト', o = opt || {};
    const name = clean(v.name), street = streetOf(v.address), bld = clean(v.building), phone = phoneOf(v.phone), postal = postalOf(v.postal, v.address), item = clean(v.item) || '冷凍ジビエ肉';
    const count = parseInt(v.count, 10) || 1, code = half(v.code).replace(/[^\x21-\x7e]/g, '').slice(0, 50), collect = v.pay === '着払い';
    if (!name) E.push('お届け先の名前がありません');
    if (!street) E.push('住所がありません');
    else if (!/[都道府県]/.test(street.slice(0, 5))) E.push('住所が都道府県から始まっていません');
    if (!postal) E.push('郵便番号がありません');
    if (!phone) E.push('電話番号がありません'); else if (!/^\d{10,11}$/.test(phone.replace(/-/g, ''))) E.push('電話番号の桁が合いません（' + phone + '）');
    if (!isDay(v.shipDate)) E.push('出荷日がありません');
    if (v.deliveryDate && !isDay(v.deliveryDate)) E.push('お届け希望日が読めません');
    if (isDay(v.shipDate) && isDay(v.deliveryDate) && String(v.deliveryDate).slice(0, 10) < String(v.shipDate).slice(0, 10)) E.push('お届け希望日が出荷日より前です');
    if (count < 1 || count > 99) E.push('個数は1〜99です');
    if (!['冷凍', '冷蔵', '常温'].includes(v.temp)) E.push('温度（冷凍・冷蔵・常温）が決まっていません');
    if (v.time && !TIMES.some(t => t[0] === v.time)) E.push('時間帯が読めません');
    if (width(item) > (y ? 50 : 32)) E.push('品名が長すぎます');
    const org_ = { name: clean((org || {}).org_name), address: streetOf((org || {}).org_address), phone: phoneOf((org || {}).org_phone), postal: postalOf((org || {}).org_postal, (org || {}).org_address) };
    if (!org_.name || !org_.address || !org_.phone || !org_.postal) E.push('ご依頼主（自分の会社）の名前・住所・電話・郵便番号がそろっていません（組織設定）');
    const bad = badChars(name + street + bld + item + org_.name + org_.address);
    if (bad.length) E.push(`「${bad.join('」「')}」は送り状に印刷できない文字です。別の字かひらがなに直してください`);
    let row;
    if (y) {
      row = new Array(97).fill('');
      let a = street, b = bld;
      if (width(a) > 64) { const p = split((street + (bld ? ' ' + bld : '')).trim(), [64, 32]); a = p.parts[0]; b = p.rest ? p.parts[1] + p.rest : p.parts[1]; }
      if (width(b) > 32) E.push('住所が長すぎます（ヤマトは住所32文字＋建物名16文字まで）');
      let company = '', person = name;
      if (width(name) > 32) { const m = name.match(/^(.+?)[ 　]+(.+)$/); if (m && width(m[2]) <= 32 && width(m[1]) <= 50) { company = m[1]; person = m[2]; } else { company = name; person = 'ご担当者'; } if (width(company) > 50) E.push('名前が長すぎます（ヤマトは会社名25文字まで）'); }
      const bill = half(o.yamatoBill).replace(/\D/g, '');
      if (!collect && !/^\d{9,12}$/.test(bill)) E.push('ヤマトの請求先コード（お客さまコード 9〜12桁）を入れてください');
      if (width(org_.name) > 32 || width(org_.address) > 64) E.push('ご依頼主の名前か住所が長すぎます');
      const S = (n, x) => { row[n - 1] = x; };   // 項目番号（1から）で入れる
      S(1, code); S(2, collect ? '5' : '0'); S(3, { 冷凍: '1', 冷蔵: '2', 常温: '0' }[v.temp] || ''); S(5, ds(v.shipDate)); S(6, ds(v.deliveryDate)); S(7, v.time || '');
      S(9, phone); S(11, postal); S(12, a); S(13, b); S(14, company); S(16, person); S(18, v.honorific === '御中' && person !== 'ご担当者' ? '御中' : '様');
      S(20, org_.phone); S(22, org_.postal); S(23, org_.address); S(25, org_.name); S(28, item);
      if (count > 1) S(38, String(count));
      if (!collect) { S(40, bill); S(42, '01'); }
    } else {
      row = new Array(74).fill('');
      const a = split((street + (bld ? ' ' + bld : '')).trim(), [32, 32, 32]), n = split(name + (v.honorific === '御中' ? ' 御中' : ''), [32, 32]), oa = split(org_.address, [32, 32]), on = split(org_.name, [32, 32]);
      if (a.rest) E.push('住所が長すぎます（佐川は16文字×3行まで）');
      if (n.rest) E.push('名前が長すぎます（佐川は16文字×2行まで）');
      if (oa.rest || on.rest) E.push('ご依頼主の名前か住所が長すぎます');
      const S = (k, x) => { row[k - 1] = x; };
      S(3, phone); S(4, postal); S(5, a.parts[0]); S(6, a.parts[1]); S(7, a.parts[2]); S(8, n.parts[0]); S(9, n.parts[1]); S(10, sagawaCode(v.code));
      S(18, org_.phone); S(19, org_.postal); S(20, oa.parts[0]); S(21, oa.parts[1]); S(22, on.parts[0]); S(23, on.parts[1]); S(25, item);
      S(42, String(count)); S(43, '000'); S(44, { 冷凍: '003', 冷蔵: '002', 常温: '001' }[v.temp] || ''); S(45, d8(v.deliveryDate)); S(46, SAGAWA_TIME[v.time] || ''); S(58, collect ? '2' : '1'); S(61, d8(v.shipDate));
    }
    return { ok: !E.length, errors: E, row };
  }
  function toCsv(carrier, rows) {   // Shift_JIS のバイト列
    const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    return sjis([carrier === 'ヤマト' ? YAMATO : SAGAWA, ...rows].map(r => r.map(q).join(',')).join('\r\n') + '\r\n');
  }
  return { YAMATO, SAGAWA, TIMES, TEMPS, build, toCsv, sjis, width, postalOf, streetOf, phoneOf, sagawaCode, split, badChars };
});
