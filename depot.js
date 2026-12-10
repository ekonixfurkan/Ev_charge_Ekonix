/* Depo: stok, sevk planı ve hareketler. index.html'in genel değişkenlerini kullanır ($, esc, nf, toast, ask, view, render, db…).
   API: /api/files?depot… (lib/depot.js). Stoka giriş "Depoda"/"Teslim Edildi" sevkiyatlardan gelir; burada yalnızca çıkış yazılır. */
const DP_ST={planlandi:['Planlandı','var(--s-aday)'],cikti:['Çıktı','var(--s-inceleme)'],teslim:['Teslim Edildi','var(--s-onay)']};
const DP_CARRIER={depo:'Depo Gönderecek',biz:'Biz Teslim Alacağız'};
const DP_TABS=[['stok','Stok'],['plan','Sevk Planı'],['hareket','Hareketler']];
const dp={tab:'stok',moves:[],incoming:[],loaded:false,busy:false,err:'',owner:false,delFiles:false,q:'',open:'',form:null,saving:false};

async function dpApi(method,qs,body){
  const r=await fetch('/api/files?'+qs,{method,credentials:'same-origin',headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  if(r.status===401){location.replace('/login.html');throw new Error('401');}
  const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||('HTTP '+r.status));return d;
}
async function dpLoad(){
  if(dp.busy)return;dp.busy=true;
  try{const d=await dpApi('GET','depot=1');dp.moves=d.moves||[];dp.incoming=d.incoming||[];dp.owner=!!d.owner;dp.delFiles=!!d.delFiles;dp.err='';}
  catch(e){dp.err=e.message;}
  dp.loaded=true;dp.busy=false;
  if(view==='depot')dpPaint();
}
function renderDepot(){
  setPageTitle();
  $('view').innerHTML='<div id="dpRoot"></div>';
  dpPaint();dpLoad();
}
// Ürün başına stok: giren (depodaki sevkiyatlar) − çıkan; planlanan ayrıca; projeye ayrılan = sevkiyat ataması − o projeye çıkan.
function dpStock(){
  const m=new Map(),get=k=>{if(!m.has(k))m.set(k,{model:k,in:0,out:0,plan:0,way:0,res:new Map()});return m.get(k);};
  for(const r of dp.incoming){const x=get(r.model);if(r.in){x.in+=r.qty;for(const a of r.alloc)x.res.set(a.site,(x.res.get(a.site)||0)+a.qty);}else x.way+=r.qty;}
  const sent=new Map();
  for(const mv of dp.moves)for(const it of mv.items||[]){const x=get(it.model);if(mv.status==='planlandi')x.plan+=it.qty;else{x.out+=it.qty;if(mv.site)sent.set(it.model+'|'+mv.site,(sent.get(it.model+'|'+mv.site)||0)+it.qty);}}
  for(const x of m.values()){
    x.stock=x.in-x.out;x.left=x.stock-x.plan;
    x.reserved=[...x.res].map(([site,q])=>[site,Math.max(0,q-(sent.get(x.model+'|'+site)||0))]).filter(v=>v[1]>0);
    x.resN=x.reserved.reduce((n,v)=>n+v[1],0);
  }
  return [...m.values()].sort((a,b)=>a.model.localeCompare(b.model,'tr',{numeric:true}));
}
const dpDest=m=>[m.site?shSiteLabel(m.site):'',m.to].filter(Boolean).join(' · ')||'—';
const dpItems=m=>(m.items||[]).map(i=>`<span class="dp-chip" translate="no">${esc(i.model)} <b>× ${nf.format(i.qty)}</b></span>`).join('');
const dpBadge=k=>`<span class="badge" style="--c:${DP_ST[k][1]}">${esc(DP_ST[k][0])}</span>`;
const dpFileLinks=m=>(m.files||[]).map(f=>`<a href="/api/files?download=${f.id}&dep=1&inline=1" target="_blank" rel="noopener" translate="no" data-dpstop>${esc(f.name)}</a>`).join('');

function dpPaint(){
  const w=$('dpRoot');if(!w)return;
  const plan=dp.moves.filter(m=>m.status==='planlandi').length;
  const head=`<div class="dp-top no-print"><div class="sitetabs subtabs" role="tablist">${DP_TABS.map(([k,t])=>`<button type="button" role="tab" data-dptab="${k}" aria-pressed="${dp.tab===k}">${t}${k==='plan'&&plan?` <span class="sh-cnt">${plan}</span>`:''}</button>`).join('')}</div>
    <input type="search" id="dpQ" placeholder="Ürün, proje, irsaliye no ya da seri no ara…" value="${esc(dp.q)}" aria-label="Ara">${isRO()?'':'<button type="button" id="dpNew" class="primary">+ Yeni Sevk</button>'}</div>`;
  const body=dp.err?`<p class="alert">${esc(dp.err)}</p>`:!dp.loaded?'<p class="note">Yükleniyor…</p>':dp.tab==='stok'?dpStockHtml():dp.tab==='plan'?dpPlanHtml():dpMovesHtml();
  w.innerHTML=head+`<section class="box" id="dpBody">${body}</section>`;
}
const dpHit=(...v)=>!dp.q.trim()||norm(v.join(' ')).includes(norm(dp.q.trim()));
const dpMoveHay=m=>[m.code,dpDest(m),m.address,m.waybill,m.note,...(m.items||[]).flatMap(i=>[i.model,...(i.serials||[])])].join(' ');
const dpEmpty=t=>`<p class="note dp-empty">${t}</p>`;

function dpStockHtml(){
  const rows=dpStock().filter(x=>dpHit(x.model,...x.reserved.map(v=>shSiteLabel(v[0]))));
  if(!rows.length)return dpEmpty(dp.q?'Aramaya uyan ürün yok.':'Henüz ürün yok. Sevkiyatlar\'da bir kayıt "Depoda" olunca ürünleri burada görünür.');
  const n=(v,cls='')=>`<td class="num ${cls}">${v?nf.format(v):'—'}</td>`;
  return `<div class="scroll"><table class="dp-tbl"><thead><tr><th>Ürün</th><th class="num">Depoda</th><th class="num">Planlanan Çıkış</th><th class="num">Plan Sonrası</th><th class="num">Projeye Ayrılan</th><th class="num">Yolda</th><th class="num">Bugüne Kadar Çıkan</th></tr></thead><tbody>${rows.map(x=>`<tr class="dp-row" data-dpmodel="${esc(x.model)}" tabindex="0" aria-expanded="${dp.open===x.model}"><td><b translate="no">${esc(x.model)}</b></td><td class="num"><strong>${nf.format(x.stock)}</strong></td>${n(x.plan)}<td class="num ${x.left<0?'dp-bad':''}">${nf.format(x.left)}</td>${n(x.resN)}${n(x.way)}${n(x.out)}</tr>${dp.open===x.model?`<tr class="dp-detail"><td colspan="7">${dpModelHtml(x)}</td></tr>`:''}`).join('')}</tbody></table></div>
    <p class="note">Bir ürüne tıklayınca giriş ve çıkış geçmişi açılır.</p>`;
}
function dpModelHtml(x){
  const hist=[
    ...dp.incoming.filter(r=>r.model===x.model&&r.in).map(r=>({d:r.date,html:`<span class="dp-in">Giriş</span><b class="num">+${nf.format(r.qty)}</b><button type="button" class="dp-link" data-dpship="${esc(r.shipId)}" translate="no">${esc([r.code,r.no].filter(Boolean).join(' · '))}</button>`})),
    ...dp.moves.filter(m=>(m.items||[]).some(i=>i.model===x.model)).map(m=>{const q=m.items.filter(i=>i.model===x.model).reduce((a,i)=>a+i.qty,0);
      return {d:m.date,html:`<span class="${m.status==='planlandi'?'dp-pl':'dp-out'}">${m.status==='planlandi'?'Planlandı':'Çıkış'}</span><b class="num">−${nf.format(q)}</b><button type="button" class="dp-link" data-dpedit="${m.id}" translate="no">${esc([m.code,m.waybill].filter(Boolean).join(' · '))}</button><span translate="no">${esc(dpDest(m))}</span>`};}),
  ].sort((a,b)=>String(b.d).localeCompare(String(a.d)));
  const res=x.reserved.length?`<p class="dp-res"><span>Projeye ayrılan:</span> ${x.reserved.map(([s,q])=>`<span class="dp-chip" translate="no">${esc(shSiteLabel(s))} <b>× ${nf.format(q)}</b></span>`).join('')}</p>`:'';
  return res+(hist.map(h=>`<div class="dp-h"><span>${h.d?esc(fmtDay(h.d)):'—'}</span>${h.html}</div>`).join('')||dpEmpty('Henüz hareket yok.'));
}
function dpPlanHtml(){
  const today=todayStr(),rows=dp.moves.filter(m=>m.status==='planlandi'&&dpHit(dpMoveHay(m))).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  if(!rows.length)return dpEmpty(dp.q?'Aramaya uyan sevk yok.':'Planlanmış sevk yok.');
  return `<div class="scroll"><table class="dp-tbl"><thead><tr><th>Tarih</th><th>Kayıt No</th><th>Nereye</th><th>Ürünler</th><th>Gönderen</th><th>Not</th></tr></thead><tbody>${rows.map(m=>`<tr class="dp-row" data-dpedit="${m.id}" tabindex="0"><td class="${m.date<today?'dp-bad':''}">${esc(fmtDay(m.date))}${m.date<today?' <small>gecikti</small>':''}</td><td><b>${m.code}</b></td><td translate="no">${esc(dpDest(m))}</td><td>${dpItems(m)}</td><td>${esc(DP_CARRIER[m.carrier])}</td><td translate="no">${esc(m.note||'')}</td></tr>`).join('')}</tbody></table></div>`;
}
function dpMovesHtml(){
  const rows=[
    ...dp.moves.filter(m=>m.status!=='planlandi'&&dpHit(dpMoveHay(m))).map(m=>({d:m.date,html:`<tr class="dp-row" data-dpedit="${m.id}" tabindex="0"><td>${esc(fmtDay(m.date))}</td><td><span class="dp-out">Çıkış</span></td><td><b>${m.code}</b></td><td translate="no">${esc(dpDest(m))}</td><td>${dpItems(m)}</td><td translate="no">${esc(m.waybill)}</td><td class="dp-files">${dpFileLinks(m)||'—'}</td><td>${dpBadge(m.status)}</td></tr>`})),
    ...[...new Set(dp.incoming.filter(r=>r.in).map(r=>r.shipId))].map(id=>{const l=dp.incoming.filter(r=>r.shipId===id&&r.in),r=l[0];
      if(!dpHit(r.code,r.no,...l.map(v=>v.model)))return null;
      return {d:r.date,html:`<tr class="dp-row" data-dpship="${esc(id)}" tabindex="0"><td>${r.date?esc(fmtDay(r.date)):'—'}</td><td><span class="dp-in">Giriş</span></td><td><b>${esc(r.code)}</b></td><td>Depo</td><td>${dpItems({items:l})}</td><td translate="no">${esc(r.no)}</td><td>Sevkiyat dosyaları</td><td>—</td></tr>`};}).filter(Boolean),
  ].sort((a,b)=>String(b.d).localeCompare(String(a.d)));
  if(!rows.length)return dpEmpty(dp.q?'Aramaya uyan hareket yok.':'Henüz hareket yok.');
  return `<div class="scroll"><table class="dp-tbl"><thead><tr><th>Tarih</th><th>Tür</th><th>Kayıt No</th><th>Nereye</th><th>Ürünler</th><th>İrsaliye / Konşimento No</th><th>Belge</th><th>Durum</th></tr></thead><tbody>${rows.map(r=>r.html).join('')}</tbody></table></div>`;
}

/* --- sevk penceresi --- */
function dpDlg(){
  let d=$('dpDlg');
  if(!d){d=document.createElement('dialog');d.id='dpDlg';document.body.appendChild(d);}
  return d;
}
function dpFormOpen(id){
  const m=id?dp.moves.find(x=>x.id===String(id)):null;
  if(id&&!m)return;
  dp.form=m?{...m,items:m.items.map(i=>({...i,serials:(i.serials||[]).join('\n')}))}:{id:'',status:'planlandi',date:todayStr(),carrier:'depo',site:'',to:'',address:'',waybill:'',note:'',items:[{model:'',qty:'',serials:''}],files:[]};
  dpFormPaint();dpDlg().showModal();
}
function dpModels(cur){
  const rows=dpStock().filter(x=>x.stock>0||x.way>0||x.model===cur);
  return `<option value="">Ürün seçin…</option>`+rows.map(x=>`<option value="${esc(x.model)}" ${x.model===cur?'selected':''}>${esc(x.model)} (${I18N.t('depoda')} ${nf.format(x.stock)}${x.way?', '+I18N.t('yolda')+' '+nf.format(x.way):''})</option>`).join('');
}
function dpFormPaint(){
  const f=dp.form,ro=isRO(),dis=ro?'disabled':'';
  const sites=[...db.sites].sort((a,b)=>String(a.code).localeCompare(String(b.code)));
  const opt=(v,c,t)=>`<option value="${esc(v)}" ${v===c?'selected':''}>${esc(t)}</option>`;
  dpDlg().innerHTML=`<h3>${f.id?esc(f.code):'Yeni Sevk'}</h3>
  <div class="dp-form">
    <label>Durum<select data-dpf="status" ${dis}>${Object.entries(DP_ST).map(([k,v])=>opt(k,f.status,v[0])).join('')}</select></label>
    <label>${f.status==='planlandi'?'Planlanan Tarih':'Çıkış Tarihi'}<input type="date" data-dpf="date" value="${esc(f.date)}" ${dis}></label>
    <label>Gönderen<select data-dpf="carrier" ${dis}>${Object.entries(DP_CARRIER).map(([k,v])=>opt(k,f.carrier,v)).join('')}</select></label>
    <label>İrsaliye No${f.status==='planlandi'?'':' *'}<input data-dpf="waybill" maxlength="60" value="${esc(f.waybill)}" ${dis}></label>
    <label class="w2">Proje<select data-dpf="site" ${dis}><option value="">Proje dışı (alıcıyı yazın)</option>${sites.map(v=>opt(v.id,f.site,[v.code,v.name].filter(Boolean).join(' · '))).join('')}</select></label>
    <label class="w2">Alıcı<input data-dpf="to" maxlength="160" placeholder="Proje dışıysa firma ya da kişi" value="${esc(f.to)}" ${dis}></label>
    <label class="w4">Teslim Adresi<input data-dpf="address" maxlength="300" value="${esc(f.address)}" ${dis}></label>
  </div>
  <div class="dp-items">${f.items.map((it,i)=>`<div class="dp-item" data-dpi="${i}">
      <label class="m">Ürün<select data-dpit="model" ${dis}>${dpModels(it.model)}</select></label>
      <label class="n">Adet<input type="number" min="1" step="1" data-dpit="qty" value="${esc(it.qty)}" ${dis}></label>
      <label class="s">Seri No (isteğe bağlı)<textarea rows="1" data-dpit="serials" placeholder="Her satıra bir seri no" ${dis}>${esc(it.serials)}</textarea></label>
      ${ro||f.items.length<2?'':'<button type="button" class="ghost" data-dpdelit aria-label="Satırı Sil">✕</button>'}</div>`).join('')}
    ${ro?'':'<button type="button" class="ghost" data-dpaddit>+ Ürün Ekle</button>'}</div>
  <label class="dp-note">Not<textarea rows="2" maxlength="1000" data-dpf="note" ${dis}>${esc(f.note)}</textarea></label>
  <div class="dp-docs"><span>İrsaliye ve Belgeler</span>${(f.files||[]).map(x=>`<span class="dp-doc"><a href="/api/files?download=${x.id}&dep=1&inline=1" target="_blank" rel="noopener" translate="no">${esc(x.name)}</a>${dp.delFiles&&!ro?`<button type="button" class="ghost" data-dpdelfile="${x.id}">Sil</button>`:''}</span>`).join('')}
    ${ro?'':'<input type="file" id="dpFile" multiple accept=".pdf,.xls,.xlsx,.csv,.doc,.docx,.jpg,.jpeg,.png">'}</div>
  <p class="alert" id="dpErr" role="alert" hidden></p>
  <div class="row">${f.id&&dp.owner?'<button type="button" class="danger" data-dpdel>Sil</button>':''}<button type="button" data-dpclose>${ro?'Kapat':'Vazgeç'}</button>${ro?'':'<button type="button" class="primary" data-dpsave>Kaydet</button>'}</div>`;
}
const dpErr=t=>{const e=$('dpErr');if(e){e.textContent=t;e.hidden=!t;}};
async function dpUpload(moveId,files){
  const failed=[];
  for(const file of files){
    try{
      const ext=flExt(file.name);
      if(!FL_TYPES[ext]||FL_VIDEO.test(ext))throw new Error('Bu dosya türü desteklenmiyor');
      if(file.size>FL_MAX)throw new Error('25 MB sınırını aşıyor');
      if(!window.VercelBlobClient)throw new Error('Yükleme bileşeni yüklenemedi; sayfayı yenileyin');
      const safe=file.name.normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[^A-Za-z0-9._() -]+/g,'_').slice(-120);
      const blob=await VercelBlobClient.upload(`depot/${moveId}/${uid()}-${safe}`,file,{access:'private',handleUploadUrl:'/api/files',contentType:FL_TYPES[ext],multipart:file.size>8*1048576});
      await dpApi('POST','',{action:'depotfile',move:moveId,name:file.name,pathname:blob.pathname});
    }catch(e){failed.push(file.name+': '+e.message);}
  }
  return failed;
}
async function dpSave(){
  if(dp.saving)return;
  const f=dp.form,files=[...($('dpFile')?.files||[])];
  dp.saving=true;dpErr('');
  try{
    const d=await dpApi('PUT','depotmove=1',{...f,id:f.id||undefined,at:f.updatedAt});
    // Kayıt yazıldı: belge yüklemesi düşse bile ikinci "Kaydet" aynı kaydı günceller, yenisini açmaz.
    f.id=d.id;f.code=d.code;f.updatedAt=d.updatedAt;
    const failed=files.length?await dpUpload(d.id,files):[];
    await dpLoad();
    if(failed.length){f.files=dp.moves.find(x=>x.id===d.id)?.files||f.files;dpFormPaint();dpErr(failed.join(' · '));}
    else{dpDlg().close();toast(d.code+' kaydedildi.');}
  }catch(e){dpErr(e.message);}
  dp.saving=false;
}
document.addEventListener('click',async e=>{
  const t=e.target,dlg=t.closest('#dpDlg');
  if(dlg){
    if(t.closest('[data-dpclose]'))dlg.close();
    else if(t.closest('[data-dpsave]'))dpSave();
    else if(t.closest('[data-dpaddit]')){dp.form.items.push({model:'',qty:'',serials:''});dpFormPaint();}
    else if(t.closest('[data-dpdelit]')){dp.form.items.splice(+t.closest('[data-dpi]').dataset.dpi,1);dpFormPaint();}
    else if(t.closest('[data-dpdel]')){
      const id=dp.form.id,code=dp.form.code;dlg.close();
      if(!await ask(code+' silinsin mi? Çöp Kutusu\'na taşınır.','Sil'))return;
      try{await dpApi('DELETE','depotmove='+id);toast(code+' silindi.');dpLoad();}catch(x){toast(x.message);}
    }else if(t.closest('[data-dpdelfile]')){
      const id=t.closest('[data-dpdelfile]').dataset.dpdelfile;
      try{await dpApi('DELETE','depotfile='+id);dp.form.files=dp.form.files.filter(x=>x.id!==id);dpFormPaint();toast('Belge Çöp Kutusu\'na taşındı.');dpLoad();}catch(x){dpErr(x.message);}
    }
    return;
  }
  if(view!=='depot'||t.closest('[data-dpstop]'))return;
  const tab=t.closest('[data-dptab]');if(tab){dp.tab=tab.dataset.dptab;dpPaint();return;}
  if(t.closest('#dpNew')){dpFormOpen('');return;}
  const ed=t.closest('[data-dpedit]');if(ed){dpFormOpen(ed.dataset.dpedit);return;}
  const s=t.closest('[data-dpship]');if(s){if(!sh.loaded)await shLoad();shOpen(s.dataset.dpship);return;}
  const row=t.closest('[data-dpmodel]');if(row){dp.open=dp.open===row.dataset.dpmodel?'':row.dataset.dpmodel;dpPaint();}
});
document.addEventListener('keydown',e=>{if(view==='depot'&&e.key==='Enter'&&e.target.matches('tr.dp-row'))e.target.click();});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.id==='dpQ'){dp.q=t.value;dpPaint();const q=$('dpQ');q.focus();q.setSelectionRange(q.value.length,q.value.length);return;}
  if(!t.closest('#dpDlg')||!dp.form)return;
  if(t.dataset.dpf)dp.form[t.dataset.dpf]=t.value;
  else if(t.dataset.dpit)dp.form.items[+t.closest('[data-dpi]').dataset.dpi][t.dataset.dpit]=t.value;
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(!t.closest('#dpDlg')||!dp.form||t.dataset.dpf!=='status')return;
  dp.form.status=t.value;
  const files=$('dpFile')?.files;dpFormPaint();if(files&&$('dpFile'))$('dpFile').files=files;   // seçili dosya kaybolmasın
});
