/* Depo: stok, sevk planı ve hareketler. index.html'in genel değişkenlerini kullanır ($, esc, nf, toast, ask, view, render, db…).
   API: /api/files?depot… (lib/depot.js). Stoka giriş "Depoda"/"Teslim Edildi" sevkiyatlardan gelir; burada yalnızca çıkış yazılır. */
const DP_ST={planlandi:['Planlandı','var(--s-aday)'],cikti:['Çıktı','var(--s-inceleme)'],teslim:['Teslim Edildi','var(--s-onay)']};
const DP_CARRIER={depo:'Depo Gönderecek',biz:'Biz Teslim Alacağız'};
const DP_TABS=[['stok','Stok'],['plan','Sevk Planı'],['hareket','Hareketler']];
const dp={tab:'stok',moves:[],incoming:[],loaded:false,busy:false,err:'',owner:false,delFiles:false,q:'',open:'',images:{},form:null,saving:false};

async function dpApi(method,qs,body){
  const r=await fetch('/api/files?'+qs,{method,credentials:'same-origin',headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  if(r.status===401){location.replace('/login.html');throw new Error('401');}
  const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||('HTTP '+r.status));return d;
}
async function dpLoad(){
  if(dp.busy)return;dp.busy=true;
  try{const d=await dpApi('GET','depot=1');dp.moves=d.moves||[];dp.incoming=d.incoming||[];dp.images=d.images||{};dp.owner=!!d.owner;dp.delFiles=!!d.delFiles;dp.err='';}
  catch(e){dp.err=e.message;}
  dp.loaded=true;dp.busy=false;
  if(view==='depot')dpPaint();
}
function renderDepot(){
  setPageTitle();
  $('view').innerHTML='<div id="dpRoot"></div>';
  dpPaint();dpLoad();
}
// Ürün başına stok: giren (depodaki sevkiyatlar) − çıkan; planlanan ayrıca.
function dpStock(){
  const m=new Map(),get=k=>{if(!m.has(k))m.set(k,{model:k,in:0,out:0,plan:0,way:0});return m.get(k);};
  for(const r of dp.incoming){const x=get(r.model);if(r.in)x.in+=r.qty;else x.way+=r.qty;}
  for(const mv of dp.moves)for(const it of mv.items||[]){const x=get(it.model);if(mv.status==='planlandi')x.plan+=it.qty;else x.out+=it.qty;}
  for(const x of m.values()){x.stock=x.in-x.out;x.left=x.stock-x.plan;}
  return [...m.values()].sort((a,b)=>a.model.localeCompare(b.model,'tr',{numeric:true}));
}
const dpUnit='<small class="dp-u">adet</small>';
const dpDest=m=>[m.site?shSiteLabel(m.site):'',m.to].filter(Boolean).join(' · ')||'—';
// Fotoğraf yüklenene kadar ürün türüne göre temsili çizim: DC kabin, AC duvar ünitesi ya da kutu.
const DP_ART={dc:'<rect x="18" y="6" width="28" height="52" rx="4"/><rect x="24" y="12" width="16" height="12" rx="1.5"/><path d="M33 29l-5 8h4l-1 7 5-9h-4z"/><path d="M46 20c8 0 8 8 8 14v10a4 4 0 0 1-8 0M14 58h36"/>',
  ac:'<rect x="17" y="8" width="30" height="40" rx="9"/><circle cx="32" cy="24" r="7"/><path d="M33 20l-3 5h4l-3 4M32 48v5c0 7 18 7 18-3V36"/>',
  box:'<path d="M10 20l22-11 22 11v25L32 56 10 45zM10 20l22 11 22-11M32 31v25"/>'};
function dpArt(model){
  const kw=+((/(\d+(?:[.,]\d+)?)\s*kw(?!h)/i.exec(model)||[])[1]||'').replace(',','.');
  const k=/\bDC\b/i.test(model)||kw>=30?'dc':/\bAC\b/i.test(model)||kw?'ac':'box';
  return `<svg class="dp-art" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DP_ART[k]}</svg>`;
}
const dpPic=model=>dp.images[model]?`<img src="/api/files?download=${dp.images[model]}&dep=img&inline=1" alt="" loading="lazy">`:dpArt(model);
const dpImei=sn=>{for(const r of dp.incoming)for(const v of r.devices||[])if(v.sn===sn)return v.imei||'';return '';};
const dpSerials=i=>(i.serials||[]).map(sn=>{const im=dpImei(sn);return `<span class="dp-sn" translate="no">${esc(sn)}${im?` <i>IMEI ${esc(im)}</i>`:''}</span>`;}).join('');
// Depodaki (girişi yapılmış) cihazlardan, bu üründe başka kayıtta ya da bu formda kullanılmamış olanlar.
function dpSnFree(model){
  const used=new Set();
  for(const m of dp.moves)if(String(m.id)!==String(dp.form&&dp.form.id))for(const i of m.items||[])(i.serials||[]).forEach(v=>used.add(v));
  for(const i of (dp.form&&dp.form.items)||[])String(i.serials||'').split(/[\n,;]+/).map(v=>v.trim()).filter(Boolean).forEach(v=>used.add(v));
  return dp.incoming.filter(r=>r.in&&r.model===model).flatMap(r=>(r.devices||[]).filter(v=>v.sn&&!used.has(v.sn)));
}
const dpSnPick=it=>{const l=it.model?dpSnFree(it.model):[];
  return `<select data-dpsn aria-label="Depodaki cihazlardan seç"><option value="">${it.model?(l.length?`Depodaki cihazlardan seç (${l.length})…`:'Depoda seçilebilir cihaz yok'):'Önce ürünü seçin'}</option>${l.map(v=>`<option value="${esc(v.sn)}">${esc(v.sn+(v.imei?' · '+v.imei:''))}</option>`).join('')}</select>`;};
const dpItems=m=>(m.items||[]).map(i=>`<span class="dp-chip"><span class="dp-thumb">${dpPic(i.model)}</span><span translate="no">${esc(i.model)}</span> <b>× ${nf.format(i.qty)}</b> ${dpUnit}${(i.serials||[]).length?`<span class="dp-sns">${dpSerials(i)}</span>`:''}</span>`).join('');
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
const dpMoveHay=m=>[m.code,dpDest(m),m.address,m.waybill,m.note,...(m.items||[]).flatMap(i=>[i.model,...(i.serials||[]),...(i.serials||[]).map(dpImei)])].join(' ');
const dpEmpty=t=>`<p class="note dp-empty">${t}</p>`;

function dpStockHtml(){
  const rows=dpStock().filter(x=>dpHit(x.model));
  if(!rows.length)return dpEmpty(dp.q?'Aramaya uyan ürün yok.':'Henüz ürün yok. Sevkiyatlar\'da bir kayıt "Depoda" olunca ürünleri burada görünür.');
  const stat=(t,v,cls='')=>`<span class="dp-stat ${cls}"><small>${t}</small><b>${v?nf.format(v):'—'}</b></span>`;
  const sel=rows.find(x=>x.model===dp.open);
  return `<div class="dp-cards">${rows.map(x=>{const open=dp.open===x.model;return `<article class="dp-card dp-row${open?' on':''}" data-dpmodel="${esc(x.model)}" tabindex="0" aria-expanded="${open}">
      <div class="dp-pic">${dpPic(x.model)}${isRO()?'':`<label class="dp-up" data-dpstop><span>${dp.images[x.model]?'Görseli Değiştir':'Görsel Ekle'}</span><input type="file" accept=".jpg,.jpeg,.png" data-dpimg="${esc(x.model)}"></label>`}</div>
      <div class="dp-info"><h3 translate="no">${esc(x.model)}</h3>
        <p class="dp-big"><b>${nf.format(x.stock)}</b> <span>adet</span> <em>Depoda</em></p>
        <div class="dp-stats">${stat('Planlanan Çıkış',x.plan)}<span class="dp-stat ${x.left<0?'dp-bad':''}"><small>Plan Sonrası</small><b>${nf.format(x.left)}</b></span>${stat('Yolda',x.way)}${stat('Çıkan',x.out)}</div></div></article>`;}).join('')}</div>
    ${sel?`<div class="dp-hist"><h4 translate="no">${esc(sel.model)}</h4>${dpModelHtml(sel)}</div>`:''}
    <p class="note">Sayılar adettir. Bir ürüne tıklayınca giriş ve çıkış geçmişi açılır.</p>`;
}
function dpModelHtml(x){
  const hist=[
    ...dp.incoming.filter(r=>r.model===x.model&&r.in).map(r=>({d:r.date,html:`<span class="dp-in">Giriş</span><b class="num">+${nf.format(r.qty)}</b>${dpUnit}<button type="button" class="dp-link" data-dpship="${esc(r.shipId)}" translate="no">${esc([r.code,r.no].filter(Boolean).join(' · '))}</button>`})),
    ...dp.moves.filter(m=>(m.items||[]).some(i=>i.model===x.model)).map(m=>{const q=m.items.filter(i=>i.model===x.model).reduce((a,i)=>a+i.qty,0);
      return {d:m.date,html:`<span class="${m.status==='planlandi'?'dp-pl':'dp-out'}">${m.status==='planlandi'?'Planlandı':'Çıkış'}</span><b class="num">−${nf.format(q)}</b>${dpUnit}<button type="button" class="dp-link" data-dpedit="${m.id}" translate="no">${esc([m.code,m.waybill].filter(Boolean).join(' · '))}</button><span translate="no">${esc(dpDest(m))}</span>`};}),
  ].sort((a,b)=>String(b.d).localeCompare(String(a.d)));
  const dv=dp.incoming.filter(r=>r.model===x.model&&r.in).flatMap(r=>(r.devices||[]).map(v=>({...v,code:r.code}))),
    devHtml=dv.length?`<h5 class="dp-dh">Cihazlar <small>${nf.format(dv.length)} kayıt</small></h5><table class="dp-dtbl"><thead><tr><th>Seri No</th><th>IMEI</th><th>Sevkiyat</th></tr></thead><tbody>${dv.map(v=>`<tr><td translate="no">${esc(v.sn||'—')}</td><td translate="no">${esc(v.imei||'—')}</td><td translate="no">${esc(v.code||'')}</td></tr>`).join('')}</tbody></table>`:'';
  return devHtml+(hist.map(h=>`<div class="dp-h"><span>${h.d?esc(fmtDay(h.d)):'—'}</span>${h.html}</div>`).join('')||dpEmpty('Henüz hareket yok.'));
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
      <div class="s"><label>Seri No (isteğe bağlı)${ro?'':dpSnPick(it)}<textarea rows="${Math.min(6,Math.max(1,String(it.serials||'').split('\n').filter(Boolean).length))}" data-dpit="serials" placeholder="Listeden seçin ya da her satıra bir seri no yazın" ${dis}>${esc(it.serials)}</textarea></label></div>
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
// Fotoğraf tarayıcıda küçültülür (en uzun kenar 900 px) ve Blob'a yüklenir.
async function dpImage(model,file){
  try{
    if(!/\.(jpe?g|png)$/i.test(file.name))throw new Error('Görsel JPG ya da PNG olmalı');
    if(!window.VercelBlobClient)throw new Error('Yükleme bileşeni yüklenemedi; sayfayı yenileyin');
    const png=/\.png$/i.test(file.name),type=png?'image/png':'image/jpeg',name=png?'urun.png':'urun.jpg';
    const bmp=await createImageBitmap(file),k=Math.min(1,900/Math.max(bmp.width,bmp.height));
    const c=document.createElement('canvas');c.width=Math.round(bmp.width*k)||1;c.height=Math.round(bmp.height*k)||1;
    c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
    const small=await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(new Error('Görsel okunamadı')),type,.86));
    const blob=await VercelBlobClient.upload(`depot/img/${uid()}-${name}`,small,{access:'private',handleUploadUrl:'/api/files',contentType:type});
    await dpApi('POST','',{action:'depotimage',model,name,pathname:blob.pathname});
    toast('Görsel kaydedildi.');await dpLoad();
  }catch(e){toast(e.message);}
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
document.addEventListener('keydown',e=>{if(view==='depot'&&e.key==='Enter'&&e.target.matches('.dp-row'))e.target.click();});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.id==='dpQ'){dp.q=t.value;dpPaint();const q=$('dpQ');q.focus();q.setSelectionRange(q.value.length,q.value.length);return;}
  if(!t.closest('#dpDlg')||!dp.form)return;
  if(t.dataset.dpf)dp.form[t.dataset.dpf]=t.value;
  else if(t.dataset.dpit)dp.form.items[+t.closest('[data-dpi]').dataset.dpi][t.dataset.dpit]=t.value;
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.dataset.dpsn!==undefined&&t.closest('#dpDlg')&&dp.form){const it=dp.form.items[+t.closest('[data-dpi]').dataset.dpi];if(t.value){it.serials=String(it.serials||'').split('\n').filter(v=>v.trim()).concat(t.value).join('\n');const n=it.serials.split('\n').length;if(!(+it.qty>=n))it.qty=n;const files=$('dpFile')?.files;dpFormPaint();if(files&&$('dpFile'))$('dpFile').files=files;}return;}
  if(t.dataset.dpit==='model'&&t.closest('#dpDlg')&&dp.form){const files=$('dpFile')?.files;dpFormPaint();if(files&&$('dpFile'))$('dpFile').files=files;return;}
  if(t.dataset.dpimg!==undefined){const f=t.files[0];if(f)dpImage(t.dataset.dpimg,f);return;}
  if(!t.closest('#dpDlg')||!dp.form||t.dataset.dpf!=='status')return;
  dp.form.status=t.value;
  const files=$('dpFile')?.files;dpFormPaint();if(files&&$('dpFile'))$('dpFile').files=files;   // seçili dosya kaybolmasın
});
