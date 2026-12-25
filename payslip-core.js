/* 給与明細書の計算と体裁。給与計算（payroll.html）と 税理士さん用ページ（payslips.html）が同じものを使う。
   2026-12-25: payroll.html の中にあったものを、式も文面も変えずに取り出した。
   画面ごとに同じ計算を書くと、片方だけ直って金額が食い違う（2026-09-16 に本人ページで実際に起きた）。
   ctx = { trips: 行き先別移動費の行, attMap: { 氏名: { extra_km } } }。直したら読み込む側の ?v= も上げる（sw.js は .js をキャッシュ優先で返す）。 */
const PaySlip=(()=>{
const N=v=>(v===''||v==null||isNaN(+v))?0:+v;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* 行き先別（産廃処理・アワコネなど）の移動費の合計 */
function tripSum(name, T){
  return (T||[]).filter(t=>t.staff_name===name)
    .reduce((a,t)=>a+Math.round(N(t.round_km)*(N(t.yen_per_km)||20)*N(t.trip_count)),0);
}
/* 勤怠に入れた「追加距離」（自宅⇔センター往復以外の移動）の月合計km */
function extraKm(name, A){ return N(((A||{})[name]||{}).extra_km); }
function extraKmYen(l, A){ return Math.round(extraKm(l.staff_name, A)*(N(l.commute_yen_per_km)||20)); }
/* 取込した過去明細の手当（技術手当・止めさし対応・立替など）[{label,amount}] */
const allowList=l=>Array.isArray(l.allowances)?l.allowances.filter(a=>a&&N(a.amount)):[];
const allowSum=l=>allowList(l).reduce((a,x)=>a+N(x.amount),0);
/* 日雇い（作業ごと）: allowances のうち kind:'work' が作業1件（日付・時間・時給・内容）、kind:'expense' が実費 */
const workList=l=>allowList(l).filter(a=>a.kind==='work');
/* 行の金額（すべてこの1か所で計算する）。交通費＝センター往復＋行き先別＋勤怠の追加距離 */
function calc(l, ctx){
  const T=ctx&&ctx.trips, A=ctx&&ctx.attMap;
  // 月給者（時給が無く月給が設定されている人）は時間に関係なく月給を基本給にする
  const base=workList(l).length?0:N(l.monthly_salary)?Math.round(N(l.monthly_salary)):Math.round(N(l.hourly_wage)*N(l.work_hours));
  const stop=N(l.stopkill_count)*(N(l.stopkill_unit)||3000);
  // commute_fixed: Excelから取り込んだ過去明細の通勤費（金額そのもの。単価17円の時期がある）
  const comm=Math.round(N(l.commute_round_km)*(N(l.commute_yen_per_km)||20)*N(l.commute_count))
            +tripSum(l.staff_name, T)+extraKmYen(l, A)+N(l.commute_fixed);
  const allow=allowSum(l);
  const pay=base+stop+comm+N(l.other_allowance)+allow;
  const ded=N(l.health_insurance)+N(l.care_insurance)+N(l.pension)+N(l.employment_insurance)
           +N(l.income_tax)+N(l.resident_tax)+N(l.other_deduction);
  return {base,stop,comm,allow,pay,ded,net:pay-ded};
}
function attHrs(a){
  if(!a.clock_in||!a.clock_out) return 0;
  const [ih,im]=a.clock_in.split(':').map(Number), [oh,om]=a.clock_out.split(':').map(Number);
  // 時給の人は1日の実働を15分単位で切捨て（2026-10-08 沖）。勤怠取込の合計と同じ
  return Math.floor(Math.max(0,oh*60+om-ih*60-im-(a.break_minutes||0))/15)*15/60;
}
/* 1人ぶんの明細セクション（単独発行・まとめて印刷の両方で使う） */
function payslipSection(l, month, rows, ctx){
  const c=calc(l, ctx);
  const T=(ctx&&ctx.trips)||[];
  const commParts=[];
  if(N(l.commute_count)) commParts.push(`センター ${N(l.commute_round_km)}km×${N(l.commute_yen_per_km)||20}円×${N(l.commute_count)}回`);
  T.filter(t=>t.staff_name===l.staff_name)
    .forEach(t=>commParts.push(`${t.destination} ${N(t.round_km)}km×${N(t.yen_per_km)||20}円×${N(t.trip_count)}回`));
  // 勤怠の追加距離は明細の下段（日別）にも出す。合計は勤怠集計（attMap）が無いときは行から足し上げる
  const rowsXkm=(rows||[]).reduce((a,r)=>a+N(r.extra_km),0);
  const xkm=extraKm(l.staff_name, ctx&&ctx.attMap)||Math.round(rowsXkm*10)/10;
  if(xkm) commParts.push(`勤怠の追加距離 ${xkm}km×${N(l.commute_yen_per_km)||20}円`);
  // 取込した過去明細: 通勤費は元の金額。内訳（km×回数）は other_allowance_memo に入れてある
  if(N(l.commute_fixed)) commParts.push(l.other_allowance_memo||'元の給与明細の通勤費');
  // メモ列は載せない（勤怠のメモは社内の記録用。訂正履歴などは渡す明細に不要）
  const detail=(rows||[]).map(r=>`<tr><td>${r.work_date}</td><td>${esc(r.clock_in||'-')}〜${esc(r.clock_out||'-')}</td><td style="text-align:right;">${attHrs(r).toFixed(1)}h${(r.break_minutes||0)?`<span style="color:#888;font-size:11px;">（休憩${r.break_minutes}分）</span>`:''}${N(r.extra_km)?`<div style="font-size:11px;color:#555;">追加距離 ${N(r.extra_km)}km${r.extra_km_note?`（${esc(r.extra_km_note)}）`:''}</div>`:''}</td></tr>`).join('');
  const shakai=N(l.health_insurance)+N(l.care_insurance)+N(l.pension);
  const shakaiParts=[`健保 ¥${N(l.health_insurance).toLocaleString()}`];
  if(N(l.care_insurance)) shakaiParts.push(`介護 ¥${N(l.care_insurance).toLocaleString()}`);
  shakaiParts.push(`厚年 ¥${N(l.pension).toLocaleString()}`);
  const other_ded=N(l.resident_tax)+N(l.other_deduction);
  const baseLabel=l.base_label||'基本給';
  const extraRows=[];
  if(c.stop) extraRows.push(['止めさし搬入手当',`¥${c.stop.toLocaleString()}（${N(l.stopkill_count)}回×¥${(N(l.stopkill_unit)||3000).toLocaleString()}）`]);
  if(N(l.other_allowance)) extraRows.push(['その他手当',`¥${N(l.other_allowance).toLocaleString()}`]);
  allowList(l).forEach(a=>extraRows.push([esc(a.label),`¥${N(a.amount).toLocaleString()}`]));
  const extraHtml=[];
  for(let i=0;i<extraRows.length;i+=2){
    const x=extraRows[i], y=extraRows[i+1];
    extraHtml.push(y?`<tr><th>${x[0]}</th><td>${x[1]}</td><th>${y[0]}</th><td>${y[1]}</td></tr>`:`<tr><th>${x[0]}</th><td colspan="3">${x[1]}</td></tr>`);
  }
  const imported=!!l.source;
  const W=workList(l);
  if(W.length){
    const wTot=W.reduce((a,x)=>a+N(x.amount),0), wHrs=W.reduce((a,x)=>a+N(x.hours),0), wDays=new Set(W.map(x=>x.date)).size;
    const wRows=W.map(x=>`<tr><td>${esc(x.date)}</td><td>${esc(x.start)}〜${esc(x.end)}${N(x.break_min)?`<span style="color:#888;font-size:11px;">（休憩${N(x.break_min)}分）</span>`:''}</td><td style="text-align:right;">${N(x.hours)}h</td><td style="text-align:right;">¥${N(x.rate).toLocaleString()}</td><td style="text-align:right;">¥${N(x.amount).toLocaleString()}</td><td>${esc(x.label||'')}</td></tr>`).join('');
    const ex=allowList(l).filter(a=>a.kind!=='work');
    return `<section class="slip">
  <h1>給与明細書　${month.replace('-','年')}月分</h1>
  <p>氏名: <strong>${esc(l.staff_name)}</strong><br>館山ジビエセンター（合同会社アルコ）</p>
  <table>
  <tr><th>作業日数</th><td>${wDays}日</td><th>作業時間</th><td>${wHrs}時間</td></tr>
  <tr><th>作業給</th><td colspan="3">¥${wTot.toLocaleString()}　<span style="font-size:11px;color:#555;">内訳は下の作業明細</span></td></tr>
  ${ex.map(a=>`<tr><th>${esc(a.label)}</th><td colspan="3">¥${N(a.amount).toLocaleString()}</td></tr>`).join('')}
  ${c.stop?`<tr><th>止めさし搬入手当</th><td colspan="3">¥${c.stop.toLocaleString()}</td></tr>`:''}
  ${N(l.other_allowance)?`<tr><th>その他手当</th><td colspan="3">¥${N(l.other_allowance).toLocaleString()}</td></tr>`:''}
  ${c.comm?`<tr><th>交通費</th><td colspan="3">¥${c.comm.toLocaleString()}　<span style="font-size:11px;color:#555;">${esc(l.other_allowance_memo||commParts.join(' ＋ '))}</span></td></tr>`:''}
  <tr><th>支給額（総額）</th><td colspan="3" class="big">¥${c.pay.toLocaleString()}</td></tr>
  <tr><th>社会保険料</th><td>¥${shakai.toLocaleString()}</td><th>雇用保険料</th><td>¥${N(l.employment_insurance).toLocaleString()}</td></tr>
  <tr><th>所得税</th><td>¥${N(l.income_tax).toLocaleString()}</td><th>住民税・他控除</th><td>¥${other_ded.toLocaleString()}</td></tr>
  <tr><th>差引支給額</th><td colspan="3" class="big">¥${c.net.toLocaleString()}</td></tr></table>
  <h2 style="font-size:15px;">作業明細</h2>
  <table class="att-table work-table"><thead><tr><th>日付</th><th>時間</th><th>時間数</th><th>時給</th><th>金額</th><th>作業内容・場所</th></tr></thead><tbody>${wRows}
  <tr><td colspan="2">合計</td><td style="text-align:right;">${wHrs}h</td><td></td><td style="text-align:right;">¥${wTot.toLocaleString()}</td><td></td></tr></tbody></table>
  <p style="font-size:11px;color:#666;">発行日: ${new Date().toLocaleDateString('ja-JP')}</p>
  </section>`;
  }
  return `<section class="slip">
  <h1>給与明細書　${month.replace('-','年')}月分</h1>
  <p>氏名: <strong>${esc(l.staff_name)}</strong><br>館山ジビエセンター（合同会社アルコ）</p>
  <table>
  ${N(l.monthly_salary)&&!N(l.work_hours)?'':`<tr><th>出勤日数</th><td>${N(l.work_days)?N(l.work_days)+'日':'—'}</td><th>実働時間</th><td>${N(l.work_hours)}時間</td></tr>`}
  <tr><th>${N(l.monthly_salary)?(l.base_label?esc(l.base_label)+'（月額）':'月給'):'時給'}</th><td>¥${(N(l.monthly_salary)||N(l.hourly_wage)).toLocaleString()}</td><th>${esc(baseLabel)}</th><td>¥${c.base.toLocaleString()}</td></tr>
  ${extraHtml.join('')}
  ${c.comm?`<tr><th>通勤費</th><td colspan="3">¥${c.comm.toLocaleString()}　<span style="font-size:11px;color:#555;">${esc(commParts.join(' ＋ '))}</span></td></tr>`:''}
  <tr><th>支給額（総額）</th><td colspan="3" class="big">¥${c.pay.toLocaleString()}</td></tr>
  <tr><th>社会保険料</th><td>¥${shakai.toLocaleString()}${shakai?`（${shakaiParts.join('／')}）`:''}</td>
      <th>雇用保険料</th><td>¥${N(l.employment_insurance).toLocaleString()}</td></tr>
  <tr><th>所得税</th><td>¥${N(l.income_tax).toLocaleString()}</td><th>住民税・他控除</th><td>¥${other_ded.toLocaleString()}</td></tr>
  <tr><th>差引支給額</th><td colspan="3" class="big">¥${c.net.toLocaleString()}</td></tr></table>
  ${N(l.monthly_salary)&&!detail?'':`<h2 style="font-size:15px;">勤怠明細</h2>
  <table class="att-table"><thead><tr><th>日付</th><th>時刻</th><th>実働</th></tr></thead><tbody>${detail||`<tr><td colspan="3">${imported?'打刻記録なし（当時の給与明細から転記）':'打刻記録なし（報告書ベース）'}</td></tr>`}</tbody></table>`}
  <p style="font-size:11px;color:#666;">発行日: ${new Date().toLocaleDateString('ja-JP')}${imported?'　／　当時の給与明細（Excel）の内容をアプリに転記して再発行':''}</p>
  </section>`;
}

/* 賞与明細書（年末賞与など。payroll_bonus_lines） */
function bonusCalc(b){
  const ded=N(b.health_insurance)+N(b.care_insurance)+N(b.pension)+N(b.employment_insurance)
           +N(b.income_tax)+N(b.resident_tax)+N(b.other_deduction);
  return {pay:N(b.amount),ded,net:N(b.amount)-ded};
}
function bonusSection(b, month){
  const c=bonusCalc(b);
  const shakai=N(b.health_insurance)+N(b.care_insurance)+N(b.pension);
  const parts=[`健保 ¥${N(b.health_insurance).toLocaleString()}`];
  if(N(b.care_insurance)) parts.push(`介護 ¥${N(b.care_insurance).toLocaleString()}`);
  parts.push(`厚年 ¥${N(b.pension).toLocaleString()}`);
  return `<section class="slip">
  <h1>賞与明細書　${month.replace('-','年')}月　${esc(b.title||'賞与')}</h1>
  <p>氏名: <strong>${esc(b.staff_name)}</strong><br>館山ジビエセンター（合同会社アルコ）</p>
  <table>
  <tr><th>${esc(b.title||'賞与')}</th><td colspan="3">¥${c.pay.toLocaleString()}</td></tr>
  <tr><th>支給額（総額）</th><td colspan="3" class="big">¥${c.pay.toLocaleString()}</td></tr>
  <tr><th>社会保険料</th><td>¥${shakai.toLocaleString()}${shakai?`（${parts.join('／')}）`:''}</td>
      <th>雇用保険料</th><td>¥${N(b.employment_insurance).toLocaleString()}</td></tr>
  <tr><th>所得税</th><td>¥${N(b.income_tax).toLocaleString()}</td><th>住民税・他控除</th><td>¥${(N(b.resident_tax)+N(b.other_deduction)).toLocaleString()}</td></tr>
  <tr><th>差引支給額</th><td colspan="3" class="big">¥${c.net.toLocaleString()}</td></tr></table>
  <p style="font-size:11px;color:#666;">発行日: ${new Date().toLocaleDateString('ja-JP')}${b.source?'　／　当時の給与明細（Excel）の内容をアプリに転記して再発行':''}</p>
  </section>`;
}
const CSS=`body{font-family:'Hiragino Kaku Gothic ProN','Yu Gothic',sans-serif;padding:32px;color:#222;} h1{font-size:20px;border-bottom:2px solid #222;padding-bottom:8px;} table{border-collapse:collapse;width:100%;margin:12px 0;} th,td{border:1px solid #999;padding:6px 10px;font-size:13px;text-align:left;} th{background:#f0f0f0;width:18%;white-space:nowrap;} .work-table th{width:auto;} .big{font-size:18px;font-weight:700;}
  .slip{page-break-after:always;} .slip:last-of-type{page-break-after:auto;}
  .att-table th,.att-table td{padding:3px 10px;font-size:12px;}
  .sum-table th,.sum-table td{padding:3px 5px;font-size:10.5px;text-align:right;width:auto;white-space:nowrap;} .sum-table td:first-child,.sum-table th:first-child{text-align:left;}
  @page{size:A4;margin:12mm;} .summary{page:wide;} @page wide{size:A4 landscape;}
  .toolbar{position:sticky;top:0;background:#fffbe8;border:1px solid #d8c98a;border-radius:8px;padding:10px 14px;margin-bottom:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;}
  .toolbar button{padding:10px 16px;min-height:44px;font-size:14px;border-radius:6px;border:1px solid #999;background:#fff;cursor:pointer;}
  @media print{
    .toolbar{display:none;}
    body{padding:0;}
    /* 改ページで行が切れない・2ページ目に続くときは見出し行を繰り返す */
    tr{page-break-inside:avoid;}
    thead{display:table-header-group;}
    h1,h2{page-break-after:avoid;}
    table{page-break-inside:auto;}
  }`;
return { N, esc, tripSum, extraKm, extraKmYen, allowList, allowSum, workList, calc, attHrs, section:payslipSection, bonusCalc, bonusSection, CSS };
})();
if(typeof module!=='undefined') module.exports=PaySlip;
