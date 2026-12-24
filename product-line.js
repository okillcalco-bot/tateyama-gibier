/* 商品の区分（2026-12-24 沖）: ロカで作る商品は、作る許可と売上の行き先が違う。混ぜて数えない。
     tgc       館山ジビエセンター   味付け肉（味付けスライス・味付けミンチ＝つくね・ミニバーグ）
     souzai    合同会社アルコ       惣菜製造業（山さんが・肉まん・餃子・コロッケ・もつ煮 など）
     shokuniku 合同会社アルコ       食肉製品製造業（ソーセージ・燻製・ジャーキー・生ハム など）
     pet       合同会社アルコ       犬用おやつのジャーキー（食品ではないので食肉製品とは分ける。ペットフード安全法）
   決め方: app_settings.product_labels の items[商品].line があればそれ。無ければ商品名から。どれにも当てはまらなければ null
   （null の商品は惣菜・小売ラインで作れない。黙ってどこかの売上に入れないため） */
const PRODUCT_LINES = {
  tgc: { name: 'TGC', kind: '味付け肉', dept: 'gibier' },
  souzai: { name: 'アルコ', kind: '惣菜', dept: 'alco' },
  shokuniku: { name: 'アルコ', kind: '食肉製品', dept: 'alco' },
  pet: { name: 'アルコ', kind: 'ペットフード', dept: 'alco' },
};
function productLineOf(name, item) {
  const n = String(name || ''), it = item || {};
  if (it.line) return PRODUCT_LINES[it.line] ? it.line : null;
  if (/犬用|猫用|ペット/.test(n + ' ' + (it.kind || ''))) return 'pet';
  // 「味付けミンチ 山さんが」のように、商品名の頭が「味付け」でも中身が惣菜のものがあるので、惣菜・食肉製品を先に見る
  if (/山さんが|さんが焼|肉まん|餃子|ギョウザ|ぎょうざ|コロッケ|メンチカツ|もつ煮|モツ煮|焼売|シュウマイ/.test(n)) return 'souzai';
  if (/ソーセージ|ウインナー|燻製|スモーク|ジャーキー|ハム|ベーコン|サラミ/.test(n)) return 'shokuniku';
  if (/^味付け(肉|スライス|ミンチ)/.test(n)) return 'tgc';
  return null;
}
function productLineLabel(key) { const l = PRODUCT_LINES[key]; return l ? `${l.name}（${l.kind}）` : '区分なし'; }
