/* 画面のコードが読み書きしている「表・列・関数」が、本番DBに本当にあるかを全件突き合わせる。
   2026-12-22: 放射能検査の「この検査日で記録する」が、individuals に無い updated_at を書こうとして
   毎回失敗していた。テストの通信はモックなので、無い列に書いても通ってしまっていた。
   ここでは画面を動かさず、コードを構文解析して tests/schema/public-schema.json と比べる。
   道具: acorn（NODE_PATH か /opt/node-tools/node_modules） */
const fs = require('fs'), path = require('path');
let acorn;
try { acorn = require('acorn'); } catch (e) { acorn = require('/opt/node-tools/node_modules/acorn'); }
const ROOT = path.resolve(__dirname, '../..');
const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/schema/public-schema.json'), 'utf8'));
const T = schema.tables, F = schema.functions;
const VERBOSE = process.argv.includes('-v');
const HOLE = '\u0001';

function walk(n, fn, parents = []) {
  if (!n || typeof n.type !== 'string') return;
  fn(n, parents);
  const p2 = parents.concat(n);
  for (const k in n) {
    const v = n[k];
    if (Array.isArray(v)) v.forEach(x => x && typeof x.type === 'string' && walk(x, fn, p2));
    else if (v && typeof v.type === 'string') walk(v, fn, p2);
  }
}
const isFn = n => /Function/.test(n.type);
const keyOf = p => p.key && !p.computed ? (p.key.name || String(p.key.value)) : null;

/* 文字列の式 → 候補の文字列（埋め込みは HOLE）。条件式は両方 */
function strs(n) {
  if (!n) return [''];
  if (n.type === 'Literal') return [String(n.value == null ? '' : n.value)];
  if (n.type === 'TemplateLiteral') {
    let out = [''];
    n.quasis.forEach((q, i) => {
      out = out.map(s => s + q.value.cooked);
      if (n.expressions[i]) {
        const e = n.expressions[i];
        const sub = e.type === 'ConditionalExpression' || e.type === 'Literal' || e.type === 'TemplateLiteral' ? strs(e) : [HOLE];
        out = out.flatMap(s => sub.map(x => s + x));
      }
    });
    return out.slice(0, 16);
  }
  if (n.type === 'BinaryExpression' && n.operator === '+') {
    const a = strs(n.left), b = strs(n.right);
    return a.flatMap(x => b.map(y => x + y)).slice(0, 16);
  }
  if (n.type === 'ConditionalExpression') return strs(n.consequent).concat(strs(n.alternate));
  return [HOLE];
}

/* 書き込む中身の式 → 列名。分からないときは unknown=true */
function keysOf(n, parents, depth = 0) {
  const r = { keys: new Set(), unknown: false };
  const add = o => { o.keys.forEach(k => r.keys.add(k)); r.unknown = r.unknown || o.unknown; };
  if (!n || depth > 5) { r.unknown = true; return r; }
  if (n.type === 'ObjectExpression') {
    n.properties.forEach(p => {
      if (p.type === 'SpreadElement') add(keysOf(p.argument, parents, depth + 1));
      else { const k = keyOf(p); if (k) r.keys.add(k); else r.unknown = true; }
    });
  } else if (n.type === 'ArrayExpression') n.elements.forEach(e => e && add(keysOf(e.type === 'SpreadElement' ? e.argument : e, parents, depth + 1)));
  else if (n.type === 'ConditionalExpression') { add(keysOf(n.consequent, parents, depth + 1)); add(keysOf(n.alternate, parents, depth + 1)); }
  else if (n.type === 'LogicalExpression') { add(keysOf(n.right, parents, depth + 1)); if (n.operator !== '&&') add(keysOf(n.left, parents, depth + 1)); }
  else if (n.type === 'Literal') { /* null など */ }
  else if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.property.name === 'map' && n.arguments[0] && isFn(n.arguments[0])) {
    const f = n.arguments[0];
    if (f.body.type !== 'BlockStatement') add(keysOf(f.body, parents.concat(n, f), depth + 1));
    else { let any = false; walk(f.body, (x, ps) => { if (x.type === 'ReturnStatement' && !ps.some(isFn)) { any = true; add(keysOf(x.argument, parents.concat(n, f, f.body), depth + 1)); } }); if (!any) r.unknown = true; }
  } else if (n.type === 'Identifier') {
    // いちばん内側の関数から順に、宣言と「x.列 = 」「x['列'] = 」「x.push({...})」を集める
    const scopes = parents.filter(p => isFn(p) || p.type === 'Program').reverse();
    let found = false;
    for (const s of scopes) {
      walk(s, (x, ps) => {
        if (x.type === 'VariableDeclarator' && x.id.name === n.name && x.init) {
          const own = [s].concat(ps).filter(isFn).pop() || s;
          if (own !== s && !parents.includes(own)) return;
          found = true; add(keysOf(x.init, [s].concat(ps), depth + 1));
        }
      });
      if (!found) continue;
      walk(s, x => {
        if (x.type === 'AssignmentExpression' && x.left.type === 'MemberExpression' && x.left.object.name === n.name) {
          const k = x.left.computed ? (x.left.property.type === 'Literal' ? String(x.left.property.value) : null) : x.left.property.name;
          if (k) r.keys.add(k); else r.unknown = true;
        }
        if (x.type === 'CallExpression' && x.callee.type === 'MemberExpression' && x.callee.object.name === n.name && x.callee.property.name === 'push')
          x.arguments.forEach(a => add(keysOf(a, parents, depth + 1)));
      });
      break;
    }
    if (!found) r.unknown = true;
  } else r.unknown = true;
  return r;
}

/* 'a=eq.1&select=b,c(d,e)&order=f.desc' → 参照している [表, 列] */
const CTRL = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
function splitTop(s) { const o = []; let d = 0, c = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { o.push(c); c = ''; } else c += ch; } if (c) o.push(c); return o; }
function selCols(table, s, out) {
  splitTop(s).forEach(it => {
    it = it.trim(); if (!it || it === '*' || it.includes(HOLE)) return;
    const m = it.match(/^(?:([\w]+):)?([\w]+)(?:!\w+)*(?:!inner)?\((.*)\)$/s);
    if (m) { if (T[m[2]]) selCols(m[2], m[3], out); return; }
    const c = it.replace(/^\w+:(?!:)/, '').replace(/::\w+$/, '').replace(/->.*$/, '');
    if (/^\w+$/.test(c)) out.push([table, c]);
  });
}
function queryCols(table, q) {
  const out = [];
  q.replace(/^\?/, '').split('&').forEach(kv => {
    const i = kv.indexOf('='); if (i < 0) return;
    const k = kv.slice(0, i), v = kv.slice(i + 1);
    if (k.includes(HOLE)) return;
    if (k === 'select') selCols(table, v, out);
    else if (k === 'order') v.split(',').forEach(o => { const c = o.split('.')[0]; if (/^\w+$/.test(c)) out.push([table, c]); });
    else if (k === 'or' || k === 'and') (v.match(/(?:^\(|,|\()(\w+)\.(?:not\.)?(?:eq|neq|is|gt|gte|lt|lte|like|ilike|in)\./g) || []).forEach(x => out.push([table, x.replace(/^[(,]+/, '').split('.')[0]]));
    else if (k === 'on_conflict') v.split(',').forEach(c => /^\w+$/.test(c) && out.push([table, c]));
    else if (!CTRL.has(k)) { const c = k.split('.').length === 1 ? k.replace(/->.*$/, '') : null; if (c && /^\w+$/.test(c)) out.push([table, c]); }
  });
  return out;
}

const pairs = new Set();
const bad = [], stat = { files: 0, reads: 0, writes: 0, rpcs: 0, unknown: 0 };
const files = fs.readdirSync(ROOT).filter(f => /\.(html|js)$/.test(f));
for (const f of files) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const blocks = [];
  if (f.endsWith('.js')) blocks.push([0, src]);
  else for (const m of src.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/type=["'](?!text\/javascript|module)/.test(m[1])) continue;
    blocks.push([src.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1, m[2]]);
  }
  stat.files++;
  const fileOrder = /function sb\(table/.test(src) ? 'table' : 'method';   // recipes.js は index.html の sb（method が先）を使う
  for (const [off, code] of blocks) {
    let ast;
    try { ast = acorn.parse(code, { ecmaVersion: 'latest', locations: true, allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true }); }
    catch (e) { bad.push(`${f}:${off + (e.loc ? e.loc.line : 0)} 構文エラー ${e.message}`); continue; }
    walk(ast, (n, ps) => {
      if (n.type !== 'CallExpression' || n.callee.type !== 'Identifier') return;
      const at = `${f}:${off + n.loc.start.line}`, a = n.arguments, name = n.callee.name;
      if (/^(rpc|sbRpc)$/.test(name) && a[0]) {
        strs(a[0]).forEach(fn => {
          if (fn.includes(HOLE) || !fn) return;
          stat.rpcs++;
          if (!F[fn]) { bad.push(`${at} 関数 ${fn} がDBに無い`); return; }
          if (a[1]) { const k = keysOf(a[1], ps); k.keys.forEach(x => { if (!F[fn].some(s => s.includes(x))) bad.push(`${at} 関数 ${fn} に引数 ${x} が無い`); }); }
        });
        return;
      }
      if (!/^(sb|sbOnce)$/.test(name) || a.length < 1) return;
      const order = fileOrder;
      const tN = order === 'method' ? a[1] : a[0], qN = order === 'method' ? a[3] : a[1];
      const mN = order === 'method' ? a[0] : a[2], bN = order === 'method' ? a[2] : a[3];
      const method = mN ? strs(mN)[0] : 'GET';
      const tables = strs(tN).filter(t => t && !t.includes(HOLE));
      if (!tables.length) { stat.unknown++; return; }
      tables.forEach(raw => {
        const t = raw.split('?')[0].replace(/^\//, '');
        if (t.startsWith('rpc/')) {
          const fn = t.slice(4); stat.rpcs++;
          if (!F[fn]) bad.push(`${at} 関数 ${fn} がDBに無い`);
          else if (bN) keysOf(bN, ps).keys.forEach(x => { if (!F[fn].some(s => s.includes(x))) bad.push(`${at} 関数 ${fn} に引数 ${x} が無い`); });
          return;
        }
        if (!T[t]) { bad.push(`${at} 表 ${t} がDBに無い`); return; }
        const cols = [];
        let qs = strs(qN);
        if (qN && qN.type === 'Identifier') { // 直前で組み立てた変数
          const s = ps.filter(isFn).pop() || ps[0]; qs = [];
          walk(s, x => { if (x.type === 'VariableDeclarator' && x.id.name === qN.name && x.init) qs.push(...strs(x.init)); if (x.type === 'AssignmentExpression' && x.left.name === qN.name) qs.push(...strs(x.right)); });
        }
        qs.forEach(q => cols.push(...queryCols(t, q)));
        pairs.add(method + ' ' + t + ' ' + f);
        if (method === 'GET') stat.reads++;
        else {
          stat.writes++;
          if (bN && !(bN.type === 'Literal' && bN.value === null)) {
            const k = keysOf(bN, ps); if (k.unknown) { stat.unknown++; if (VERBOSE) console.log('  ? 一部読み取れない', at, method, t); }
            k.keys.forEach(c => cols.push([t, c]));
          }
        }
        new Set(cols.map(c => c.join('.'))).forEach(tc => { const [tt, c] = tc.split('.'); if (!T[tt].includes(c)) bad.push(`${at} ${method} ${tt} に列 ${c} が無い`); });
      });
    });
  }
}
if (process.argv.includes('--pairs')) { console.log([...pairs].sort().join('\n')); process.exit(0); }
console.log(`画面 ${stat.files} / 読み ${stat.reads} / 書き ${stat.writes} / 関数 ${stat.rpcs}（中身の一部が読み取れない書き ${stat.unknown}）`);
// 画面が先に出ていて、DB側の適用（承認）を待っている関数。適用したらここから消し、public-schema.json に足す
const WAITING = {
  public_voices_feed: '声の一覧。無い間は別の関数で表示する（スタンプと捕獲地が出ない）。migrations/20261129_public_voices_feed.sql',
  staff_members_private: 'スタッフの賃金・電話などを読む。マージの前に migrations/20261225_1_staff_private_rpc.sql を適用する',
  staff_member_save: 'スタッフの登録・変更。同上',
};
const all = [...new Set(bad)], waiting = b => Object.keys(WAITING).find(f => b.endsWith(`関数 ${f} がDBに無い`));
all.filter(waiting).forEach(b => console.log('適用待ち', b, '—', WAITING[waiting(b)]));
Object.keys(WAITING).filter(f => F[f]).forEach(f => bad.push(`WAITING の ${f} はもうDBにある。一覧から消す`));
const uniq = [...new Set(bad)].filter(b => !waiting(b));
uniq.forEach(b => console.log('NG', b));
if (stat.reads < 300 || stat.writes < 150) { console.log('NG 突き合わせた件数が少なすぎる（解析が効いていない）'); process.exit(1); }
console.log(uniq.length ? `\n${uniq.length}件 NG` : 'ok 画面が読み書きする表・列・関数はすべてDBにある');
process.exit(uniq.length ? 1 : 0);
