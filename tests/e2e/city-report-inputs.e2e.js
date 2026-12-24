// 市役所提出（月次業務報告書）: 打合せ記録簿・収支状況をアプリのデータから Excel に転記する（2026-09-18）
//   それまで「4打ち合わせ記録簿」「6収支状況」は Excel 上で手で仕上げていた。
//   1. 入力欄: 対象月の打合せ記録と収支を読み込み、保存は city_report_inputs に month×kind で upsert
//   2. Excel: 打合せ記録簿に 回・実施日・場所・出席者・方式・協議事項（長文は行の高さを広げる）を転記
//   3. Excel: 収支状況は「対象月の1か月前」の月次損益（2026-10-08 沖: 売上は対象月の1か月前までのもの）。
//      見出し（B1・目次）もその月。その月の収支が無ければ空欄にして画面に出す（別の月で代用しない）
//   4. 打合せ記録が無い月はテンプレートのまま（壊さない）
//   5. （2026-12-16）協議事項が1枠に収まらないときは、1ページ目と同じ書式のページを複製して続きを流し込む
//      （追番 1／2・2／2、改ページ、見出しも各ページに）。業務日誌の特筆事項に、市役所MTG・放射能検査・産廃搬出・
//      施設チェック要改善・退勤時の特記事項（daily_report_notes）が入り、読めなかったものは画面に出す
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');

const ROOT = '/home/user/tateyama-gibier';
const MEETING = { month: '2026-08', kind: 'meeting', source: '農水産課 議事録メール', updated_at: '2026-09-18T00:00:00Z', data: {
  no: 5, date: '2026-08-19', time: '15:00〜16:30', place: '館山市役所　4号館2階南側会議室', method: '会議',
  client_attendees: '農水産課　土佐主事／吉原係長、中村主事', contractor_attendees: '合同会社アルコ　沖',
  items: ['①先月の状況・今後の予測', '・7月の捕獲頭数は120頭（うち南房総市60頭）となり、搬入頭数としては過去最高を記録。', '', '④その他', '・広域搬入について: 当初の予定どおり南房総市の従事者になる方法を進める（沖氏確認済）。'].concat(Array.from({ length: 30 }, (_, i) => `・協議事項の行 ${i + 1}（長文でも切れないように行の高さを広げる）`)).join('\n'),
  next: '令和8年9月16日（水）15:00〜' } };
const PL7 = { month: '2026-07', kind: 'pl', source: '千葉トラスト会計 R8.7', updated_at: '2026-09-18T00:00:00Z', data: { '売上高': 3321050, '仕入髙': 67101, '役員報酬': 90000, '給与手当': 225000, '雑給': 662115, '法定福利費': 223560, '外注費': 431913, '旅費交通費': 81874, '通信費': 39593, '交際費': 49300, '地代家賃': 35000, '保険料': 16300, '水道光熱費': 11353, '燃料費': 88393, '消耗品費': 130110, '荷造包装費': 142714, '諸会費': 36810, '管理諸費': 22000, '書籍費': 8250, '雑費': 170237 } };
const PL4 = { month: '2026-04', kind: 'pl', source: 'R8.7（4月列）', updated_at: '2026-09-18T00:00:00Z', data: { '売上高': 3669421, '仕入髙': 76451, '雑費': 124140 } };

// 無圧縮ZIP（makeZip）を読む: セントラルディレクトリからエントリ名と生データを取り出す
function unzipStored(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  const count = buf.readUInt16LE(eocd + 10); let off = buf.readUInt32LE(eocd + 16); const files = {};
  for (let n = 0; n < count; n++) {
    const method = buf.readUInt16LE(off + 10), compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28), extraLen = buf.readUInt16LE(off + 30), cmtLen = buf.readUInt16LE(off + 32), lho = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    const lnl = buf.readUInt16LE(lho + 26), lel = buf.readUInt16LE(lho + 28), start = lho + 30 + lnl + lel;
    files[name] = method === 0 ? buf.slice(start, start + compSize) : require('zlib').inflateRawSync(buf.slice(start, start + compSize));
    off += 46 + nameLen + extraLen + cmtLen;
  }
  return files;
}
function sheetXml(files, name) {
  const wb = files['xl/workbook.xml'].toString('utf8'), rels = files['xl/_rels/workbook.xml.rels'].toString('utf8');
  const rid = (wb.match(new RegExp('<sheet[^>]*name="' + name + '"[^>]*>')) || [''])[0].match(/r:id="([^"]+)"/)[1];
  const target = rels.match(new RegExp('<Relationship[^>]*Id="' + rid + '"[^>]*>'))[0].match(/Target="([^"]+)"/)[1];
  return files['xl/' + target.replace(/^\//, '').replace(/^xl\//, '')].toString('utf8');
}
function cell(xml, ref) {
  const m = xml.match(new RegExp('<c r="' + ref + '"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)'));
  if (!m) return undefined;
  if (!m[2]) return null;
  const t = m[2].match(/<t[^>]*>([\s\S]*?)<\/t>/); if (t) return t[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  const v = m[2].match(/<v>([\s\S]*?)<\/v>/); if (v) return Number(v[1]);
  return m[2].includes('<f>') ? 'F' : null;
}
function rowHt(xml, r) { const m = xml.match(new RegExp('<row r="' + r + '"[^>]*>')); const h = m && m[0].match(/ht="([^"]+)"/); return h ? Number(h[1]) : null; }

(async () => {
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
    try { const b = fs.readFileSync(path.join(ROOT, p)); r.setHeader('content-type', p.endsWith('.xlsx') ? 'application/octet-stream' : 'text/html; charset=utf-8'); r.end(b); } catch (e) { r.statusCode = 404; r.end('nf'); }
  }).listen(9107);
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.addInitScript(() => { try { sessionStorage.setItem('tg_role_v1', 'admin'); sessionStorage.setItem('tg_access_v1', 'ok'); } catch (e) {}
    window.__blobs = []; URL.createObjectURL = b => { window.__blobs.push(b); return 'blob:test'; }; URL.revokeObjectURL = () => {}; HTMLAnchorElement.prototype.click = function () {}; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const posts = [];
  await page.route('**/rest/v1/**', r => {
    const u = decodeURIComponent(r.request().url()), m = r.request().method();
    const J = x => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
    if (/\/attendance/.test(u)) {
      // 8月: 8/5 解体側は今泉が最後（17:10）、カット側は白石。8/6 は沖と田口だけ → 沖。8/8（土）は大橋・黒川（吉田は未打刻なので後ろ）
      return J(/2026-08-01/.test(u) ? [
        { work_date: '2026-08-05', staff_id: 's1', staff_name: '大和田薫', clock_in: '08:00', clock_out: '16:00' },
        { work_date: '2026-08-05', staff_id: 's2', staff_name: '今泉貴雄', clock_in: '08:00', clock_out: '17:10' },
        { work_date: '2026-08-05', staff_id: 's3', staff_name: '白石秀一', clock_in: '08:00', clock_out: '17:30' },
        { work_date: '2026-08-05', staff_id: 's4', staff_name: '田口和利', clock_in: '08:00', clock_out: '17:30' },
        { work_date: '2026-08-05', staff_id: 's5', staff_name: '沖浩志', clock_in: '08:00', clock_out: '18:00' },
        { work_date: '2026-08-06', staff_id: 's4', staff_name: '田口和利', clock_in: '08:00', clock_out: '17:30' },
        { work_date: '2026-08-06', staff_id: 's5', staff_name: '沖浩志', clock_in: '08:00', clock_out: '17:30' },
        { work_date: '2026-08-08', staff_id: 's6', staff_name: '大橋直人', clock_in: '08:00', clock_out: '12:40' },
        { work_date: '2026-08-08', staff_id: 's1', staff_name: '大和田薫', clock_in: '08:00', clock_out: '12:00' },
        { work_date: '2026-08-08', staff_id: 's7', staff_name: '吉田友美', clock_in: '08:00', clock_out: null },
        { work_date: '2026-08-08', staff_id: 's8', staff_name: '黒川珠絵', clock_in: '08:00', clock_out: '13:00' },
        // 8/12（架空）: 解体側は川島が最後（竹内より遅い）、カット側は石田（2026-12-16 追加の担当）
        { work_date: '2026-08-12', staff_id: 's9', staff_name: '川島テスト', clock_in: '08:00', clock_out: '17:00' },
        { work_date: '2026-08-12', staff_id: 's10', staff_name: '竹内テスト', clock_in: '08:00', clock_out: '16:00' },
        { work_date: '2026-08-12', staff_id: 's11', staff_name: '石田テスト', clock_in: '08:00', clock_out: '17:20' },
      ] : []);
    }
    if (/daily_report_notes/.test(u)) {
      if (global.__notesFail) return r.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"42P01","message":"relation does not exist"}' });
      return J(/2026-08-01/.test(u) ? [{ note_date: '2026-08-23', note: '解体体験（5名）', author: '沖浩志', created_at: '2026-08-23T09:00:00Z' }, { note_date: '2026-08-23', note: '取材（地元紙）', author: '沖浩志', created_at: '2026-08-23T10:00:00Z' }] : []);
    }
    // 8/2（日）に2頭、8/3 に1頭。通し番号 102 が抜けている（検算で気づけるか）
    if (/\/individuals\?capture_date/.test(u) && /2026-08-01/.test(u)) return J([['2026-08-02', 100], ['2026-08-02', 101], ['2026-08-03', 103]].map(([d, n]) => ({ capture_date: d, intake_status: null, label_id: 'TGC-08-T' + n, serial_number: n })));
    if (/radiation_result_date/.test(u)) return J(/2026-08-01/.test(u) ? [{ radiation_result_date: '2026-08-07', radiation_result: '検出下限値以下' }, { radiation_result_date: '2026-08-07', radiation_result: '検出下限値以下' }] : []);
    if (/waste_weighings/.test(u)) return J(/2026-08-01/.test(u) ? [{ weighed_on: '2026-08-12', net_kg: 410.5 }] : []);
    if (/facility_check_logs/.test(u) && /result=eq/.test(u)) return J(/2026-08-01/.test(u) ? [{ check_date: '2026-08-05', room: '冷蔵・冷凍庫', item: 'ユニット冷蔵庫', note: '庫内5℃' }] : []);
    if (/cleaning_logs/.test(u)) {
      // 8/7 は勤怠が無い → 清掃アプリの記録で補う
      return J(/2026-08-01/.test(u) ? [{ room: '解体室', staff_name: '相川武士', cleaned_at: '2026-08-07T08:00:00+09:00' }] : []);
    }
    if (/facility_check_logs/.test(u)) {
      // 8月: 8/5 に冷凍ストッカー1 = -19、ユニット冷蔵庫は 5℃で要改善。それ以外の日は記録なし
      return J(/2026-08-01/.test(u) ? [{ check_date: '2026-08-05', item: '冷凍ストッカー1', value: '-19', result: '可' }, { check_date: '2026-08-05', item: 'ユニット冷蔵庫', value: '5', result: '要改善' }, { check_date: '2026-08-06', item: '冷凍庫1（ホシザキ）', value: '-17', result: '可' }] : []);
    }
    if (/city_report_inputs/.test(u)) {
      if (m === 'POST') { posts.push({ url: u, prefer: r.request().headers()['prefer'], body: JSON.parse(r.request().postData() || '{}') }); return J([{}]); }
      const mm = u.match(/month=eq\.(\d{4}-\d{2})/), le = u.match(/month=lte\.(\d{4}-\d{2})/);
      if (mm) return J([MEETING, PL7, PL4].filter(x => x.month === mm[1]));
      if (le) return J([PL7, PL4].filter(x => x.month <= le[1]).sort((a, b) => b.month < a.month ? -1 : 1).slice(0, 1));
      return J([]);
    }
    return J([]);
  });
  await page.route('**/auth/**', r => r.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.goto('http://localhost:9107/index.html'); await page.waitForTimeout(700);
  const results = []; const T = (n, ok, got) => results.push([n, ok, got == null ? '' : String(got)]);
  const setMonth = m => page.evaluate(m => { document.getElementById('city-report-month').value = m; }, m);
  const excel = async m => { await setMonth(m); await page.evaluate(() => cityReportExcel()); await page.waitForTimeout(300);
    const b64 = await page.evaluate(async () => { const b = window.__blobs.pop(); const ab = await new Response(b).arrayBuffer(); let s = ''; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); });
    return unzipStored(Buffer.from(b64, 'base64')); };

  // 1) 入力欄: 2026-08 を開くと打合せ記録が入り、収支は1か月前の 7月分 が入る
  await setMonth('2026-08');
  await page.evaluate(() => { const d = document.getElementById('city-inputs'); d.open = true; return cityInputsLoad(); }); await page.waitForTimeout(400);
  const ui = await page.evaluate(() => ({ no: document.getElementById('ci-m-no').value, date: document.getElementById('ci-m-date').value, items: document.getElementById('ci-m-items').value.slice(0, 20), state: document.getElementById('city-inputs-state').textContent, note: document.getElementById('ci-pl-note').textContent, sum: document.getElementById('ci-pl-sum').textContent, sales: document.querySelector('#ci-pl-grid .ci-pl[data-k="売上高"]').value }));
  T('入力欄: 打合せ記録（第5回・8/19）が読み込まれる', ui.no === '5' && ui.date === '2026-08-19' && /先月の状況/.test(ui.items), JSON.stringify(ui));
  T('入力欄: 8月の報告書には1か月前の 7月分 の収支を表示し、その旨を案内', /2026\/07/.test(ui.note) && /1か月前/.test(ui.note) && ui.sales === '3321050', ui.note);
  T('入力欄: 営業損益 ¥789,427（損益計算書と一致）', /営業損益 ¥789,427/.test(ui.sum) && /販管費計 ¥2,464,522/.test(ui.sum), ui.sum);
  T('状態表示: 打合せ ✓ / 収支（7月分） ✓', /打合せ ✓/.test(ui.state) && /収支（7月分） ✓/.test(ui.state), ui.state);

  // 2) 保存は month×kind の upsert
  await page.evaluate(() => { document.getElementById('ci-m-next').value = '令和8年9月16日（水）'; return cityInputsSave('meeting'); }); await page.waitForTimeout(300);
  T('打合せ記録の保存: on_conflict=month,kind で merge-duplicates', posts.length === 1 && /on_conflict=month,kind/.test(posts[0].url) && /merge-duplicates/.test(posts[0].prefer) && posts[0].body.month === '2026-08' && posts[0].body.kind === 'meeting' && posts[0].body.data.no === 5 && posts[0].body.data.next === '令和8年9月16日（水）', JSON.stringify(posts[0] && posts[0].body).slice(0, 200));
  await page.evaluate(() => { document.querySelector('#ci-pl-grid .ci-pl[data-k="売上高"]').value = '1000000'; return cityInputsSave('pl'); }); await page.waitForTimeout(300);
  T('収支の保存: 1か月前（2026-07）の pl として保存される（報告月で保存しない）', posts.length === 2 && posts[1].body.month === '2026-07' && posts[1].body.kind === 'pl' && posts[1].body.data['売上高'] === 1000000 && posts[1].body.data['雑費'] === 170237, JSON.stringify(posts[1] && posts[1].body.data).slice(0, 120));

  // 3) Excel（2026-08）: 打合せ記録簿と収支状況が転記される
  const f8 = await excel('2026-08');
  const mt = sheetXml(f8, '4打ち合わせ記録簿'), pl = sheetXml(f8, '6収支状況'), idx = sheetXml(f8, '目次');
  T('打合せ記録簿: 第5回・実施日（和暦＋曜日＋時間）・場所', cell(mt, 'B4') === '第5回' && cell(mt, 'J7') === '令和8年8月19日（水） 15:00〜16:30' && cell(mt, 'J8') === '館山市役所　4号館2階南側会議室', [cell(mt, 'B4'), cell(mt, 'J7'), cell(mt, 'J8')].join(' | '));
  T('打合せ記録簿: 出席者（発注者側・受託者側）と方式', /土佐主事/.test(cell(mt, 'D7')) && cell(mt, 'D9') === '合同会社アルコ　沖' && cell(mt, 'J9') === '会議', [cell(mt, 'D7'), cell(mt, 'D9'), cell(mt, 'J9')].join(' | '));
  const items = (cell(mt, 'B11') || '') + '\n' + (cell(mt, 'B42') || '');
  T('打合せ記録簿: 協議事項が本文のまま入り、末尾に次回開催', /①先月の状況/.test(items) && /広域搬入/.test(items) && /次回開催: 令和8年9月16日/.test(items), (items || '').slice(-60));
  T('打合せ記録簿: 1枠（30行）に収まらないので2ページに分け、追番 1／2・2／2', cell(mt, 'J4') === '1／2' && cell(mt, 'J35') === '2／2' && /（次頁へ続く）$/.test(cell(mt, 'B11')) && /次回開催: 令和8年9月16日/.test(cell(mt, 'B42')), [cell(mt, 'J4'), cell(mt, 'J35'), (cell(mt, 'B42') || '').slice(-30)].join(' | '));
  T('打合せ記録簿: 2ページ目にも見出し（第5回・実施日・場所・出席者）', cell(mt, 'B35') === '第5回' && cell(mt, 'J38') === '令和8年8月19日（水） 15:00〜16:30' && cell(mt, 'J39') === '館山市役所　4号館2階南側会議室' && /土佐主事/.test(cell(mt, 'D38')) && cell(mt, 'B33') === '打合せ記録簿', [cell(mt, 'B35'), cell(mt, 'J38'), cell(mt, 'B33')].join(' | '));
  T('打合せ記録簿: 2ページ目の結合セル（B42:K62）と改ページ（31行目の後）・行の高さは1ページ目と同じ', /<mergeCell ref="B42:K62"\/>/.test(mt) && /<rowBreaks count="1"[^>]*><brk id="31"/.test(mt) && rowHt(mt, 42) === rowHt(mt, 11) && !/<row r="12"[^>]*\sht="[^"]*"[^>]*\sht="/.test(mt), `ht42=${rowHt(mt, 42)} ht11=${rowHt(mt, 11)} merge=${/B42:K62/.test(mt)} brk=${(mt.match(/<rowBreaks[^>]*>.{0,60}/) || [''])[0]}`);
  T('打合せ記録簿: 本文は枠の幅（全角52字）で折り返し、1ページ30行以内', cell(mt, 'B11').split('\n').length <= 31 && cell(mt, 'B11').split('\n').every(l => l.length <= 52), cell(mt, 'B11').split('\n').length);
  // 業務日誌の特筆事項
  const nj = sheetXml(f8, '1業務日誌');
  T('特筆事項: 8/19 は市役所定例ミーティング（第5回）', /市役所定例ミーティング（第5回） 15:00〜16:30/.test(cell(nj, 'E21')), cell(nj, 'E21'));
  T('特筆事項: 8/7 放射能検査の判明・8/12 産廃搬出・8/5 施設チェック要改善', /放射性物質検査 結果判明 2頭（全頭 検出下限値以下）/.test(cell(nj, 'E9')) && /産廃搬出 411kg/.test(cell(nj, 'E14')) && /施設チェック要改善: ユニット冷蔵庫（庫内5℃）/.test(cell(nj, 'E7')), [cell(nj, 'E9'), cell(nj, 'E14'), cell(nj, 'E7')].join(' | '));
  T('特筆事項: 8/23 は退勤時に書いた2件を並べる。何もない日は空白1字', cell(nj, 'E25') === '解体体験（5名）／取材（地元紙）' && cell(nj, 'E4') === ' ', [cell(nj, 'E25'), JSON.stringify(cell(nj, 'E4'))].join(' | '));
  T('収支状況: 8月の報告書は1か月前の 7月分（B1=7月）を転記、目次も「収支（令和8年7月分）」', cell(pl, 'B1') === '7月' && cell(pl, 'A1') === '令和8年度' && cell(idx, 'C15') === '収支（令和8年7月分）', [cell(pl, 'B1'), cell(idx, 'C15')].join(' | '));
  T('収支状況: 売上高 3,321,050・仕入 67,101・外注費 431,913・雑費 170,237', cell(pl, 'B2') === 3321050 && cell(pl, 'B4') === 67101 && cell(pl, 'B13') === 431913 && cell(pl, 'B34') === 170237, [cell(pl, 'B2'), cell(pl, 'B4'), cell(pl, 'B13'), cell(pl, 'B34')].join(' | '));
  T('収支状況: 無い科目（福利厚生費 B12・雑収入 B38）は空欄、式（B35・B42）は残る', cell(pl, 'B12') === null && cell(pl, 'B38') === null && cell(pl, 'B35') === 'F' && cell(pl, 'B42') === 'F', [cell(pl, 'B12'), cell(pl, 'B38'), cell(pl, 'B35')].join(' | '));

  // 3b) 点検保守: 異常なし（○）が既定。冷蔵・冷凍庫は上段○・下段に温度（記録があればその値、無ければ既定値）。苦情は「なし」
  const ck = sheetXml(f8, '2点検保守等実施記録'), cp = sheetXml(f8, '5苦情及びその対応');
  T('点検保守: 設備行は31日ぶん○（8/31 = AG列）', cell(ck, 'C3') === '○' && cell(ck, 'AG3') === '○' && cell(ck, 'AG33') === '○', [cell(ck, 'C3'), cell(ck, 'AG3'), cell(ck, 'AG33')].join(' | '));
  T('冷凍ストッカー1: 8/5 は記録の -19、他の日は既定値 -20、上段は○', cell(ck, 'G35') === -19 && cell(ck, 'C35') === -20 && cell(ck, 'AG35') === -20 && cell(ck, 'G34') === '○' && cell(ck, 'C34') === '○', [cell(ck, 'G35'), cell(ck, 'C35'), cell(ck, 'AG35'), cell(ck, 'G34')].join(' | '));
  T('ユニット冷蔵庫: 8/5 は要改善 → 上段△・下段 5、他の日は○・-1', cell(ck, 'G20') === '△' && cell(ck, 'G21') === 5 && cell(ck, 'C20') === '○' && cell(ck, 'C21') === -1, [cell(ck, 'G20'), cell(ck, 'G21'), cell(ck, 'C20'), cell(ck, 'C21')].join(' | '));
  T('冷凍庫(ホシザキ): アプリの「冷凍庫1（ホシザキ）」の記録 8/6 = -17 を拾い、他は -18', cell(ck, 'H41') === -17 && cell(ck, 'C41') === -18 && cell(ck, 'C47') === -20 && cell(ck, 'C39') === -60, [cell(ck, 'H41'), cell(ck, 'C41'), cell(ck, 'C47'), cell(ck, 'C39')].join(' | '));
  T('苦情: 「令和8年8月の苦情はありません」', cell(cp, 'B4') === '－' && cell(cp, 'E4') === '令和8年8月の苦情はありません', [cell(cp, 'B4'), cell(cp, 'E4')].join(' | '));

  // 3b2) 休みの日曜は空欄。受入や特筆事項のある日曜は、ふつうの日と同じに出す（2026-12-24: 手で消していて、受入のあった10/18まで消えていた）
  const cs0 = sheetXml(f8, '3清掃記録');
  T('休みの日曜（8/9）は、出勤・受入・点検・温度・清掃が空欄', [cell(nj, 'C11'), cell(nj, 'D11'), cell(ck, 'K3'), cell(ck, 'K20'), cell(ck, 'K21'), cell(cs0, 'K4')].every(v => v === null), [cell(nj, 'C11'), cell(nj, 'D11'), cell(ck, 'K3'), cell(ck, 'K21')].join(' | '));
  T('受入のある日曜（8/2・2頭）は、頭数も点検も出す', cell(nj, 'D4') === 2 && cell(ck, 'D3') === '○', [cell(nj, 'D4'), cell(ck, 'D3')].join(' | '));
  T('特筆事項のある日曜（8/23）は、点検も出す', cell(nj, 'D25') === 0 && cell(ck, 'Y3') === '○', [cell(nj, 'D25'), cell(ck, 'Y3')].join(' | '));
  T('日曜も解体を受ける 2027-01-04 からは、日曜を休みにしない', (await page.evaluate(() => [cityDayOff('2027-01-03', { indByDay: {} }, []), cityDayOff('2027-01-10', { indByDay: {} }, []), cityDayOff('2026-12-26', { indByDay: {} }, [])])).join() === 'true,false,false');
  const warn8 = await page.evaluate(() => [...document.querySelectorAll('.toast-error')].map(x => x.textContent).join('｜'));
  T('受入計を通し番号でも検算し、合わないときは画面に残す（3頭・100〜103番）', /受入計 3頭が、通し番号の数と合いません（100〜103番＝4頭）/.test(warn8), warn8);
  T('番号が続いていれば、検算の警告は出ない', (await page.evaluate(() => cityHeadsCheck({ indByDay: { a: 2, b: 1 }, serials: [7, 9, 8] }))) === '');

  // 3c) 清掃記録の担当は勤怠から（2026-09-18）: 解体側＝解体担当で最後に帰った人、カット側＝精肉担当で最後に帰った人。沖・田口だけの日は沖
  const cs = sheetXml(f8, '3清掃記録');
  T('8/5: 解体側は今泉（17:10・大和田16:00より遅い）、カット側は白石。外周も解体側の人', cell(cs, 'G4') === '今' && cell(cs, 'G10') === '白' && cell(cs, 'G3') === '今', [cell(cs, 'G4'), cell(cs, 'G10'), cell(cs, 'G3')].join(' | '));
  T('8/5: 沖・田口は最後まで居ても担当にしない', cell(cs, 'G4') !== '沖' && cell(cs, 'G10') !== '田', '');
  T('8/6: 沖と田口だけの日は両方とも 沖', cell(cs, 'H4') === '沖' && cell(cs, 'H10') === '沖', [cell(cs, 'H4'), cell(cs, 'H10')].join(' | '));
  T('8/8（土）: 大橋は退職したので担当にせず、解体側は大和田（12:00）→「大」、カット側は黒川（吉田は未打刻なので後ろ）。週次の行にも入る', cell(cs, 'J4') === '大' && cell(cs, 'J10') === '黒' && cell(cs, 'J5') === '大' && cell(cs, 'J11') === '黒', [cell(cs, 'J4'), cell(cs, 'J10'), cell(cs, 'J5'), cell(cs, 'J11')].join(' | '));
  T('8/12: 新しい担当 — 解体側は川島（竹内より遅い）→「川」、カット側は石田→「石」', cell(cs, 'N4') === '川' && cell(cs, 'N10') === '石', [cell(cs, 'N4'), cell(cs, 'N10')].join(' | '));
  T('清掃記録の凡例: 大橋・名取を消し、今泉・吉田・川島・竹内・石田・渡邊', /今・・・今泉、吉・・・吉田、川・・・川島、竹・・・竹内、石・・・石田、渡・・・渡邊/.test(cell(cs, 'A14')) && !/大橋|名取/.test(cell(cs, 'A14')), cell(cs, 'A14'));
  T('平日（8/5）は週次の行が空欄', cell(cs, 'G5') === null && cell(cs, 'G11') === null, [cell(cs, 'G5'), cell(cs, 'G11')].join(' | '));
  T('勤怠が無い日（8/7）は清掃アプリの記録で補う（相川→「相」）', cell(cs, 'I4') === '相' && cell(cs, 'I10') === null, [cell(cs, 'I4'), cell(cs, 'I10')].join(' | '));
  T('出勤の無い日（8/9）は空欄', cell(cs, 'K4') === null && cell(cs, 'K10') === null, '');

  // 4) Excel（2026-04）: 1か月前＝3月（前年度）の収支は無い → 見出しは3月・数字は空欄、画面に出す。4月は30日なので31日目（AG列）は空欄
  const f4 = await excel('2026-04');
  const pl4 = sheetXml(f4, '6収支状況'), mt4 = sheetXml(f4, '4打ち合わせ記録簿'), ck4 = sheetXml(f4, '2点検保守等実施記録');
  T('4月: 31日目（AG列）は設備行も温度行も空欄、30日目（AF列）は入る', cell(ck4, 'AG3') === null && cell(ck4, 'AG34') === null && cell(ck4, 'AG35') === null && cell(ck4, 'AF3') === '○' && cell(ck4, 'AF35') === -20, [cell(ck4, 'AG3'), cell(ck4, 'AG35'), cell(ck4, 'AF3'), cell(ck4, 'AF35')].join(' | '));
  const idx4 = sheetXml(f4, '目次');
  T('4月: 1か月前の3月（令和7年度）を見出しにし、収支が無いので数字は空欄（4月分で代用しない）', cell(pl4, 'B1') === '3月' && cell(pl4, 'A1') === '令和7年度' && cell(pl4, 'B2') !== 3669421 && cell(idx4, 'C15') === '収支（令和8年3月分）', [cell(pl4, 'A1'), cell(pl4, 'B1'), cell(pl4, 'B2'), cell(idx4, 'C15')].join(' | '));
  const toast4 = await page.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).pop() || '');
  T('4月: 収支が未入力であることを画面に出す', /令和8年3月分が未入力/.test(toast4), toast4);
  // 5) Excel（2026-05）: 1か月前の4月分（売上 3,669,421）・B1=4月
  const pl5 = sheetXml(await excel('2026-05'), '6収支状況');
  T('5月: 1か月前の4月分の収支（売上 3,669,421）・B1=4月', cell(pl5, 'B1') === '4月' && cell(pl5, 'B2') === 3669421 && cell(pl5, 'B34') === 124140, [cell(pl5, 'B1'), cell(pl5, 'B2')].join(' | '));
  T('4月: 打合せ記録が無い月はテンプレートのまま（案内文が残る）', /議事録メールを基に記入/.test(cell(mt4, 'B11')) && cell(mt4, 'B4') === '第　回' && rowHt(mt4, 11) === 23, [cell(mt4, 'B4'), rowHt(mt4, 11)].join(' | '));
  // 6) 特記事項の表が読めない（マイグレーション前など）ときも報告書は作り、読めなかったことを画面に出す
  global.__notesFail = true;
  const f8b = await excel('2026-08');
  const sticky = await page.evaluate(() => document.body.innerText);
  T('特記事項が読めないときは空欄で作り、画面に「読み込めず」と出す（黙って空にしない）', /特記事項（退勤時の入力）/.test(sticky) && /市役所定例ミーティング/.test(cell(sheetXml(f8b, '1業務日誌'), 'E21')), '');
  global.__notesFail = false;
  // 7) 業務アプリの「特筆事項」欄: 自動の分と書いた分を日ごとに出す
  await setMonth('2026-08');
  await page.evaluate(() => { document.getElementById('city-notes').open = true; return cityNotesLoad(); }); await page.waitForTimeout(300);
  const nl = await page.evaluate(() => document.getElementById('city-notes-list').innerText + ' || ' + document.getElementById('city-notes-state').textContent);
  T('特筆事項の欄: 8/23 の書いた分（取消ボタン付き）と 8/19 の自動（市役所MTG）', /解体体験（5名）/.test(nl) && /取消/.test(nl) && /市役所定例ミーティング/.test(nl) && /書いた分 0件|書いた分 2件/.test(nl), nl.slice(0, 200));
  T('pageerrorなし', errors.length === 0, errors.join(' / '));

  let pass = 0;
  for (const [n, ok, got] of results) { console.log((ok ? 'PASS' : 'FAIL') + ' : ' + n + (got ? '  [' + got.slice(0, 220) + ']' : '')); if (ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`);
  await browser.close(); srv.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
