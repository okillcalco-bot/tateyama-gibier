// 記録の行を消す画面を増やさない／注文ページの履歴に社内メモを戻さない（2026-12-25・#435）
//   公開キーの削除権限を外した表（migrations/20261225_5_records_no_delete.sql）に、画面から DELETE を出すと失敗する。
//   ここで測ること
//     1. 全画面・JS の DELETE が、権限を残した表だけに出ている（外した表に出していたら落とす）
//     2. 請求書の削除は「下書き」に絞っている
//     3. portal_my_orders の最後の定義が、出荷の備考・注文メモを返さない（後から足したマイグレーションで戻っていないか）
const fs = require('fs'), path = require('path'); const root = path.resolve(__dirname, '../..');
const results = []; const T = (n, ok, got) => results.push([n, !!ok, got == null ? '' : String(got)]);
const sql = fs.readFileSync(path.join(root, 'migrations/20261225_5_records_no_delete.sql'), 'utf8').replace(/--[^\n]*/g, '');
const closed = new Set([...sql.match(/revoke delete, truncate on([\s\S]*?)from anon/)[1].matchAll(/public\.(\w+)/g)].map(m => m[1]));
const hits = [];
for (const f of fs.readdirSync(root).filter(f => /\.(html|js)$/.test(f))) fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((l, i) => {
  const m = l.match(/sb\(\s*'DELETE'\s*,\s*'(\w+)'/) || l.match(/sb\(\s*'(\w+)'[^)]*'DELETE'/); if (m) hits.push({ f: f + ':' + (i + 1), t: m[1], l });
});
T(`1. 画面の DELETE（${hits.length}か所）は、権限を残した表だけ`, closed.size >= 40 && hits.length >= 8 && hits.every(h => !closed.has(h.t)), hits.filter(h => closed.has(h.t)).map(h => h.f + ' ' + h.t).join(' / '));
const docs = hits.filter(h => h.t === 'documents');
T('2. 書類の削除は下書きだけ', docs.length >= 1 && docs.every(h => /status=eq\.下書き/.test(h.l)), docs.map(h => h.f).join());
let last = null; for (const f of fs.readdirSync(path.join(root, 'migrations')).filter(f => f.endsWith('.sql')).sort()) { const m = fs.readFileSync(path.join(root, 'migrations', f), 'utf8').replace(/--[^\n]*/g, '').match(/create\s+or\s+replace\s+function\s+(?:public\.)?portal_my_orders\s*\([\s\S]*?\$(\w*)\$[\s\S]*?\$\1\$/i); if (m) last = { f, s: m[0] }; }
T('3. portal_my_orders の最後の定義は notes / memo を返さず、伝票番号と can_invoice を返す', last && !/'notes'|'memo'/.test(last.s) && /'tracking_no'/.test(last.s) && /'can_invoice'/.test(last.s), last && last.f);
let pass = 0; for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (!ok && got ? '  [' + got + ']' : '')); if (ok) pass++; }
console.log(`\n${pass}/${results.length} passed`); process.exit(pass === results.length ? 0 : 1);
