// メモリの中の小さな Supabase。書いたものが次の読み込みに出る。
//   本番と同じく「無い列」を書く・読むと 400 を返す（tests/schema/public-schema.json）。
//   2026-12-22: 何でも 200 を返すモックだったため、無い列（individuals.updated_at）に書いて毎回失敗する画面をテストが見逃していた。
const fs = require('fs'), path = require('path');
const T = JSON.parse(fs.readFileSync(path.join(__dirname, '../../schema/public-schema.json'), 'utf8')).tables;
let seq = 0; const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const like = p => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*') + '$', 'i');
function one(v, op) {
  let m, neg = false; if ((m = op.match(/^not\.(.*)$/s))) { neg = true; op = m[1]; }
  const i = op.indexOf('.'), k = op.slice(0, i), a = op.slice(i + 1); let r;
  if (k === 'is') r = a === 'null' ? v == null : String(v) === a;
  else if (v == null) r = false;
  else if (k === 'eq') r = String(v) === a; else if (k === 'neq') r = String(v) !== a;
  else if (k === 'gte') r = v >= a; else if (k === 'lte') r = v <= a; else if (k === 'gt') r = v > a; else if (k === 'lt') r = v < a;
  else if (k === 'like' || k === 'ilike') r = like(a).test(String(v));
  else if (k === 'in') r = a.replace(/^\(|\)$/g, '').split(',').map(x => x.replace(/^"|"$/g, '')).includes(String(v));
  else throw new Error('mem-supabase: 未対応の条件 ' + op);
  return neg ? !r : r;
}
function make(db, opts = {}) {
  const log = [];
  const bad = (t, c) => ({ status: 400, body: { code: 'PGRST204', message: `Could not find the '${c}' column of '${t}' in the schema cache` } });
  function handle(method, url, bodyText) {
    const u = new URL(url), t = decodeURIComponent(u.pathname.split('/rest/v1/')[1] || ''), body = bodyText ? JSON.parse(bodyText) : null;
    log.push({ method, t, q: decodeURIComponent(u.search), body });
    if (opts.fail && opts.fail(method, t, body, decodeURIComponent(u.search))) return { status: 500, body: { message: 'テスト用の失敗' } };
    if (t.startsWith('rpc/')) { const f = (opts.rpc || {})[t.slice(4)]; return f ? { status: 200, body: f(body || {}) } : { status: 200, body: null }; }
    if (!T[t]) return { status: 404, body: { message: '表が無い ' + t } };
    const rows = db[t] = db[t] || [];
    const cond = []; let sel = null, order = null, limit = Infinity;
    for (const [k, v] of u.searchParams) {
      if (k === 'select') sel = v; else if (k === 'order') order = v; else if (k === 'limit') limit = +v; else if (['offset', 'on_conflict'].includes(k)) ;
      else if (k === 'or') { const parts = v.slice(1, -1).match(/[^,(]+(?:\([^)]*\))?[^,]*/g); cond.push(r => parts.some(p => { const i = p.indexOf('.'); return one(r[p.slice(0, i)], p.slice(i + 1)); })); }
      else if (k.includes('.')) { const [rel, c] = k.split('.'); cond.push(r => (r[rel] || []).some ? (r[rel] || []).some(x => one(x[c], v)) : one((r[rel] || {})[c], v)); }
      else { if (!T[t].includes(k)) return bad(t, k); cond.push(r => one(r[k], v)); }
    }
    if (sel) for (const c of sel.replace(/\w+(!\w+)*\([^()]*(\([^()]*\))?[^()]*\)/g, '').split(',').map(x => x.trim()).filter(x => x && x !== '*')) if (!T[t].includes(c.replace(/^\w+:/, ''))) return bad(t, c);
    if (method === 'POST') {
      const add = (Array.isArray(body) ? body : [body]);
      for (const r of add) for (const c in r) if (!T[t].includes(c)) return bad(t, c);
      const made = add.map(r => Object.assign({ id: uuid(), created_at: new Date().toISOString() }, r));
      if (t === 'inventory') for (const r of made) { if (rows.some(x => x.ident_code === r.ident_code)) return { status: 409, body: { code: '23505', message: 'duplicate key value violates unique constraint' } }; r.scan_code = r.scan_code || String(10000000 + ++seq); }
      rows.push(...made); return { status: 201, body: made };
    }
    let hit = rows.filter(r => cond.every(f => f(r)));
    if (method === 'PATCH') { for (const c in body) if (!T[t].includes(c)) return bad(t, c); hit.forEach(r => Object.assign(r, body)); return { status: 200, body: hit }; }
    if (method === 'DELETE') { db[t] = rows.filter(r => !hit.includes(r)); return { status: 200, body: hit }; }
    if (order) { const [c, d] = order.split(',')[0].split('.'); hit = hit.slice().sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (d === 'desc' ? -1 : 1)); }
    return { status: 200, body: hit.slice(0, limit) };
  }
  const route = r => {
    const u = r.request().url(), m = r.request().method();
    if (u.startsWith('file:') || u.startsWith('data:') || u.startsWith('blob:')) return r.continue();
    if (/jsdelivr|cdn|unpkg/.test(u)) return r.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.JsBarcode=window.JsBarcode||function(){};' });
    if (!/\/rest\/v1\//.test(u)) return r.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    if (m === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const x = handle(m, u, r.request().postData());
    return r.fulfill({ status: x.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'content-range': `0-${(x.body || []).length || 0}/*` }, body: JSON.stringify(x.body) });
  };
  return { route, log, db, handle };
}
module.exports = { make };
