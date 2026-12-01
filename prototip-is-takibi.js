// DENEME: "İş Takibi" ekranı. Sisteme bağlı DEĞİLDİR: sunucuya istek atmaz, veritabanına yazmaz, mevcut ekranların koduna dokunmaz.
// Yalnızca sahip hesapta menüde görünür. Yapılan değişiklikler yalnızca o tarayıcıda (localStorage) durur.
// KALDIRMAK İÇİN: bu dosyayı ve index.html'deki <script src="/prototip-is-takibi.js"> satırını silin.
// Depo herkese açık olduğu için buradaki örnek kartlarda gerçek firma ve kişi adı YOKTUR; gerçek kartlar tarayıcıya dosyadan yüklenir.
(() => {
  const KEY = 'ekonix-deneme-is-takibi';
  const STALE = 14;
  const COLS = [['yap', 'Yapılacak', 'var(--navy)'], ['bekle', 'Dönüş Bekleniyor', 'var(--stg-08)'], ['sonra', 'Daha Sonra', 'var(--s-aday)'], ['bitti', 'Tamamlandı', 'var(--s-onay)']];
  const TOPICS = ['İş Geliştirme', 'Hukuk ve Sözleşme', 'Finans', 'Operasyon ve Teknik', 'İdari'];

  const esc_ = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const today = () => iso(new Date());
  const ago = (n) => iso(new Date(Date.now() - n * 864e5));
  const days = (d) => (d ? Math.round((Date.parse(today()) - Date.parse(d)) / 864e5) : 0);
  const dmy = (d) => (d ? d.split('-').reverse().join('.') : '');
  const mine = () => (typeof me !== 'undefined' && me.name) || 'Ben';

  // [durum, başlık, konu, takip eden ('BEN' = giriş yapan), dönüş beklenen, tarih, kaç gündür, örnek gelişme]
  const SAMPLE = [
    ['yap', 'İdari', 'Yeni personel için giriş kaydı hazırlanacak', 'BEN'],
    ['yap', 'İş Geliştirme', 'Firma A ile toplantı yapılacak', 'BEN', '', '2026-12-03'],
    ['yap', 'İş Geliştirme', "Tüm CPO'lar ile toplantılar düzenlenmeye başlanacak", 'BEN'],
    ['yap', 'İdari', 'Ortak alanı kullanacak personellerin e-posta adresleri iletilecek', 'BEN'],
    ['yap', 'Operasyon ve Teknik', 'WhatsApp bot ile ilgili bir istek var', 'BEN'],
    ['yap', 'Hukuk ve Sözleşme', "Firma A'ya NDA iletilecek", 'BEN'],
    ['yap', 'İdari', 'Form yapısı düzenlenecek', 'Ekip Üyesi A'],
    ['yap', 'Finans', 'ROI hesaplama modeli üzerinde çalışılacak, sisteme dahil edilecek', 'Ekip Üyesi B'],
    ['yap', 'Finans', 'Finansman modelinin üzerinden geçilecek', 'Ekip Üyesi B'],
    ['yap', 'İş Geliştirme', 'Firma C görüşmesi', 'Ekip Üyesi B'],
    ['yap', 'İş Geliştirme', 'Proje N planı yapılacak', 'Ekip Üyesi B', '', '2026-12-04'],
    ['yap', 'Hukuk ve Sözleşme', 'Proje N bilgileri ve sözleşme hazırlanıp iletilecek, sonrasında toplantı', 'Ekip Üyesi B'],
    ['yap', 'İş Geliştirme', 'Review hazırlığı yapılacak', 'Ekip Üyesi B', '', '2026-12-02'],
    ['yap', 'Operasyon ve Teknik', 'İstasyonlarda kredi kartıyla ödeme görüşülecek', 'BEN'],
    ['bekle', 'Hukuk ve Sözleşme', 'Kiminle sözleşme imzalanmış, bilgi bekleniyor', 'BEN', 'Kişi D', '', 3],
    ['bekle', 'Operasyon ve Teknik', 'SMS konusu için e-posta iletildi', 'BEN', 'Kişi E', '', 2],
    ['bekle', 'Operasyon ve Teknik', 'Sim kart siparişi verilecek', 'BEN', 'Ekip Üyesi C', '', 5],
    ['bekle', 'Operasyon ve Teknik', 'Dijital kimlik için onay bekleniyor', 'BEN', 'Ekip Üyesi D', '', 4],
    ['bekle', 'İş Geliştirme', 'AVM A', 'BEN', 'Müşteri', '', 9],
    ['bekle', 'İş Geliştirme', 'AVM B', 'BEN', 'Müşteri', '', 16],
    ['bekle', 'Hukuk ve Sözleşme', 'Firma D NDA', 'BEN', 'Kişi D', '', 8],
    ['bekle', 'Hukuk ve Sözleşme', 'Firma E sözleşme süreci görüşülecek', 'BEN', 'Kişi D', '', 6, 'Örnek gelişme: arandı, cuma günü dönüş yapılacak.'],
    ['bekle', 'İş Geliştirme', 'Bina F için dönüş bekleniyor', 'BEN', 'Kişi G', '', 1],
    ['sonra', 'İş Geliştirme', "Firma H'den 12 Aralık sonrası toplantı istenecek", 'Ekip Üyesi E', '', '2026-12-14'],
    ['bitti', 'İdari', 'Teklif takibi için sistem düzenlenecek', 'BEN'],
  ];

  let S = null;
  const st = { tab: 'pano', who: 'mine', topic: '', later: false, edit: '' };
  const newId = () => 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const sampleCards = () => SAMPLE.map((r, i) => ({
    id: 's' + i, col: r[0], topic: r[1], title: r[2], owner: r[3], wait: r[4] || '', due: r[5] || '',
    since: ago(r[6] || 0), touched: ago(r[6] || 0), done: r[0] === 'bitti' ? today() : '',
    log: r[7] ? [{ d: ago(1), by: 'BEN', t: r[7] }] : [],
  }));
  function load() {
    try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && Array.isArray(v.cards)) return v; } catch (e) { /* örnek veriyle açılır */ }
    return { real: false, cards: sampleCards() };
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* tarayıcı izin vermezse yalnızca bu oturumda kalır */ } }
  const who = (v) => (v === 'BEN' ? mine() : v);
  const isMine = (c) => c.owner === 'BEN' || c.owner === mine();
  const late = (c) => c.due && c.due < today() && c.col !== 'bitti';
  const stale = (c) => c.col !== 'bitti' && c.col !== 'sonra' && days(c.touched) >= STALE;
  const visible = (c) => (st.who === 'all' || (st.who === 'mine' ? isMine(c) : who(c.owner) === st.who || c.wait === st.who)) && (!st.topic || c.topic === st.topic)
    && !(c.col === 'bitti' && c.done && days(c.done) > 7);
  const people = () => [...new Set(S.cards.flatMap((c) => [who(c.owner), c.wait]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));

  const CSS = `
#ptRoot{position:fixed;top:0;right:0;bottom:0;left:240px;z-index:25;overflow:auto;background:var(--bg,var(--soft));color:var(--ink);font-family:var(--font);padding:0 24px 32px}
#ptRoot[hidden]{display:none}
body.pt-on #dyBack{display:none!important}
body.pt-on aside .nav-item[data-nav].active,body.pt-on .brand-bell.active{background:transparent;border-color:transparent;box-shadow:none}
body.pt-on aside .nav-sub button.on{background:transparent;font-weight:500}
.pt-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 -24px 14px;padding:12px 24px;background:var(--card);border-bottom:1px solid var(--hair);position:sticky;top:0;z-index:2}
.pt-head h2{margin:0;font-size:19px;font-weight:800}
.pt-warn{margin:0 0 12px;padding:9px 12px;border:1px solid var(--hair-strong);border-radius:var(--radius);background:var(--risk-soft);color:var(--risk);font-size:12px;line-height:1.5}
.pt-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:12px}
#ptRoot button{min-height:34px;padding:0 12px;font-size:12px}
#ptRoot .pt-seg{display:inline-flex;gap:4px;margin-right:8px}
#ptRoot button.on{background:var(--navy);border-color:var(--navy);color:#fff}
#ptRoot select,#ptRoot input[type=text]{width:auto;min-height:34px;height:34px;font-size:12.5px}
#ptRoot .pt-quick{flex:1 1 280px;min-width:220px}
.pt-board{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) minmax(150px,.7fr);gap:12px;align-items:start}
.pt-board.later{grid-template-columns:repeat(4,minmax(0,1fr))}
.pt-col{background:var(--card);border:1px solid var(--hair);border-top:3px solid var(--c);border-radius:var(--radius);padding:10px;min-height:120px}
.pt-col.over{background:var(--navy-soft)}
.pt-col>h3{display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:13px;font-weight:700}.pt-col>h3 small{font-weight:600;color:var(--muted)}.pt-col>h3 button{margin-left:auto;min-height:0!important;padding:2px 8px!important;font-size:11px!important}
.pt-card{display:block;margin-bottom:7px;padding:9px 10px;background:var(--card);border:1px solid var(--hair-strong);border-radius:var(--radius);cursor:pointer;text-align:left}
.pt-card:hover{border-color:var(--navy)}.pt-card:focus-visible{outline:2px solid var(--teal);outline-offset:2px}
.pt-card b{display:block;font-size:12.5px;font-weight:600;line-height:1.4;overflow-wrap:anywhere}
.pt-meta{display:flex;flex-wrap:wrap;gap:3px 10px;margin-top:5px;font-size:11px;color:var(--muted)}.pt-meta .late{color:var(--no);font-weight:700}.pt-meta .warn{color:var(--risk);font-weight:700}
.pt-top{display:inline-block;margin-bottom:4px;font-size:10px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted)}
.pt-card.done b{text-decoration:line-through;color:var(--muted)}
.pt-empty{margin:0;padding:10px 0;text-align:center;font-size:11.5px;color:var(--muted)}
.pt-groups{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px;align-items:start}
.pt-day{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-items:start}
#ptDlg{width:min(640px,94vw)}#ptDlg .pt-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}#ptDlg .full{grid-column:1/-1}
.pt-log{list-style:none;margin:0 0 8px;padding:0;max-height:180px;overflow:auto}.pt-log li{padding:6px 0;border-bottom:1px solid var(--hair);font-size:12.5px;white-space:pre-wrap}.pt-log small{display:block;color:var(--muted);font-size:11px}
.pt-add{display:flex;gap:8px;margin-bottom:10px}#ptDlg .pt-add input{flex:1}
@media (max-width:1200px){.pt-board,.pt-board.later{grid-template-columns:repeat(2,minmax(0,1fr))}.pt-day{grid-template-columns:minmax(0,1fr)}}
@media (max-width:900px){#ptRoot{left:0!important;top:56px;padding:0 12px 24px}.pt-head{margin:0 -12px 12px;padding:10px 12px}.pt-board,.pt-board.later{grid-template-columns:minmax(0,1fr)}#ptDlg .pt-grid{grid-template-columns:minmax(0,1fr)}}`;

  function card(c, showCol) {
    const w = c.col === 'bekle' && c.wait ? `<span>Beklenen: <strong>${esc_(c.wait)}</strong></span><span class="${days(c.since) >= 7 ? 'warn' : ''}">${days(c.since) ? days(c.since) + ' gündür' : 'bugünden beri'}</span>` : '';
    return `<div class="pt-card${c.col === 'bitti' ? ' done' : ''}" draggable="true" tabindex="0" role="button" data-ptcard="${esc_(c.id)}"><span class="pt-top">${esc_(c.topic || 'Başlıksız')}</span><b>${esc_(c.title)}</b>
      <div class="pt-meta"><span>${esc_(who(c.owner) || 'Takip eden yok')}</span>${w}${c.due ? `<span class="${late(c) ? 'late' : ''}">${late(c) ? 'Gecikti: ' : ''}${dmy(c.due)}</span>` : ''}${stale(c) ? `<span class="warn">${days(c.touched)} gündür gelişme yok</span>` : ''}${showCol ? `<span>${esc_(COLS.find((x) => x[0] === c.col)[1])}</span>` : ''}${c.log.length ? `<span>${c.log.length} gelişme</span>` : ''}</div></div>`;
  }
  const column = (title, color, list, extra = '', attrs = '', showCol = false) => `<section class="pt-col" style="--c:${color}" ${attrs}><h3>${esc_(title)} <small>${list.length}</small>${extra}</h3>${list.map((c) => card(c, showCol)).join('') || '<p class="pt-empty">Kayıt yok.</p>'}</section>`;
  const byDate = (a, b) => (a.due || '9').localeCompare(b.due || '9') || days(b.since) - days(a.since);

  function body() {
    const list = S.cards.filter(visible);
    if (st.tab === 'bekle') {
      const waiting = list.filter((c) => c.col === 'bekle');
      const names = [...new Set(waiting.map((c) => c.wait || 'Kişi belirtilmemiş'))];
      const groups = names.map((n) => [n, waiting.filter((c) => (c.wait || 'Kişi belirtilmemiş') === n).sort((a, b) => days(b.since) - days(a.since))]).sort((a, b) => b[1].length - a[1].length);
      return groups.length ? `<div class="pt-groups">${groups.map(([n, l]) => column(n, 'var(--stg-08)', l)).join('')}</div>` : '<p class="pt-empty">Dönüş beklenen konu yok.</p>';
    }
    if (st.tab === 'daily') {
      const open = list.filter((c) => c.col !== 'bitti');
      const soon = iso(new Date(Date.now() + 2 * 864e5));
      const due = open.filter((c) => c.due && c.due <= soon).sort(byDate);
      const waits = open.filter((c) => !due.includes(c) && c.col === 'bekle' && days(c.since) >= 7).sort((a, b) => days(b.since) - days(a.since));
      const fresh = list.filter((c) => c.log.some((x) => days(x.d) <= 1));
      return `<div class="pt-day">${column('Tarihi Gelen ve Yaklaşan (2 Gün)', 'var(--no)', due, '', '', true)}${column('7+ Gündür Dönüş Beklenen', 'var(--stg-08)', waits)}${column('Dünden Beri Gelişme Girilen', 'var(--teal)', fresh, '', '', true)}</div>`;
    }
    return `<div class="pt-board${st.later ? ' later' : ''}">${COLS.map(([k, t, color]) => {
      const l = list.filter((c) => c.col === k).sort(byDate);
      if (k === 'sonra' && !st.later) return `<section class="pt-col" style="--c:${color}" data-ptcol="${k}"><h3>${t} <small>${l.length}</small><button type="button" data-ptlater>Göster</button></h3></section>`;
      return column(t, color, l, k === 'sonra' ? '<button type="button" data-ptlater>Gizle</button>' : '', `data-ptcol="${k}"`);
    }).join('')}</div>`;
  }
  function paint() {
    const root = document.getElementById('ptRoot');
    const focusQuick = document.activeElement && document.activeElement.id === 'ptQuick';
    const seg = (cur, items, attr) => `<span class="pt-seg">${items.map(([k, t]) => `<button type="button" class="${cur === k ? 'on' : ''}" ${attr}="${k}">${t}</button>`).join('')}</span>`;
    root.innerHTML = `<div class="pt-head"><h2>İş Takibi</h2><span class="badge mid">Deneme</span>${seg(st.tab, [['pano', 'Pano'], ['bekle', 'Kimden Ne Bekliyoruz'], ['daily', 'Daily Görünümü']], 'data-pttab')}</div>
      <p class="pt-warn">Bu ekran bir <b>denemedir</b>: sisteme kaydedilmez, ekip görmez, yaptıkların yalnızca bu tarayıcıda durur. ${S.real ? 'Şu an <b>kendi yüklediğin kartlar</b> gösteriliyor.' : 'Firma ve kişi adları <b>takma addır</b>; bekleme süreleri ve gelişme notu örnektir.'}
        <button type="button" data-ptfile>Gerçek Kartları Yükle</button> <button type="button" data-ptreset>Örneğe Dön</button><input type="file" id="ptFile" accept=".json,application/json" hidden></p>
      <div class="pt-bar">${seg(st.who === 'mine' || st.who === 'all' ? st.who : '', [['mine', 'Benim İşlerim'], ['all', 'Tümü']], 'data-ptwho')}
        <select id="ptPerson" aria-label="Kişi"><option value="">Kişi seç…</option>${people().map((p) => `<option ${st.who === p ? 'selected' : ''}>${esc_(p)}</option>`).join('')}</select>
        <select id="ptTopic" aria-label="Başlık"><option value="">Tüm başlıklar</option>${TOPICS.map((t) => `<option ${st.topic === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <input type="text" class="pt-quick" id="ptQuick" maxlength="200" autocomplete="off" placeholder="Yeni konu yaz ve Enter'a bas"></div>${body()}`;
    if (focusQuick) document.getElementById('ptQuick').focus();
  }

  function openDlg(id) {
    const c = S.cards.find((x) => x.id === id);
    if (!c) return;
    st.edit = id;
    const d = document.getElementById('ptDlg');
    d.innerHTML = `<h3 style="margin:0 0 10px">Konu</h3><div class="pt-grid">
      <label class="full">Konu<input id="ptfTitle" maxlength="200" value="${esc_(c.title)}"></label>
      <label>Başlık<select id="ptfTopic"><option value="">Başlıksız</option>${TOPICS.map((t) => `<option ${c.topic === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>Durum<select id="ptfCol">${COLS.map(([k, t]) => `<option value="${k}" ${c.col === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>Takip Eden<input id="ptfOwner" list="ptPeople" maxlength="80" value="${esc_(who(c.owner))}"></label>
      <label>Dönüş Beklenen<input id="ptfWait" list="ptPeople" maxlength="80" value="${esc_(c.wait)}" placeholder="Ekipten ya da dışarıdan biri"></label>
      <label>Tarih<input id="ptfDue" type="date" value="${esc_(c.due)}"></label></div><datalist id="ptPeople">${people().map((p) => `<option value="${esc_(p)}">`).join('')}</datalist>
      <p style="margin:4px 0;font-size:12px;font-weight:700">Son Gelişme</p><div class="pt-add"><input id="ptfLog" type="text" maxlength="500" autocomplete="off" placeholder="Örn. Arandı, cuma dönecek"><button type="button" data-ptlog>Ekle</button></div>
      <ul class="pt-log">${[...c.log].reverse().map((x) => `<li><small>${dmy(x.d)} · ${esc_(who(x.by))}</small>${esc_(x.t)}</li>`).join('') || '<li><small>Henüz gelişme girilmedi.</small></li>'}</ul>
      <div class="row"><button type="button" class="danger" data-ptdelete>Sil</button><button type="button" data-ptclose>Vazgeç</button><button type="button" class="primary" data-ptsave>Kaydet</button></div>`;
    if (!d.open) d.showModal();
  }
  const val = (id) => document.getElementById(id).value.trim();
  function move(c, col) {
    if (c.col === col) return;
    if (col === 'bekle') c.since = today();
    c.col = col; c.done = col === 'bitti' ? today() : ''; c.touched = today();
  }
  function readForm(c) {
    c.title = val('ptfTitle') || c.title; c.topic = val('ptfTopic');
    const owner = val('ptfOwner'); c.owner = owner === mine() ? 'BEN' : owner;
    c.wait = val('ptfWait'); c.due = val('ptfDue');
    move(c, val('ptfCol'));
  }
  function addLog(c) {
    const t = val('ptfLog');
    if (!t) return false;
    c.log.push({ d: today(), by: 'BEN', t }); c.touched = today();
    return true;
  }

  // Dosyadan gelen kartlar yalnızca bu tarayıcıda tutulur; alanlar tek tek temizlenir.
  function fromFile(data) {
    const s = (v, n) => String(v ?? '').slice(0, n);
    const list = (Array.isArray(data && data.cards) ? data.cards : []).slice(0, 500).filter((r) => Array.isArray(r) && r[2]);
    return list.map((r) => ({
      id: newId(), col: COLS.some((x) => x[0] === r[0]) ? r[0] : 'yap', topic: TOPICS.includes(r[1]) ? r[1] : '', title: s(r[2], 200),
      owner: s(r[3], 80), wait: s(r[4], 80), due: /^\d{4}-\d{2}-\d{2}$/.test(r[5]) ? r[5] : '', since: today(), touched: today(), done: r[0] === 'bitti' ? today() : '', log: [],
    }));
  }

  function start() {
    const home = document.querySelector('aside .nav-item[data-nav="ovw"]');
    if (!home) return;
    S = load();
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'nav-item'; btn.id = 'ptNav'; btn.setAttribute('translate', 'no'); btn.dataset.tip = 'İş Takibi (Deneme)'; btn.setAttribute('aria-label', 'İş Takibi (Deneme)');
    btn.innerHTML = '<svg class="ni" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 7v7"/><path d="M12 7v4"/><path d="M16 7v9"/></svg><span>İş Takibi <small style="font-size:10px;opacity:.7">Deneme</small></span>';
    home.after(btn);
    const root = document.createElement('div');
    root.id = 'ptRoot'; root.hidden = true; root.setAttribute('translate', 'no');
    const dlg = document.createElement('dialog');
    dlg.id = 'ptDlg'; dlg.setAttribute('translate', 'no');
    document.body.append(root, dlg);
    const aside = document.querySelector('aside');
    const place = () => { root.style.left = Math.max(0, Math.round(aside.getBoundingClientRect().right)) + 'px'; };
    new ResizeObserver(place).observe(aside);
    window.addEventListener('resize', place);
    const show = (on) => {
      root.hidden = !on; document.body.classList.toggle('pt-on', on); btn.classList.toggle('active', on);
      if (on) { place(); paint(); }
    };
    btn.addEventListener('click', () => show(true));
    // Menüde başka bir yere tıklanınca ya da adres değişince deneme kapanır, sistem olduğu gibi görünür.
    document.addEventListener('click', (e) => { if (!root.hidden && e.target.closest('aside .nav-item, aside [data-navsub], .brand-bell') && !e.target.closest('#ptNav')) show(false); }, true);
    window.addEventListener('hashchange', () => show(false));

    root.addEventListener('click', (e) => {
      const t = e.target;
      const tab = t.closest('[data-pttab]'); if (tab) { st.tab = tab.dataset.pttab; paint(); return; }
      const w = t.closest('[data-ptwho]'); if (w) { st.who = w.dataset.ptwho; paint(); return; }
      if (t.closest('[data-ptlater]')) { st.later = !st.later; paint(); return; }
      if (t.closest('[data-ptfile]')) { document.getElementById('ptFile').click(); return; }
      if (t.closest('[data-ptreset]')) {
        if (!confirm('Deneme ekranındaki değişiklikler silinip örnek kartlara dönülsün mü?')) return;
        try { localStorage.removeItem(KEY); } catch (x) { /* yok say */ }
        S = load(); st.who = 'mine'; st.topic = ''; paint(); return;
      }
      const c = t.closest('[data-ptcard]'); if (c) openDlg(c.dataset.ptcard);
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.id === 'ptQuick' && e.key === 'Enter') {
        const title = e.target.value.trim();
        if (!title) return;
        const owner = st.who === 'mine' || st.who === 'all' ? 'BEN' : st.who;
        S.cards.push({ id: newId(), col: 'yap', topic: st.topic, title, owner, wait: '', due: '', since: today(), touched: today(), done: '', log: [] });
        save(); e.target.value = ''; st.tab = 'pano'; paint(); document.getElementById('ptQuick').focus(); return;
      }
      if (e.target.dataset && e.target.dataset.ptcard) { e.preventDefault(); openDlg(e.target.dataset.ptcard); }
    });
    root.addEventListener('change', async (e) => {
      if (e.target.id === 'ptPerson') { st.who = e.target.value || 'all'; paint(); return; }
      if (e.target.id === 'ptTopic') { st.topic = e.target.value; paint(); return; }
      if (e.target.id !== 'ptFile' || !e.target.files[0]) return;
      try {
        const cards = fromFile(JSON.parse(await e.target.files[0].text()));
        if (!cards.length) throw new Error('boş');
        S = { real: true, cards }; save(); st.who = 'all'; st.topic = ''; paint();
      } catch (x) { alert('Dosya okunamadı. Deneme için hazırlanan kart dosyasını seçin.'); }
    });
    // Sürükle bırak: kartı başka sütuna taşır.
    let dragged = '';
    root.addEventListener('dragstart', (e) => { const c = e.target.closest('[data-ptcard]'); if (c) { dragged = c.dataset.ptcard; e.dataTransfer.setData('text/plain', dragged); } });
    root.addEventListener('dragover', (e) => { const col = e.target.closest('[data-ptcol]'); if (col && dragged) { e.preventDefault(); col.classList.add('over'); } });
    root.addEventListener('dragleave', (e) => { const col = e.target.closest('[data-ptcol]'); if (col && !col.contains(e.relatedTarget)) col.classList.remove('over'); });
    root.addEventListener('drop', (e) => {
      const col = e.target.closest('[data-ptcol]'), c = S.cards.find((x) => x.id === dragged);
      dragged = '';
      if (!col || !c) return;
      e.preventDefault(); move(c, col.dataset.ptcol); save(); paint();
    });
    root.addEventListener('dragend', () => { dragged = ''; });

    dlg.addEventListener('click', (e) => {
      const c = S.cards.find((x) => x.id === st.edit);
      if (e.target.closest('[data-ptclose]') || !c) { dlg.close(); return; }
      if (e.target.closest('[data-ptlog]')) { if (val('ptfLog')) { addLog(c); readForm(c); save(); paint(); openDlg(c.id); } return; }
      if (e.target.closest('[data-ptsave]')) { addLog(c); readForm(c); c.touched = c.touched || today(); save(); dlg.close(); paint(); return; }
      if (e.target.closest('[data-ptdelete]')) { if (confirm('Bu konu silinsin mi?')) { S.cards = S.cards.filter((x) => x.id !== c.id); save(); dlg.close(); paint(); } }
    });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'ptfLog') { e.preventDefault(); dlg.querySelector('[data-ptlog]').click(); } });
  }

  // Oturum bilgisi gelene kadar bekler; yalnızca sahip hesapta eklenir.
  let tries = 0;
  const timer = setInterval(() => {
    if (typeof me !== 'undefined' && me.owner) { clearInterval(timer); start(); } else if (++tries > 120) clearInterval(timer);
  }, 500);
})();
