// Shared by the order portal, public story and staff dashboard.
window.Satoyama = (function Satoyama(){
 const money=n=>Number(n).toLocaleString('ja-JP')+'円';
 function add(el,tag,value){
   const child=document.createElement(tag);
   child.textContent=value;
   el.append(child);
   return child;
 }
 function link(el,href,label){
   const a=add(el,'a',label+' ›');
   a.href=href;
   a.style.cssText='display:block;color:#215e47;padding:10px 0;font-weight:700;overflow-wrap:anywhere';
   return a;
 }
 function season(el,data){
   const months=data.months||[];
   const now=months.find(m=>m.month===data.month);
   add(el,'strong','猪の旬を読む ｜ '+data.month.replace('-','年')+'月');
   add(el,'p',now?.mm!=null ? `今月捕獲した猪の背脂厚は中央値 ${Number(now.mm).toFixed(1)} mm。${now.total}頭のうち${now.measured}頭を測定しました。`:
     `今月は測定${now?.measured||0}頭。5頭から中央値を掲載します。`);
   const more=add(el,'details','');
   add(more,'summary','月ごとの背脂厚を見る');
   add(more,'p','館山ジビエセンターに登録された猪の捕獲月別の集計です。脂の厚みは味の優劣を示すものではありません。');
   for(const m of months) add(more,'div',`${m.month}　${m.mm==null?'集計待ち':Number(m.mm).toFixed(1)+' mm'}　測定 ${m.measured} / ${m.total}頭`);
   if(!months.length)add(more,'div','直近13か月の記録はありません。');
 }
 async function mount(el,request,label,storyMode=false,boar=true){
   if(!el)return;
   el.style.cssText='background:#f1f5ed;color:#213e32;padding:16px;border-radius:14px;line-height:1.75;font-size:14px;margin:14px 0;overflow-wrap:anywhere;text-align:left';
   el.replaceChildren();
   const stats=add(el,'div','集計を確認しています…');
   const nature=add(el,'div','');
   if(storyMode){
     add(nature,'h3','食卓から、南房総の里山へ');
     add(nature,'p','谷津田の水辺にカエルが卵を産むとき、オタマジャクシが育つまで水は残るでしょうか。田んぼの水管理と生きものの関係を、地域の調査から考えてみませんか。');
     link(nature,'biota.html','ヤマナハウス周辺で確認した生きもの');
     add(nature,'small','南房総の参考事例です。捕獲地点での確認を意味しません。');
   }
   try{
     const data=await request('satoyama_summary',{p_label:label||null});
     if(!data?.month)throw Error();
     stats.replaceChildren();
     if(boar){
       if(data.mm!=null)add(stats,'h3',`この猪の背脂厚　${Number(data.mm)} mm（実測）`);
       season(stats,data);
     }
     if(!storyMode)return;
     for(const r of data.records||[]){
       add(nature,'strong',`　${r.scope}の調査記録`);
       add(nature,'p',`${r.habitat}で確認　${r.species_name}（${r.observed_on}・${r.source_name}）`);
     }
     for(const p of data.projects||[]){
       add(nature,'h3',p.title);
       add(nature,'p',`${p.activity}（${p.report_date}時点）`);
       add(nature,'div',`累計積立 ${money(p.reserve)} ／ 支援入金 ${money(p.received)} ／ 支出 ${money(p.spent)}`);
       if(label&&p.linked>0)add(nature,'strong',`この一頭からの積立累計 ${money(p.linked)}`);
       if(/^https:\/\/[^/\s]+/i.test(p.participation_url))link(nature,p.participation_url,'活動への参加・支援方法');
     }
     if(!data.projects?.length)add(nature,'p','公開中の保全活動報告はありません。');
   }catch(e){
     stats.textContent='旬・地域の集計を取得できませんでした。';
     const retry=add(stats,'button','再読み込み');
     retry.type='button';
     retry.onclick=()=>mount(el,request,label,storyMode,boar);
   }
 }
 return {mount};
})();
