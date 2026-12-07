// GEÇİCİ: Excel listesinden toplu fırsat ekleme (yalnızca sahip). Kullanıcı kararıyla sonradan kaldırılacak.
// Kaldırmak için: bu dosya, index.html'deki <script src="/site-import.js"> satırı, #locImport düğmesi ve i18n'deki karşılıkları.
// Depo herkese açık olduğu için burada müşteri, kişi ya da proje adı yazılmaz; hepsi dosyadan ve pencereden gelir.
const SI_MODELS={'AC22':'Artemis V2','DC120':'Jupiter V5','DC180':'Titan V5'};   // kullanıcının seçtiği modeller
const SI_FIX={tarbzon:'Trabzon',trabzojn:'Trabzon','belediyes':'Belediyesi'};   // listede görülen yazım hataları
const SI_CENTER={'Mardin':'Artuklu'};   // "Merkez" yazılan ama merkez ilçesi ayrı adlı iller
const SI_HEADS={no:['s no','sno','no'],name:['proje adi'],il:['il'],ilce:['ilce'],share:['kar paylasim modeli'],contract:['sozlesme durumu'],rate:['kar orani'],place:['lokasyon tipi'],type:['istasyon tipi'],qty:['istasyon adet'],power:['istasyon gucu']};
const siClean=v=>String(v??'').replace(/\s+/g,' ').trim();
function siTitle(v){
  return siClean(v).split(' ').map((w,i)=>{
    const low=w.toLocaleLowerCase('tr-TR');
    if(SI_FIX[low])return SI_FIX[low];
    if(['avm','ac','dc'].includes(low))return low.toUpperCase();
    if(i&&['ve','ile'].includes(low))return low;
    return low.replace(/(^|[-/(])(\p{L})/gu,(m,a,b)=>a+b.toLocaleUpperCase('tr-TR'));
  }).join(' ');
}
const siSentence=v=>{const t=siClean(v).toLocaleLowerCase('tr-TR');return t.charAt(0).toLocaleUpperCase('tr-TR')+t.slice(1);};
// "12O KW" gibi harfle yazılmış sıfır düzeltilir, birim tek biçime çevrilir.
const siPower=v=>siClean(v).replace(/(\d)[Oo](?=\s*[Oo\d]*\s*[Kk][Ww])/g,'$10').replace(/\bkw\b/gi,'kW').replace(/\bADET\b/g,'adet');
function siPlaceName(raw,list){
  const w=siTitle(raw);return list.find(v=>refFold(v)===refFold(w))||'';
}
function siCatalog(kind,kw){
  const m=SI_MODELS[kind+kw];if(!m)return null;
  return catFlat().find(r=>r.p.type===kind&&r.p.model===m&&r.kw===kw)||null;
}
function siParseRow(o){
  const il=siPlaceName(o.il,window.TR_ILLER||Object.keys(window.TR_IL_ILCE||{}));
  const list=(window.TR_IL_ILCE||{})[il]||[];
  let ilce=siPlaceName(o.ilce,list);
  if(!ilce&&refFold(o.ilce)==='merkez'&&SI_CENTER[il])ilce=SI_CENTER[il];
  const qty=parseInt(o.qty,10)||0,power=siPower(o.power),type=siClean(o.type).replace('(','/').toUpperCase();
  const units=[];let unitNote='';
  const single=/^(\d+(?:[.,]\d+)?)\s*kW$/i.exec(power);
  let kw=single?parseFloat(single[1].replace(',','.')):0;
  if(kw===121)kw=120;
  const kind=kw&&kw<=22?'AC':'DC',rr=kw&&qty?siCatalog(kind,kw):null;
  if(rr){
    const p=rr.p,u=unit(kind,kw,p.sockets,qty,catLabel(rr));
    u.info=[p.conn,[p.volt,p.amp].filter(Boolean).join(' · '),p.ip,p.form].filter(Boolean).join(' · ');u.src=p.url;
    units.push(u);unitNote=`${qty} × ${u.model} ${kind}`;
  }else{
    unitNote=`Listede ${qty||'?'} adet${type?' ('+type+')':''}: ${power||'güç yazılmamış'}. `+(/\/|-/.test(power+type)?'Model ve dağılım netleşecek.':'Model seçilecek.');
    const picked=[...new Set([...power.matchAll(/(\d+)\s*kW/gi)].map(m=>+m[1]))].map(k=>siCatalog(k<=22?'AC':'DC',k)).filter(Boolean);
    if(picked.length)unitNote+=' Seçilen model: '+picked.map(r=>catLabel(r)+' '+r.p.type).join(', ')+'.';
  }
  const n=Number(o.rate),rate=siClean(o.rate)&&Number.isFinite(n)?'%'+Math.round(n*100):siSentence(o.rate);
  const notes=[['Kar paylaşım modeli',siSentence(o.share)],['Kar oranı',rate],['Sözleşme durumu',siSentence(o.contract)],['Lokasyon tipi',siSentence(o.place)],
    ['İstasyon',[type,qty?qty+' adet':'',power].filter(Boolean).join(', ')]].filter(v=>v[1]).map(v=>v[0]+': '+v[1]).join('\n');
  return {name:siTitle(o.name),il,ilce,units,unitNote,notes};
}
function siMapRows(rows){
  rows=rows.filter(r=>r.some(c=>siClean(c)));
  const idx={};(rows[0]||[]).forEach((h,i)=>{const k=Object.keys(SI_HEADS).find(k=>SI_HEADS[k].includes(refFold(h)));if(k&&idx[k]===undefined)idx[k]=i;});
  if(idx.name===undefined||idx.il===undefined)throw new Error('İlk satırda "Proje Adı" ve "İl" başlıkları olmalı');
  return rows.slice(1).map(r=>{const o={};for(const k in idx)o[k]=siClean(r[idx[k]]);return o;}).filter(o=>o.name).map(siParseRow);
}

let siRows=[];
function siDialog(){
  let d=$('siDlg');
  if(!d){d=document.createElement('dialog');d.id='siDlg';d.style.cssText='width:min(980px,95vw);max-width:95vw';document.body.appendChild(d);}
  return d;
}
function siContactOptions(selected){
  return '<option value="">Seçiniz</option>'+[...ct.rows].sort((a,b)=>ctName(a).localeCompare(ctName(b),'tr'))
    .map(c=>`<option value="${esc(c.id)}" translate="no" ${c.id===selected?'selected':''}>${esc(ctName(c)+(c.company?' · '+c.company:''))}</option>`).join('');
}
// Referans, Müşteri Bilgileri'ndeki şirket ya da kişi adından seçilir (kullanıcı kararı; elle yazılmaz).
function siRefOptions(selected){
  const uniq=list=>{const m=new Map();list.map(siClean).filter(Boolean).forEach(v=>{if(!m.has(refFold(v)))m.set(refFold(v),v);});return [...m.values()].sort((a,b)=>a.localeCompare(b,'tr'));};
  const group=(label,list)=>list.length?`<optgroup label="${label}">${list.map(v=>`<option value="${esc(v)}" translate="no" ${v===selected?'selected':''}>${esc(v)}</option>`).join('')}</optgroup>`:'';
  return '<option value="">Seçiniz</option>'+group('Şirketler',uniq(ct.rows.map(c=>c.company)))+group('Kişiler',uniq(ct.rows.map(ctName)));
}
const siKey=(name,il)=>refFold(name)+'|'+refFold(il);
async function siOpen(file){
  try{
    if(file.size>5*1048576)throw new Error('Dosya 5 MB sınırını aşıyor');
    siRows=siMapRows(await xlsxRows(await file.arrayBuffer()));
    if(!siRows.length)throw new Error('Dosyada aktarılacak satır yok');
    if(!ct.loaded)await loadContacts();
    if(!people.length)await loadPeople();
    const have=new Set(db.sites.map(s=>siKey(s.name,s.city)));
    const d=siDialog();
    d.innerHTML=`<h3>Excel'den Fırsat Ekle</h3>
      <p class="note">Hepsi 01 aşamasında ayrı fırsat olarak eklenir. Adları burada düzeltebilirsiniz; aynı ad ve ilde kayıt varsa işaretsiz gelir.</p>
      <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:0 0 12px">
        <label>Referans<select id="siRef">${siRefOptions('')}</select></label>
        <label>İletişim Kişisi<select id="siContact">${siContactOptions('')}</select></label>
        <button type="button" id="siNewContact">+ Yeni Kişi</button>
        <label>Sorumlu<select id="siLead"><option value="">Seçiniz</option>${people.map(x=>x.name||x.email).map(n=>`<option value="${esc(n)}" translate="no">${esc(n)}</option>`).join('')}</select></label>
      </div>
      <div class="scroll" style="max-height:48vh;overflow:auto"><table><thead><tr><th></th><th>Fırsat Adı</th><th>İl / İlçe</th><th>Şarj Üniteleri Açıklaması</th></tr></thead><tbody>
      ${siRows.map((r,i)=>{const dup=have.has(siKey(r.name,r.il));return `<tr data-si="${i}"><td><input type="checkbox" ${dup?'':'checked'} aria-label="Ekle"></td>
        <td style="min-width:300px"><input type="text" maxlength="200" value="${esc(r.name)}" style="width:100%" aria-label="Fırsat Adı">${dup?'<small>Zaten kayıtlı</small>':''}</td>
        <td translate="no">${esc([r.il||'?',r.ilce||'?'].join(' / '))}</td><td translate="no">${esc(r.unitNote)}</td></tr>`;}).join('')}
      </tbody></table></div>
      <p class="alert" id="siErr" role="alert" hidden></p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button type="button" id="siFixRef" style="margin-right:auto">Kayıtlıların Referansını Güncelle</button><button type="button" id="siCancel">Vazgeç</button><button type="button" class="primary" id="siSave">Fırsatları Ekle</button></div>`;
    d.showModal();
  }catch(e){await ask('İçe aktarılamadı: '+e.message,'Tamam');}
}
async function siSave(){
  const bad=t=>{const el=$('siErr');el.textContent=t;el.hidden=false;};
  const ref=siClean($('siRef').value),lead=$('siLead').value,c=ct.rows.find(x=>x.id===$('siContact').value);
  if(!ref||!lead||!c)return bad('Referans, İletişim Kişisi ve Sorumlu seçilmelidir.');
  const picked=[...$('siDlg').querySelectorAll('tr[data-si]')].filter(tr=>tr.querySelector('[type=checkbox]').checked);
  if(!picked.length)return bad('Eklenecek satır seçilmedi.');
  $('siSave').disabled=true;
  const base=Date.now();
  picked.forEach((tr,i)=>{
    const r=siRows[+tr.dataset.si],s=blankSite(siClean(tr.querySelector('[type=text]').value)||r.name);
    Object.assign(s,{city:r.il,district:r.ilce,contact:ctName(c),phone:c.phone||'',contactCompany:c.company||'',units:r.units,unitNote:r.unitNote,notes:r.notes,createdAt:new Date(base+i).toISOString()});
    s.survey={lead,partner:ref};
    migrateSite(s);db.sites.push(s);queue(s.id,'save');   // kayıt, tek tek eklenen fırsatla aynı yoldan gider (kod sunucudan gelir)
  });
  $('siDlg').close();
  db.sites.sort(byCreated);render();
  await flush();
  toast(pending.size?'Kayıt sürüyor; üstte "Sunucuda Kayıtlı" yazana kadar sayfayı kapatmayın.':`${picked.length} fırsat eklendi.`);
  render();
}
// Yanlış referansla eklenen kayıtlar için: yalnızca dosyadaki satırlarla adı ve ili eşleşen fırsatların Referans alanı değişir.
async function siFixRef(){
  const bad=t=>{const el=$('siErr');el.textContent=t;el.hidden=false;};
  const ref=siClean($('siRef').value);
  if(!ref)return bad('Referans seçilmelidir.');
  const want=new Set(siRows.map(r=>siKey(r.name,r.il))),hit=db.sites.filter(s=>want.has(siKey(s.name,s.city))),change=hit.filter(s=>(s.survey.partner||'')!==ref);
  if(!change.length)return bad(hit.length?'Eşleşen kayıtların referansı zaten bu.':'Dosyadaki adlarla eşleşen kayıt bulunamadı.');
  const old=[...new Set(change.map(s=>s.survey.partner||'—'))].join(', ');
  if(!await ask(`Dosyada ${siRows.length} satır var, ${hit.length} kayıt eşleşti. ${change.length} kaydın referansı değişecek: ${old} → ${ref}. Onaylıyor musunuz?`,'Güncelle'))return;
  change.forEach(s=>{s.survey.partner=ref;s.updatedAt=now();queue(s.id,'save');});
  $('siDlg').close();render();
  await flush();
  toast(pending.size?'Kayıt sürüyor; üstte "Sunucuda Kayıtlı" yazana kadar sayfayı kapatmayın.':`${change.length} kaydın referansı güncellendi.`);
  render();
}
document.addEventListener('click',e=>{
  if(e.target.closest('#siFixRef')){siFixRef();return;}
  if(e.target.closest('#locImport')){
    const f=document.createElement('input');f.type='file';f.accept='.xlsx';f.onchange=()=>{if(f.files[0])siOpen(f.files[0]);};f.click();return;}
  if(e.target.closest('#siCancel')){$('siDlg').close();return;}
  if(e.target.closest('#siNewContact')){openCtNew(c=>{const ref=$('siRef').value;$('siContact').innerHTML=siContactOptions(c.id);$('siRef').innerHTML=siRefOptions(ref);});return;}
  if(e.target.closest('#siSave'))siSave();
});
