/* Talepler: gelen istekleri (yazı, video, ses, fotoğraf) takip eder. index.html'in genel değişkenlerini kullanır ($, esc, toast, ask, view, render, me…).
   API: /api/files?desk=… (lib/desk.js). Yazma yalnızca sahipte; diğerleri salt okunur görür. */
const DK_ST=[['bekliyor','Bekliyor','var(--stg-08)'],['yapiliyor','Yapılıyor','var(--stg-04)'],['onay','Onay Bekleniyor','var(--p-star)'],['donus','Dönüş Bekleniyor','var(--stg-09)'],['yapildi','Yapıldı','var(--ok)'],['askida','Askıda','var(--no)'],['arsiv','Arşiv','var(--s-aday)']];
const DK_TYPES={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',heic:'image/heic',mp4:'video/mp4',mov:'video/quicktime',m4v:'video/x-m4v',webm:'video/webm','3gp':'video/3gpp',mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',wav:'audio/wav',weba:'audio/webm',amr:'audio/amr',pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',txt:'text/plain'};
const DK_MAX=300*1024*1024;
const dk={rows:[],loaded:false,busy:false,err:'',owner:false,status:'bekliyor',q:'',id:'',one:null,up:{},pick:[],creating:false};
const dkSt=k=>DK_ST.find(x=>x[0]===k)||DK_ST[0];
const dkExt=n=>{const m=/\.([A-Za-z0-9]{1,8})$/.exec(String(n||''));return m?m[1].toLowerCase():'';};
const dkKindOf=n=>{const m=DK_TYPES[dkExt(n)]||'';return m.startsWith('video/')?'video':m.startsWith('audio/')?'audio':m.startsWith('image/')?'image':'file';};
const dkUrl=(id,inline)=>'/api/files?download='+encodeURIComponent(id)+'&desk=1'+(inline?'&inline=1':'');   // sabit adres: sayfa yenilenince değişmez, oynayan video başa sarmaz
async function dkApi(method,qs,body){
  const r=await fetch('/api/files?'+qs,{method,credentials:'same-origin',headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  if(r.status===401){location.replace('/login.html');throw new Error('401');}
  const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||('HTTP '+r.status));return d;
}
const dkBadge=k=>{const s=dkSt(k);return `<span class="dk-bd" style="--c:${s[2]}">${esc(s[1])}</span>`;};
const dkOne=t=>String(t||'').replace(/\s+/g,' ').trim();
const dkSummary=r=>dkOne(r.msg)||dkOne(r.firstTr)||dkOne(r.firstName)||'';
const dkDate=v=>v?new Date(v).toLocaleDateString(LOC,{day:'2-digit',month:'2-digit',year:'numeric'}):'';
const dkSize=n=>n>=1048576?(n/1048576).toFixed(1).replace('.',',')+' MB':Math.max(1,Math.round(n/1024))+' KB';

async function dkLoad(){
  if(dk.busy)return;dk.busy=true;
  try{const d=await dkApi('GET','desk=list');dk.rows=d.requests||[];dk.owner=!!d.owner;dk.err='';}
  catch(e){dk.err=e.message;}
  dk.loaded=true;dk.busy=false;
  if(view==='desk'&&!dk.id){const had=!!$('dkNew'),q=$('dkQ'),focus=document.activeElement===q;if(had!==dk.owner){dkPaintHead();if(focus){const n=$('dkQ');n.focus();n.setSelectionRange(n.value.length,n.value.length);}}dkPaintList();}   // sahiplik sunucudan gelince "Yeni Talep" düğmesi eklenir
}
function renderDesk(){
  setPageTitle();
  if(dk.id){dkOpen(dk.id);return;}
  $('view').innerHTML='<div id="dkRoot"></div>';
  dkPaintHead();dkPaintList();
  dkLoad();
}
const dkCount=k=>dk.rows.filter(r=>r.status===k).length;
function dkPaintHead(){
  const w=$('dkRoot');if(!w)return;
  w.innerHTML=`<div class="dk-cards">${DK_ST.map(([k,t,c])=>`<button type="button" class="dk-card${dk.status===k&&!dk.q?' on':''}" data-dkst="${k}" style="--c:${c}"><span>${esc(t)}</span><strong id="dkN-${k}">${nf.format(dkCount(k))}</strong></button>`).join('')}</div>
    <div class="dk-tools"><input type="search" id="dkQ" placeholder="Talep no, mesaj, yapılan not ya da döküm ara…" value="${esc(dk.q)}" aria-label="Ara"><div class="dk-sp">${dk.owner?'<button type="button" class="primary" id="dkNew">Yeni Talep</button>':''}<button type="button" id="dkRep">Rapor Oluştur</button></div></div>
    <div id="dkList" class="dk-list"></div>`;
}
function dkMatch(r,q){
  const t=q.toLowerCase();
  return (r.code+' '+r.msg+' '+r.note+' '+r.hay).toLowerCase().includes(t)||String(r.id)===q.replace(/\D/g,'').replace(/^0+/,'');
}
function dkPaintList(){
  const l=$('dkList');if(!l)return;
  DK_ST.forEach(([k])=>{const e=$('dkN-'+k);if(e)e.textContent=nf.format(dkCount(k));});
  document.querySelectorAll('.dk-card').forEach(b=>b.classList.toggle('on',b.dataset.dkst===dk.status&&!dk.q));
  if(dk.err){l.innerHTML=`<p class="alert">${esc(dk.err)}</p>`;return;}
  if(!dk.loaded){l.innerHTML='<p class="note">Yükleniyor…</p>';return;}
  const q=dk.q.trim();
  const rows=q?dk.rows.filter(r=>dkMatch(r,q)):dk.rows.filter(r=>r.status===dk.status);   // arama yazılınca tüm durumlarda aranır
  l.innerHTML=rows.length?rows.map(r=>{const s=dkSummary(r),n=r.nIn+r.nOut;
    return `<div class="dk-row" role="button" tabindex="0" data-dkopen="${esc(r.id)}"><b translate="no">${esc(r.code)}</b><span class="dk-sum${s?'':' dim'}" translate="${s?'no':'yes'}">${s?esc(s):'İçerik yok'}</span><small>${esc(dkDate(r.createdAt))}</small>
      <span class="dk-n"><small title="Gelen dosya">${r.nIn?'↓ '+r.nIn:''}</small><small title="Yapılan dosya">${r.nOut?'↑ '+r.nOut:''}</small></span>
      <span style="display:flex;gap:8px;align-items:center">${dk.owner&&r.status==='yapildi'?`<button type="button" class="dk-arc" data-dkarc="${esc(r.id)}">Arşive Ekle</button>`:''}${dkBadge(r.status)}</span></div>`;}).join('')
    :`<div class="dk-empty">${q?'Aramaya uyan talep yok.':dk.rows.length?'Bu durumda talep yok.':dk.owner?'Henüz talep yok. "Yeni Talep" ile ilkini ekleyin.':'Henüz talep yok.'}</div>`;
}

/* ---- Detay ---- */
async function dkOpen(id){
  dk.id=id;dk.one=null;
  $('view').innerHTML='<div id="dkRoot"><section class="box"><p class="note">Yükleniyor…</p></section></div>';
  try{const d=await dkApi('GET','desk='+encodeURIComponent(id));if(dk.id!==id)return;dk.one=d;dk.owner=!!d.owner;}
  catch(e){if(dk.id!==id)return;dk.one={error:e.message};}
  if(view==='desk')dkPaintOne();
}
function dkBack(){dk.id='';dk.one=null;render();window.scrollTo(0,0);}
function dkFileHtml(f,own){
  const k=dkKindOf(f.name),u=dkUrl(f.id,true);
  const media=k==='video'?`<video controls preload="metadata" src="${u}"></video>`:k==='image'?`<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="${esc(f.name)}" loading="lazy"></a>`:k==='audio'?`<audio controls preload="metadata" src="${u}"></audio>`:`<a href="${u}" target="_blank" rel="noopener" translate="no">${esc(f.name)}</a>`;
  const tr=(k==='video'||k==='audio')&&(own||f.transcript)?`<div class="dk-tr"><span>Konuşmanın Dökümü</span>${own?`<textarea data-dktr="${esc(f.id)}" data-orig="${esc(f.transcript)}" placeholder="Videodaki ya da sesteki konuşmayı buraya yazın">${esc(f.transcript)}</textarea><button type="button" class="save dk-save" data-dktrsave="${esc(f.id)}" hidden>Kaydet</button>`:`<p class="dk-txt" translate="no">${esc(f.transcript)}</p>`}</div>`:'';
  return `<div class="dk-file">${media}<div class="dk-fh"><span translate="no">${k==='file'?'':esc(f.name)+' · '}${esc(dkSize(f.size))}</span><span>${k==='file'?'':`<a href="${dkUrl(f.id,false)}">İndir</a>`}${own?` <button type="button" class="ic ic-del" data-dkfdel="${esc(f.id)}" title="Sil" aria-label="Sil">${typeof SH_I!=='undefined'?SH_I.del:'Sil'}</button>`:''}</span></div>${tr}</div>`;
}
const dkUpsHtml=side=>(dk.up[side]||[]).map(u=>`<p class="dk-up${u.err?' err':''}"><span translate="no">${esc(u.name)}</span> ${u.err?esc(u.err):Math.round(u.pct)+'%'}</p>`).join('');
function dkPaintOne(){
  const w=$('dkRoot');if(!w)return;
  const d=dk.one;
  if(!d){w.innerHTML='<section class="box"><p class="note">Yükleniyor…</p></section>';return;}
  if(d.error){w.innerHTML=`<p><button type="button" class="ghost" data-dkback>← Listeye Dön</button></p><section class="box"><p class="alert">${esc(d.error)}</p></section>`;return;}
  const r=d.request,own=!!d.owner;
  const side=(kind,title,cls,field,ph)=>{
    const files=d.files.filter(f=>f.kind===kind);
    const val=kind==='in'?r.msg:r.note;
    const body=own?`<textarea data-dkf="${field}" data-orig="${esc(val)}" placeholder="${ph}">${esc(val)}</textarea><button type="button" class="save dk-save" data-dksave="${field}" hidden>Kaydet</button>`
      :(val?`<p class="dk-txt" translate="no">${esc(val)}</p>`:'<p class="note">Boş.</p>');
    return `<section class="dk-col ${cls}"><h3>${title}</h3>${body}
      <div class="dk-files" id="dkFiles-${kind}">${files.map(f=>dkFileHtml(f,own)).join('')}</div>
      <div id="dkUps-${kind}">${dkUpsHtml(kind)}</div>
      ${own?`<div class="dk-drop" data-dkdrop="${kind}" tabindex="0">Dosya sürükleyin, tıklayıp seçin ya da yapıştırın (Ctrl+V)<input type="file" multiple hidden data-dkpick="${kind}"></div>`:''}</section>`;
  };
  w.innerHTML=`<div class="dk-top"><button type="button" class="ghost" data-dkback>← Listeye Dön</button><span class="dk-meta"><b translate="no">${esc(r.code)}</b> · ${esc(fmtDt(r.createdAt))}${r.doneAt?' · Yapıldı: '+esc(fmtDt(r.doneAt)):''}</span></div>
    <div class="dk-sts${own?'':' ro'}">${DK_ST.map(([k,t,c])=>`<button type="button" data-dkset="${k}" style="--c:${c}" class="${r.status===k?'on':''}"${own?'':' tabindex="-1"'}>${esc(t)}</button>`).join('')}</div>
    <div class="dk-cols">${side('in','Gelen Talep','dk-in','msg','Gelen talebin metni')}${side('out','Yapılan','dk-out','note','Ne yaptın?')}</div>
    ${own?'<div class="dk-del"><button type="button" data-dkdelreq>Talebi Sil</button></div>':''}`;
}
async function dkReload(){const id=dk.id;if(!id)return;try{const d=await dkApi('GET','desk='+encodeURIComponent(id));if(dk.id!==id)return;dk.one=d;}catch(e){}if(view==='desk'&&dk.id===id)dkPaintOne();}

/* ---- Yükleme: tarayıcı doğrudan Vercel Blob'a yükler; yol dosya adından türetilmez ---- */
async function dkUpload(rid,kind,files,after){
  let ok=0;const list=dk.up[kind]=dk.up[kind]||[];
  for(const file of [...files]){
    const ext=dkExt(file.name),it={name:file.name,pct:0,err:''};list.push(it);dkPaintUps(kind);
    try{
      if(!DK_TYPES[ext])throw new Error('Bu dosya türü desteklenmiyor');
      if(file.size>DK_MAX)throw new Error(`${file.name} (${dkSize(file.size)}) 300 MB sınırını aşıyor`);
      if(!window.VercelBlobClient)throw new Error('Yükleme bileşeni yüklenemedi; sayfayı yenileyin');
      const blob=await VercelBlobClient.upload(`desk/${rid}/${uid()}.${ext.replace(/[^a-z0-9]/g,'').slice(0,8)||'bin'}`,file,{access:'private',handleUploadUrl:'/api/files',contentType:DK_TYPES[ext],multipart:file.size>8*1048576,onUploadProgress:p=>{it.pct=p.percentage;dkPaintUps(kind);}});
      await dkApi('POST','',{action:'deskfile',desk:rid,kind,name:file.name,pathname:blob.pathname});
      it.pct=100;ok++;
    }catch(e){it.err=e.message;dkPaintUps(kind);}
  }
  dk.up[kind]=(dk.up[kind]||[]).filter(u=>u.err);
  if(ok)toast(ok+' dosya yüklendi.');
  if(after!==false&&dk.id===rid&&view==='desk')await dkReload();
  return ok;
}
function dkPaintUps(kind){const e=$('dkUps-'+kind);if(e)e.innerHTML=dkUpsHtml(kind);}

/* ---- Yeni talep penceresi ---- */
function dkNewDlg(){
  let d=$('dkNewDlg');
  if(!d){d=document.createElement('dialog');d.id='dkNewDlg';document.body.appendChild(d);
    d.addEventListener('paste',e=>{const fs=[...(e.clipboardData?e.clipboardData.files:[])];if(fs.length){e.preventDefault();dkAddPick(fs);}});
    d.addEventListener('click',e=>{
      const t=e.target;
      if(t.closest('[data-dkdrop]'))d.querySelector('input[type=file]').click();
      const x=t.closest('[data-dkunpick]');if(x){dk.pick.splice(+x.dataset.dkunpick,1);dkPaintPick();}
      if(t.id==='dkNewCancel')d.close();
      if(t.id==='dkNewOk')dkCreate();
    });
    d.addEventListener('change',e=>{if(e.target.matches('input[type=file]')){dkAddPick(e.target.files);e.target.value='';}});
    d.addEventListener('dragover',e=>{e.preventDefault();});
    d.addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer&&e.dataTransfer.files.length)dkAddPick(e.dataTransfer.files);});
  }
  dk.pick=[];
  d.innerHTML=`<h3 style="margin:0 0 10px">Yeni Talep</h3><textarea id="dkNewMsg" placeholder="Gelen talebi yazın ya da yapıştırın…" aria-label="Mesaj"></textarea>
    <div class="dk-drop" data-dkdrop="in" tabindex="0">Dosya sürükleyin, tıklayıp seçin ya da yapıştırın (Ctrl+V)<input type="file" multiple hidden></div><div class="dk-picked" id="dkPicked"></div>
    <p class="alert" id="dkNewErr" hidden></p><div class="row" style="margin-top:14px"><button type="button" id="dkNewCancel">Vazgeç</button><button type="button" class="primary" id="dkNewOk">Kaydet</button></div>`;
  d.showModal();$('dkNewMsg').focus();
}
function dkAddPick(files){
  for(const f of [...files]){
    const ext=dkExt(f.name||'');
    if(!f.name||!DK_TYPES[ext]){toast((f.name||'Dosya')+': bu dosya türü desteklenmiyor.');continue;}
    dk.pick.push(f);
  }
  dkPaintPick();
}
function dkPaintPick(){const e=$('dkPicked');if(e)e.innerHTML=dk.pick.map((f,i)=>`<span><span translate="no">${esc(f.name)} · ${esc(dkSize(f.size))}</span><button type="button" class="ghost" data-dkunpick="${i}">Kaldır</button></span>`).join('');}
async function dkCreate(){
  if(dk.creating)return;
  const msg=$('dkNewMsg').value.trim(),err=$('dkNewErr');err.hidden=true;
  if(!msg&&!dk.pick.length){err.textContent='Mesaj yazın ya da dosya ekleyin.';err.hidden=false;return;}
  dk.creating=true;$('dkNewOk').disabled=true;
  try{
    const d=await dkApi('POST','desk=new',{msg,files:dk.pick.length>0});
    const id=d.request.id,files=dk.pick;dk.pick=[];
    $('dkNewDlg').close();
    dk.status='bekliyor';dk.q='';
    let ok=files.length?await dkUpload(id,'in',files,false):0;
    toast(files.length&&ok<files.length?'Talep açıldı; bazı dosyalar yüklenemedi, talebin içinden ekleyin.':'Talep açıldı.');
    dk.id=id;dk.rows=[];dk.loaded=false;render();
  }catch(e){err.textContent=e.message;err.hidden=false;}
  finally{dk.creating=false;const b=$('dkNewOk');if(b)b.disabled=false;}
}

/* ---- Rapor: yalnızca Yapıldı olanlar; yeni pencerede yazdırılır ---- */
async function dkReport(){
  let d;try{d=await dkApi('GET','desk=report');}catch(e){toast(e.message);return;}
  const rows=d.requests||[];
  if(!rows.length){toast('Yapıldı durumunda talep yok.');return;}
  const w=window.open('','_blank');
  if(!w){toast('Açılır pencere engellendi; tarayıcıdan bu site için izin verin.');return;}
  const H=v=>esc(v).replace(/\n/g,'<br>');
  const nm=(r,k)=>r.files.filter(f=>f.kind===k).map(f=>f.name);
  const items=rows.map(r=>`<section><h2>${esc(r.code)}<small>${esc(dkDate(r.createdAt))}${r.doneAt?' → '+esc(dkDate(r.doneAt)):''}</small></h2>
    <h4>Gelen Talep</h4><p>${r.msg?H(r.msg):'—'}</p>${nm(r,'in').length?`<p class="f">Dosyalar: ${nm(r,'in').map(esc).join(', ')}</p>`:''}
    <h4>Yapılan</h4><p>${r.note?H(r.note):'—'}</p>${nm(r,'out').length?`<p class="f">Dosyalar: ${nm(r,'out').map(esc).join(', ')}</p>`:''}</section>`).join('');
  const logo=location.origin+'/ekonix-logo.jpeg';
  w.document.write(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Talepler Raporu</title><style>
    @page{size:A4;margin:16mm}body{font-family:Arial,Helvetica,sans-serif;color:#10202e;margin:0;font-size:12.5px;line-height:1.5}
    .wm{position:fixed;inset:0;z-index:-1;display:flex;align-items:center;justify-content:center;pointer-events:none}.wm img{width:70%;opacity:.07;transform:rotate(-30deg)}
    h1{font-size:20px;margin:0 0 4px;color:#0b2e57}.sub{color:#5b6a7a;margin:0 0 18px}section{break-inside:avoid;border-top:2px solid #0b2e57;padding:10px 0 12px}
    h2{font-size:14px;margin:0 0 6px;color:#0b2e57}h2 small{font-weight:400;color:#5b6a7a;margin-left:10px;font-size:11.5px}h4{margin:8px 0 2px;font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:#38485a}p{margin:0}.f{color:#5b6a7a;font-size:11.5px;margin-top:3px}
  </style></head><body><div class="wm"><img id="wm" src="${logo}" alt=""></div><h1>Talepler Raporu</h1><p class="sub">Yapıldı durumundaki ${rows.length} talep · ${esc(new Date().toLocaleDateString(LOC))}</p>${items}</body></html>`);
  w.document.close();
  // Filigran yüklenmeden yazdırılırsa PDF'te çıkmaz: logo yüklenince yazdırılır.
  const img=w.document.getElementById('wm'),go=()=>{try{w.focus();w.print();}catch(e){}};
  if(img.complete)go();else{img.onload=go;img.onerror=go;}
}

/* ---- Olaylar ---- */
async function dkSetStatus(id,status){
  try{await dkApi('PUT','desk='+encodeURIComponent(id),{status});
    const r=dk.rows.find(x=>x.id===id);if(r){r.status=status;}
    if(dk.one&&dk.one.request&&dk.one.request.id===id)await dkReload();
    return true;}
  catch(e){toast(e.message);return false;}
}
document.addEventListener('click',async e=>{
  if(view!=='desk')return;
  const t=e.target;
  const st=t.closest('[data-dkst]');if(st){dk.status=st.dataset.dkst;dk.q='';const q=$('dkQ');if(q)q.value='';dkPaintList();return;}
  if(t.closest('#dkNew')){dkNewDlg();return;}
  if(t.closest('#dkRep')){dkReport();return;}
  const arc=t.closest('[data-dkarc]');if(arc){e.stopPropagation();const id=arc.dataset.dkarc;if(await dkSetStatus(id,'arsiv')){toast('Arşive eklendi.');dkPaintList();}return;}
  const op=t.closest('[data-dkopen]');if(op){dkOpen(op.dataset.dkopen);window.scrollTo(0,0);return;}
  if(t.closest('[data-dkback]')){dkBack();return;}
  const set=t.closest('[data-dkset]');if(set&&dk.one&&dk.one.owner){const id=dk.id;if(await dkSetStatus(id,set.dataset.dkset))toast('Durum güncellendi.');return;}
  const sv=t.closest('[data-dksave]');if(sv){
    const f=sv.dataset.dksave,ta=document.querySelector(`[data-dkf="${f}"]`);
    try{await dkApi('PUT','desk='+encodeURIComponent(dk.id),f==='msg'?{msg:ta.value}:{note:ta.value});toast('Kaydedildi.');await dkReload();}catch(x){toast(x.message);}return;}
  const ts=t.closest('[data-dktrsave]');if(ts){
    const id=ts.dataset.dktrsave,ta=document.querySelector(`[data-dktr="${id}"]`);
    try{await dkApi('PUT','deskfile='+encodeURIComponent(id),{transcript:ta.value});toast('Döküm kaydedildi.');await dkReload();}catch(x){toast(x.message);}return;}
  const fd=t.closest('[data-dkfdel]');if(fd){
    if(!await ask('Bu dosya silinsin mi? Çöp Kutusu\'na taşınır; sahip hesap 30 gün içinde geri alabilir.','Dosyayı Sil'))return;
    try{await dkApi('DELETE','deskfile='+encodeURIComponent(fd.dataset.dkfdel));toast('Dosya silindi.');await dkReload();}catch(x){toast(x.message);}return;}
  if(t.closest('[data-dkdelreq]')){
    if(!await ask('Bu talep ve dosyaları silinsin mi? Çöp Kutusu\'na taşınır; sahip hesap 30 gün içinde geri alabilir.','Talebi Sil'))return;
    try{await dkApi('DELETE','desk='+encodeURIComponent(dk.id));toast('Talep silindi.');dk.rows=[];dk.loaded=false;dkBack();}catch(x){toast(x.message);}return;}
  const dr=t.closest('[data-dkdrop]');if(dr&&dr.closest('#dkRoot')){const i=dr.querySelector('input[type=file]');if(i&&t!==i)i.click();return;}
});
document.addEventListener('keydown',e=>{if(view==='desk'&&(e.key==='Enter'||e.key===' ')){const r=e.target.closest&&e.target.closest('[data-dkopen]');if(r&&e.target===r){e.preventDefault();dkOpen(r.dataset.dkopen);}}});
document.addEventListener('input',e=>{
  if(view!=='desk')return;
  const t=e.target;
  if(t.id==='dkQ'){dk.q=t.value;dkPaintList();return;}
  // Metin alanında "Kaydet" yalnızca metin değişince görünür.
  const f=t.dataset&&(t.dataset.dkf||t.dataset.dktr);if(f===undefined)return;
  const b=t.dataset.dkf?document.querySelector(`[data-dksave="${t.dataset.dkf}"]`):document.querySelector(`[data-dktrsave="${t.dataset.dktr}"]`);
  if(b)b.hidden=t.value===t.dataset.orig;
});
document.addEventListener('change',async e=>{
  if(view!=='desk')return;
  const p=e.target.closest&&e.target.closest('[data-dkpick]');if(p&&dk.id){const files=[...p.files];p.value='';if(files.length)await dkUpload(dk.id,p.dataset.dkpick,files);}
});
// Sürükle-bırak ve yapıştırma (detay sayfası): yapıştırılan dosya, imlecin bulunduğu kolona gider; bulunmuyorsa "Gelen".
document.addEventListener('dragover',e=>{if(view==='desk'&&e.target.closest&&e.target.closest('[data-dkdrop]')&&dk.id){e.preventDefault();e.target.closest('[data-dkdrop]').classList.add('over');}});
document.addEventListener('dragleave',e=>{const d=e.target.closest&&e.target.closest('[data-dkdrop]');if(d)d.classList.remove('over');});
document.addEventListener('drop',e=>{
  if(view!=='desk'||!dk.id)return;
  const d=e.target.closest&&e.target.closest('[data-dkdrop]');if(!d||d.closest('#dkNewDlg'))return;
  e.preventDefault();d.classList.remove('over');if(e.dataTransfer&&e.dataTransfer.files.length)dkUpload(dk.id,d.dataset.dkdrop,e.dataTransfer.files);
});
document.addEventListener('paste',e=>{
  if(view!=='desk'||!dk.id||!dk.one||!dk.one.owner||$('dkNewDlg')?.open)return;
  const fs=[...(e.clipboardData?e.clipboardData.files:[])];if(!fs.length)return;
  const col=e.target.closest&&e.target.closest('.dk-col');const kind=col&&col.classList.contains('dk-out')?'out':'in';
  e.preventDefault();dkUpload(dk.id,kind,fs);
});
