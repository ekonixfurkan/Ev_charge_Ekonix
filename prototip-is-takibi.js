// DENEME: "İş Takibi" ekranı. Sisteme bağlı DEĞİLDİR: veritabanına yazmaz, mevcut ekranların koduna dokunmaz.
// "Genel Konular" yalnızca bu tarayıcıda (localStorage) durur. "Proje Görevleri" gerçek görev listesini okur ve "Yeni Görev" ile ona görev EKLER (/api/tasks).
// Yalnızca sahip hesapta menüde görünür.
// KALDIRMAK İÇİN: bu dosyayı ve index.html'deki <script src="/prototip-is-takibi.js"> satırını silin.
// Depo herkese açık: bu dosyaya gerçek firma ya da kişi adı yazılmaz.
(() => {
  const KEY = 'ekonix-deneme-is-takibi-2';
  const OLD_KEY = 'ekonix-deneme-is-takibi';
  const STALE = 14;
  // [anahtar, ad, renk jetonu]
  const COLS = [['yap', 'Yapılacak', 'var(--navy)'], ['bekle', 'Dönüş Bekleniyor', 'var(--stg-08)'], ['sonra', 'Daha Sonra', 'var(--s-aday)'], ['bitti', 'Tamamlandı', 'var(--s-onay)']];
  const svg = (p, n = 22) => `<svg viewBox="0 0 24 24" width="${n}" height="${n}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const I = {
    all: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    biz: '<path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M2 13h20"/>',
    law: '<path d="M12 3v18"/><path d="M7 21h10"/><path d="M5 7h14"/><path d="m5 7-3 7a3 3 0 0 0 6 0Z"/><path d="m19 7-3 7a3 3 0 0 0 6 0Z"/>',
    fin: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
    ops: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-3-3Z"/>',
    adm: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
    site: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
    back: '<path d="m15 18-6-6 6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12 5 5L20 7"/>',
  };
  const TOPICS = [['İş Geliştirme', 'biz'], ['Hukuk ve Sözleşme', 'law'], ['Finans', 'fin'], ['Operasyon ve Teknik', 'ops'], ['İdari', 'adm']];

  const $$ = (id) => document.getElementById(id);
  const e_ = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const today = () => iso(new Date());
  const shift = (n) => iso(new Date(Date.now() + n * 864e5));
  const days = (d) => (d ? Math.round((Date.parse(today()) - Date.parse(d)) / 864e5) : 0);
  const dmy = (d) => (d ? d.split('-').reverse().join('.') : '');
  const mon = (d) => new Date(d + 'T12:00:00').toLocaleDateString('tr-TR', { month: 'short' }).replace('.', '');
  const mine = () => (typeof me !== 'undefined' && me.name) || 'Ben';
  const who = (v) => (v === 'BEN' ? mine() : v);
  const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toLocaleUpperCase('tr');
  const avatar = (n) => `<i class="pt-av${n ? '' : ' no'}" title="${e_(n || 'Atanmamış')}">${n ? e_(initials(n)) : '?'}</i>`;

  const BASE_TOPICS = TOPICS.map(([n, i]) => [n, i]);
  const topicDefs = () => (S && Array.isArray(S.topics) ? S.topics : BASE_TOPICS);
  let S = null, T = null; // S: genel konular, T: proje görevleri (salt okunur)
  const st = { hub: 'konu', topic: '', person: '', q: '', show: 'open', open: '', side: 'mine', quick: '' };
  const newId = () => 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY) || 'null');
      // Eski denemenin hazır örnek konuları (s0, s1…) silinir; kullanıcının eklediği konular kalır.
      if (v && Array.isArray(v.cards)) return { cards: v.cards.filter((c) => !/^s\d+$/.test(c.id)), topics: v.topics };
    } catch (x) { /* boş açılır */ }
    return { cards: [] };
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (x) { /* yalnızca bu oturumda kalır */ } };

  async function loadTasks() {
    try {
      const r = await fetch('/api/tasks', { credentials: 'same-origin' });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      T = { me: d.me, list: d.tasks || [] };
    } catch (x) { T = { me: '', list: [], err: true }; }
    if (!$$('ptRoot').hidden) paint();
  }
  const siteOf = (id) => (typeof db !== 'undefined' && db.sites.find((x) => x.id === id)) || null;

  // İki kaynağı tek biçime çevirir: sağ panel ve özet kutuları bunun üzerinden hesaplanır.
  const topicItems = () => S.cards.filter((c) => c.col !== 'bitti').map((c) => ({ kind: 'konu', id: c.id, title: c.title, src: c.topic || 'Başlıksız', due: c.due, who: who(c.owner), mine: c.owner === 'BEN' || c.owner === mine(), col: c.col, idle: days(c.touched) }));
  const taskItems = () => ((T && T.list) || []).filter((t) => !t.done && siteOf(t.siteId)).map((t) => ({ kind: 'gorev', id: t.id, title: t.title || 'Başlıksız Görev', src: siteOf(t.siteId).name, due: t.due, who: t.assigneeName || t.assignee, mine: Boolean(T.me) && t.assignee === T.me }));
  const kTaskItems = () => S.cards.filter((c) => c.col !== 'bitti').flatMap((c) => (c.tasks || []).filter((k) => !k.done).map((k) => ({ kind: 'konu', id: c.id, title: k.t, src: c.title, due: k.due, who: who(k.who), mine: k.who === 'BEN' || k.who === mine() })));
  const isLate = (x) => x.due && x.due < today();
  const isWeek = (x) => x.due && x.due >= today() && x.due <= shift(7);

  const rel = (due) => {
    if (!due) return '';
    const n = -days(due);
    return n < 0 ? `${-n} Gün Gecikti` : n === 0 ? 'Bugün' : n === 1 ? 'Yarın' : `${n} Gün Kaldı`;
  };
  const tone = (due) => (!due ? 'none' : due < today() ? 'late' : due <= shift(2) ? 'soon' : 'ok');
  const dateTile = (due) => `<span class="pt-date ${tone(due)}">${due ? `<b>${due.slice(8)}</b><small>${e_(mon(due))}</small>` : '<b>–</b><small>Tarih</small>'}</span>`;
  const colBadge = (col) => { const c = COLS.find((x) => x[0] === col) || COLS[0]; return `<span class="badge" style="--c:${c[2]}">${c[1]}</span>`; };

  const CSS = `
#ptRoot{position:fixed;top:0;right:0;bottom:0;left:240px;z-index:25;overflow:auto;background:var(--paper);color:var(--ink);font-family:var(--font)}
#ptRoot[hidden]{display:none}
body.pt-on{overflow:hidden}
body.pt-on #dyBack{display:none!important}
@media (max-width:900px){body.pt-on .locbar{display:none!important}}
body.pt-on aside .nav-item[data-nav].active,body.pt-on .brand-bell.active{background:transparent;border-color:transparent;box-shadow:none}
body.pt-on aside .nav-sub button.on{background:transparent;font-weight:500}
.pt-head{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:12px 24px;background:var(--card);border-bottom:1px solid var(--hair);position:sticky;top:0;z-index:3}
.pt-head h2{margin:0;font-size:19px;font-weight:700}
.pt-head .pt-sp{margin-left:auto;display:flex;flex-wrap:wrap;gap:8px}
#ptRoot button{font-family:var(--font)}
#ptRoot .pt-sm{min-height:34px;padding:0 12px;font-size:12px;display:inline-flex;align-items:center;gap:6px}
.pt-page{max-width:var(--wrap);margin:0 auto;padding:16px 24px 40px;display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:16px;align-items:start}
.pt-main{min-width:0}
.pt-hubs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:14px}
#ptRoot .pt-hub{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:12px 16px;min-height:0;height:auto}
#ptRoot .pt-hub .ct-ic{width:38px;height:38px}
#ptRoot .pt-hub .ct-tx{flex:1 1 130px}#ptRoot .pt-hub .ct-tx b{font-size:15px}
.pt-chips{display:flex;flex-wrap:wrap;gap:6px}
.pt-big{display:flex;align-items:baseline;gap:5px;min-width:62px;justify-content:flex-end;font-size:24px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;color:var(--navy)}
.pt-big small{font-size:10.5px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--muted)}
.pt-topics{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:14px}
#ptRoot .pt-topic{flex-direction:row;align-items:center;gap:10px;min-height:0;height:auto;padding:9px 12px}
#ptRoot .pt-topic .ct-tx{text-align:right;justify-items:end}
#ptRoot .pt-topic .ct-ic{width:34px;height:34px}
#ptRoot .pt-topic .ct-tx b{font-size:12.5px;line-height:1.3}
.pt-late{color:var(--no);font-weight:700}
.pt-panel{padding:0!important;margin:0!important}
.pt-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--hair)}
#ptRoot .pt-tools input,#ptRoot .pt-tools select{width:auto;height:34px;min-height:34px;font-size:12.5px}
#ptRoot .pt-tools input[type=search]{flex:1 1 180px}
.pt-tabs{display:flex;gap:4px;margin-right:6px}
#ptRoot .pt-tabs button{border:0;border-bottom:2px solid transparent;border-radius:0;background:transparent;min-height:34px;padding:0 10px;font-size:12.5px;color:var(--muted);font-weight:600}
#ptRoot .pt-tabs button.on{border-bottom-color:var(--navy);color:var(--navy)}
.pt-tbl{width:100%;border-collapse:collapse;table-layout:fixed}
.pt-tbl th{padding:9px 14px;text-align:left;font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);white-space:nowrap;border-bottom:1px solid var(--hair-strong)}
.pt-tbl td{padding:11px 14px;text-align:left;border-bottom:1px solid var(--hair);font-size:12.5px;vertical-align:middle;overflow-wrap:anywhere}
.pt-tbl tbody tr{cursor:pointer}.pt-tbl tbody tr:hover{background:var(--navy-soft)}
.pt-tbl tr:focus-visible{outline:2px solid var(--teal);outline-offset:-2px}
.pt-tbl td b{display:block;font-size:13px;font-weight:600;line-height:1.4}
.pt-tbl td small{display:block;margin-top:2px;font-size:11px;color:var(--muted)}
.pt-who{display:flex;align-items:center;gap:8px;min-width:0}
.pt-av{flex:none;display:inline-grid;place-items:center;width:28px;height:28px;border-radius:50%;background:var(--navy-soft);color:var(--navy);font:700 10.5px var(--font);font-style:normal}
.pt-av.no{background:var(--hair);color:var(--muted)}
.pt-date{flex:none;display:inline-grid;place-items:center;align-content:center;width:42px;height:42px;border:1.5px solid var(--c);border-radius:var(--radius);color:var(--c);line-height:1.1;text-align:center}
.pt-date b{display:inline!important;font-size:15px!important;font-weight:700}.pt-date small{display:block;margin:0!important;color:inherit!important;font-size:9.5px!important;font-weight:700;text-transform:uppercase}
.pt-date.late{--c:var(--no)}.pt-date.soon{--c:var(--risk)}.pt-date.ok{--c:var(--navy)}.pt-date.none{--c:var(--muted)}
.pt-due{display:flex;align-items:center;gap:10px}
.pt-empty{margin:0;padding:26px 14px;text-align:center;font-size:12px;color:var(--muted)}

.pt-sites{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:12px;align-items:start}
.pt-sites .box{margin:0;padding:0}
.pt-sitehead{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--hair)}
.pt-sitehead div{flex:1;min-width:0}.pt-sitehead b{display:block;font-size:13.5px}.pt-sitehead small{font-size:11px;color:var(--muted)}
.pt-prog{display:block;width:90px;height:6px;border-radius:999px;background:var(--hair);overflow:hidden}.pt-prog i{display:block;height:100%;background:var(--s-onay)}
.pt-task{display:flex;align-items:center;gap:10px;padding:9px 14px;border-bottom:1px solid var(--hair);font-size:12.5px}
.pt-task:last-child{border-bottom:0}
.pt-task span.t{flex:1;min-width:0;overflow-wrap:anywhere}
.pt-task .r{font-size:11px;color:var(--muted);white-space:nowrap}
.pt-page>.pt-side{position:sticky;top:72px;max-height:calc(100vh - 96px);display:flex;flex-direction:column;padding:0!important;margin:0!important}
.pt-me{display:flex;align-items:center;gap:10px;padding:14px 16px 10px}
.pt-me .pt-av{width:38px;height:38px;font-size:13px;background:var(--navy);color:#fff}
.pt-me b{display:block;font-size:14px}.pt-me small{font-size:11.5px;color:var(--muted)}
.pt-stats{display:grid;grid-template-columns:repeat(3,1fr);margin:0 16px 8px;border:1px solid var(--hair);border-radius:var(--radius)}
.pt-stats div{padding:8px 6px;text-align:center;border-right:1px solid var(--hair)}.pt-stats div:last-child{border-right:0}
.pt-stats b{display:block;font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--c)}.pt-stats small{font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.pt-side .pt-tabs{margin:0;padding:0 16px;border-bottom:1px solid var(--hair)}
.pt-scroll{overflow:auto;padding:4px 0 10px}
.pt-group{margin:10px 16px 4px;font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
#ptRoot .pt-item{display:flex;align-items:center;gap:12px;width:100%;height:auto;min-height:0;padding:8px 16px;border:0;border-radius:0;background:transparent;text-align:left;font-weight:400;color:var(--ink)}
#ptRoot .pt-item:hover{background:var(--navy-soft)}
.pt-item .x{flex:1;min-width:0}.pt-item .x b{display:block;font-size:12.5px;font-weight:600;line-height:1.35}
.pt-item .x small{display:flex;align-items:center;gap:5px;margin-top:3px;font-size:11px;color:var(--muted)}
.pt-feed{display:flex;gap:10px}.pt-feed p{margin:2px 0 0;font-size:12px;line-height:1.45;color:var(--ink2)}
.pt-detail{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:14px;align-items:start}
.pt-detail .box{margin:0}
#ptRoot input.pt-title{width:100%;height:auto;margin:0 0 12px;padding:6px 10px;font-size:20px;font-weight:700;background:transparent;border:1px dashed var(--hair-strong)}#ptRoot input.pt-title:focus{background:var(--card);border:1px solid var(--navy)}
.pt-steps{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:14px}
#ptRoot .pt-step{display:flex;align-items:center;justify-content:center;gap:8px;min-height:40px;font-size:12px;font-weight:600;border-bottom:3px solid var(--hair-strong)}
#ptRoot .pt-step.on{border-color:var(--c);background:var(--navy-soft);color:var(--navy)}
.pt-line{list-style:none;margin:0;padding:0}
.pt-line li{position:relative;display:flex;gap:12px;padding:0 0 16px}
.pt-line li::before{content:"";position:absolute;left:13px;top:30px;bottom:2px;width:2px;background:var(--hair)}
.pt-line li:last-child::before{display:none}
.pt-line p{margin:3px 0 0;font-size:13px;line-height:1.5;white-space:pre-wrap}.pt-line small{font-size:11px;color:var(--muted)}
.pt-add{display:flex;gap:8px;margin-bottom:16px}#ptRoot .pt-add input{flex:1;height:38px}
.pt-facts label{display:block;margin-bottom:10px}
#ptRoot .pt-facts input,#ptRoot .pt-facts select{width:100%}
.pt-link{display:block;margin-top:6px}
#ptDlg{width:min(620px,94vw)}#ptDlg textarea{width:100%;resize:vertical;font-family:var(--font)}.pt-trow{display:flex;gap:8px;margin-bottom:8px}#ptDlg .pt-trow input{flex:1}#ptDlg .pt-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}#ptDlg .full{grid-column:1/-1}
@media (max-width:1500px){.pt-detail{grid-template-columns:minmax(0,1fr)}}
@media (max-width:1700px){.pt-page{grid-template-columns:minmax(0,1fr) 300px}.pt-tbl col:nth-child(1){width:38%!important}.pt-tbl col:nth-child(2){width:23%!important}.pt-tbl col:nth-child(3){width:18%!important}.pt-tbl col:nth-child(4){width:21%!important}.pt-tbl col:nth-child(5),.pt-tbl th:nth-child(5),.pt-tbl td:nth-child(5){display:none}}
@media (max-width:1250px){.pt-page{grid-template-columns:minmax(0,1fr)}.pt-page>.pt-side{position:static;max-height:none}}
@media (max-width:900px){.pt-page{padding:12px 12px 32px}.pt-head{padding:10px 12px;position:static}.pt-hubs{grid-template-columns:minmax(0,1fr)}.pt-topics{grid-template-columns:repeat(2,minmax(0,1fr))}.pt-sites,.pt-steps{grid-template-columns:repeat(1,minmax(0,1fr))}
.pt-tbl thead{display:none}.pt-tbl,.pt-tbl tbody,.pt-tbl tr,.pt-tbl td{display:block;width:100%}.pt-tbl tr{border-bottom:1px solid var(--hair-strong);padding:6px 0}.pt-tbl td{border:0;padding:4px 14px}#ptDlg .pt-grid{grid-template-columns:minmax(0,1fr)}}`;

  const tile = (cls, on, attr, icon, title, sub, n) => `<button type="button" class="comp-tile ${cls}${on ? ' on' : ''}" ${attr}><span class="ct-ic">${svg(I[icon], cls === 'pt-topic' ? 17 : 24)}${n ? `<i class="ct-n">${n}</i>` : ''}</span><span class="ct-tx"><b>${e_(title)}</b><small>${sub}</small></span></button>`;
  function hubCard(key, icon, title, items) {
    const late = items.filter(isLate).length, week = items.filter(isWeek).length, rest = items.length - late - week;
    const parts = [[late, 'var(--no)', 'Gecikmiş'], [week, 'var(--risk)', 'Bu Hafta'], [rest, 'var(--navy)', 'Diğer']];
    return `<button type="button" class="comp-tile pt-hub${st.hub === key ? ' on' : ''}" data-pthub="${key}" aria-pressed="${st.hub === key}">
      <span class="ct-ic">${svg(I[icon], 20)}</span><span class="ct-tx"><b>${title}</b></span>
      <span class="pt-chips">${parts.map(([n, c, label]) => `<span class="badge" style="--c:${n ? c : 'var(--muted)'}">${n} ${label}</span>`).join('')}</span>
      <span class="pt-big">${items.length}<small>Açık</small></span></button>`;
  }

  function topicList() {
    const open = S.cards.filter((c) => c.col !== 'bitti');
    const inTopic = (c) => !st.topic || c.topic === st.topic;
    const topics = [['', 'Tüm Konular', 'all'], ...topicDefs().map(([t, i]) => [t, t, i])];
    const tiles = topics.map(([k, t, icon]) => {
      const l = open.filter((c) => !k || c.topic === k), late = l.filter(isLate).length;
      return tile('pt-topic', st.topic === k, `data-pttopic="${e_(k)}"`, icon, t, `${l.length} Açık${late ? ` · <span class="pt-late">${late} Gecikmiş</span>` : ''}`, 0);
    }).join('');
    const people = [...new Set(S.cards.map((c) => who(c.owner)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
    const q = st.q.toLocaleLowerCase('tr');
    const list = S.cards.filter((c) => inTopic(c) && (st.show === 'done' ? c.col === 'bitti' : st.show === 'wait' ? c.col === 'bekle' : c.col !== 'bitti')
      && (!st.person || who(c.owner) === st.person) && (!q || `${c.title} ${c.wait} ${who(c.owner)}`.toLocaleLowerCase('tr').includes(q)))
      .sort((a, b) => (a.col === 'sonra') - (b.col === 'sonra') || (a.due || '9999').localeCompare(b.due || '9999') || days(b.touched) - days(a.touched));
    const rows = list.map((c) => {
      const last = c.log[c.log.length - 1], idle = days(c.touched);
      return `<tr tabindex="0" data-ptopen="${e_(c.id)}"><td><b>${e_(c.title)}</b><small>${e_(c.topic || 'Başlıksız')}${(c.tasks || []).some((k) => !k.done) ? ` · ${c.tasks.filter((k) => !k.done).length} Açık Görev` : ''}${last ? ' · ' + e_(last.t.slice(0, 70)) : ''}</small></td>
        <td>${colBadge(c.col)}${c.col === 'bekle' && c.wait ? `<small>Beklenen: ${e_(c.wait)}</small>` : ''}</td>
        <td><span class="pt-who">${avatar(who(c.owner))}<span>${e_(who(c.owner) || 'Atanmamış')}</span></span></td>
        <td><span class="pt-due">${dateTile(c.due)}<span class="${isLate(c) && c.col !== 'bitti' ? 'pt-late' : ''}">${c.col === 'bitti' ? 'Tamam' : rel(c.due) || 'Tarihsiz'}</span></span></td>
        <td>${idle === 0 ? 'Bugün' : idle === 1 ? 'Dün' : idle + ' Gün Önce'}<small class="${idle >= STALE && c.col !== 'bitti' ? 'pt-late' : ''}">${idle >= STALE && c.col !== 'bitti' ? 'Uzun Süredir Hareketsiz' : c.log.length + ' Gelişme'}</small></td></tr>`;
    }).join('');
    return `<div class="pt-topics">${tiles}</div>
      <section class="box pt-panel"><div class="pt-tools"><span class="pt-tabs">${[['open', 'Açık'], ['wait', 'Dönüş Beklenen'], ['done', 'Tamamlanan']].map(([k, t]) => `<button type="button" class="${st.show === k ? 'on' : ''}" data-ptshow="${k}">${t}</button>`).join('')}</span>
        <input type="search" id="ptQ" value="${e_(st.q)}" placeholder="Konu ya da kişi ara…" autocomplete="off" aria-label="Ara">
        <select id="ptPerson" aria-label="Kişi"><option value="">Herkes</option>${people.map((p) => `<option ${st.person === p ? 'selected' : ''}>${e_(p)}</option>`).join('')}</select><button type="button" class="primary pt-sm" data-ptnewk>${svg(I.plus, 15)} Yeni Görev</button></div>
        ${rows ? `<table class="pt-tbl"><colgroup><col style="width:36%"><col style="width:18%"><col style="width:17%"><col style="width:16%"><col style="width:13%"></colgroup><thead><tr><th>Konu</th><th>Durum</th><th>Takip Eden</th><th>Son Tarih</th><th>Son Hareket</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="pt-empty">Bu görünümde konu yok.</p>'}
        </section>`;
  }

  function detail(c) {
    const people = [...new Set(S.cards.flatMap((x) => [who(x.owner), x.wait]).filter(Boolean))];
    return `<button type="button" class="ghost pt-sm" data-ptback style="margin-bottom:10px">${svg(I.back, 15)} Konulara Dön</button>
      <input class="pt-title" data-ptf="title" maxlength="200" value="${e_(c.title)}" aria-label="Konu adı" title="Adı değiştirmek için tıklayın">
      <div class="pt-steps">${COLS.map(([k, t, color]) => `<button type="button" class="pt-step${c.col === k ? ' on' : ''}" style="--c:${color}" data-ptcol="${k}">${c.col === k ? svg(I.check, 15) : ''}${t}</button>`).join('')}</div>
      <div class="pt-detail"><div><section class="box" style="margin-bottom:14px"><h3>Görevler<small>${(c.tasks || []).filter((k) => !k.done).length} Açık</small></h3><button type="button" class="primary pt-sm" data-ptnewk style="margin-bottom:8px">${svg(I.plus, 15)} Yeni Görev</button>
        ${(c.tasks || []).map((k) => `<div class="pt-task"><input type="checkbox" data-ptkdone="${e_(k.id)}" ${k.done ? 'checked' : ''} aria-label="Tamamlandı">${dateTile(k.due)}<span class="t"${k.done ? ' style="text-decoration:line-through;color:var(--muted)"' : ''}>${e_(k.t)}<br><span class="r ${!k.done && isLate(k) ? 'pt-late' : ''}">${k.done ? 'Tamamlandı' : rel(k.due) || 'Tarihsiz'}</span></span>${avatar(who(k.who))}<button type="button" class="ghost pt-sm" data-ptkdel="${e_(k.id)}">Sil</button></div>`).join('') || '<p class="pt-empty">Bu konuda görev yok. Yeni Görev ile ekleyin.</p>'}</section>
      <section class="box"><h3>Gelişmeler<small>${c.log.length} Kayıt</small></h3>
        <div class="pt-add"><input type="text" id="ptLog" maxlength="500" autocomplete="off" placeholder="Ne oldu? Örn. Arandı, cuma dönecek"><button type="button" class="primary pt-sm" data-ptlog>Ekle</button></div>
        <ul class="pt-line">${[...c.log].reverse().map((x) => `<li>${avatar(who(x.by))}<div><small>${e_(who(x.by))} · ${dmy(x.d)}</small><p>${e_(x.t)}</p></div></li>`).join('') || '<li><small>Henüz gelişme girilmedi.</small></li>'}</ul></section></div>
      <section class="box pt-facts"><h3>Bilgiler<small>${rel(c.due)}</small></h3>
        <label>Başlık<select data-ptf="topic"><option value="">Başlıksız</option>${topicDefs().map(([t]) => `<option ${c.topic === t ? 'selected' : ''}>${e_(t)}</option>`).join('')}</select></label>
        <label>Takip Eden<input data-ptf="owner" list="ptPeople" maxlength="80" value="${e_(who(c.owner))}"></label>
        <label>Dönüş Beklenen<input data-ptf="wait" list="ptPeople" maxlength="80" value="${e_(c.wait)}" placeholder="Ekipten ya da dışarıdan"></label>
        <label>Son Tarih<input type="date" data-ptf="due" value="${e_(c.due)}"></label>
        <datalist id="ptPeople">${people.map((p) => `<option value="${e_(p)}">`).join('')}</datalist>
        <p class="note">Belge ekleme, sisteme bağlanınca gelecek.</p>
        <button type="button" class="danger pt-sm" data-ptdelete>Konuyu Sil</button></section></div>`;
  }

  function projectTasks() {
    if (!T) return '<section class="box"><p class="pt-empty">Görevler yükleniyor…</p></section>';
    if (T.err) return '<section class="box"><p class="pt-empty">Proje görevleri okunamadı. Sayfayı yenileyip tekrar deneyin.</p></section>';
    const bySite = new Map();
    T.list.forEach((t) => { const s = siteOf(t.siteId); if (s) { if (!bySite.has(s.id)) bySite.set(s.id, { s, l: [] }); bySite.get(s.id).l.push(t); } });
    const groups = [...bySite.values()].filter((g) => g.l.some((t) => !t.done))
      .map((g) => ({ ...g, open: g.l.filter((t) => !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')) }))
      .sort((a, b) => (a.open[0].due || '9999').localeCompare(b.open[0].due || '9999'));
    const stage = (k) => (typeof STAGES !== 'undefined' && (STAGES.find((x) => x[0] === k) || [])[1]) || '';
    const cards = groups.map(({ s, l, open }) => {
      const done = l.length - open.length;
      return `<section class="box"><div class="pt-sitehead"><div><b>${e_(s.name)}</b><small>${e_([s.stage, stage(s.stage)].filter(Boolean).join(' · '))}</small></div><span class="pt-prog" title="${done} / ${l.length} Tamamlandı"><i style="width:${Math.round(done / l.length * 100)}%"></i></span><small>${done}/${l.length}</small></div>
        ${open.map((t) => `<div class="pt-task">${dateTile(t.due)}<span class="t">${e_(t.title || 'Başlıksız Görev')}<br><span class="r ${isLate(t) ? 'pt-late' : ''}">${rel(t.due) || 'Tarihsiz'}</span></span>${avatar(t.assigneeName || t.assignee)}</div>`).join('')}</section>`;
    }).join('');
    return `<section class="box pt-panel" style="margin-bottom:12px!important"><div class="pt-tools"><span class="note">Gerçek görevler. Düzenleme ve tamamlama şimdilik Proje Görev Listesi'nde yapılır.</span></div></section>
      ${cards ? `<div class="pt-sites">${cards}</div>` : '<section class="box"><p class="pt-empty">Açık proje görevi yok.</p></section>'}`;
  }

  function side(items) {
    const m = items.filter((x) => x.mine);
    const late = m.filter(isLate), now = m.filter((x) => x.due === today()), week = m.filter((x) => x.due > today() && x.due <= shift(7));
    const later = m.filter((x) => !x.due || x.due > shift(7));
    const row = (x) => `<button type="button" class="pt-item" data-ptgo="${x.kind}:${e_(x.id)}">${dateTile(x.due)}<span class="x"><b>${e_(x.title)}</b><small>${svg(I[x.kind === 'gorev' ? 'site' : 'chat'], 12)}${e_(x.src)}${isLate(x) ? ` · <span class="pt-late">${rel(x.due)}</span>` : ''}</small></span></button>`;
    const group = (t, l) => (l.length ? `<p class="pt-group">${t} · ${l.length}</p>${l.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')).map(row).join('')}` : '');
    const feed = S.cards.flatMap((c) => c.log.map((x) => ({ ...x, c }))).sort((a, b) => b.d.localeCompare(a.d)).slice(0, 15);
    const body = st.side === 'mine'
      ? group('Gecikenler', late) + group('Bugün', now) + group('Bu Hafta', week) + group('Sonrası ve Tarihsiz', later) || '<p class="pt-empty">Sana atanmış açık iş yok.</p>'
      : feed.map((x) => `<button type="button" class="pt-item" data-ptgo="konu:${e_(x.c.id)}"><span class="pt-feed">${avatar(who(x.by))}<span><span class="x"><b>${e_(x.c.title)}</b><small>${e_(who(x.by))} · ${dmy(x.d)}</small></span><p>${e_(x.t)}</p></span></span></button>`).join('') || '<p class="pt-empty">Henüz gelişme yok.</p>';
    return `<div class="box pt-side" role="complementary" aria-label="Şirket içi bilgilendirme"><div class="pt-me">${avatar(mine())}<div><b>${e_(mine())}</b><small>${new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}</small></div></div>
      <div class="pt-stats"><div style="--c:var(--no)"><b>${late.length}</b><small>Geciken</small></div><div style="--c:var(--risk)"><b>${now.length + week.length}</b><small>Bu Hafta</small></div><div style="--c:var(--navy)"><b>${m.length}</b><small>Toplam</small></div></div>
      <div class="pt-tabs">${[['mine', 'Bana Atananlar'], ['feed', 'Son Gelişmeler']].map(([k, t]) => `<button type="button" class="${st.side === k ? 'on' : ''}" data-ptside="${k}">${t}</button>`).join('')}</div>
      <div class="pt-scroll">${body}</div></div>`;
  }

  // Sayfa yenilenince aynı yerde açılsın: ekran açıkken konumu bu sekmede tutulur.
  const OPEN_KEY = 'ekonix-deneme-acik';
  const remember = () => { try { sessionStorage.setItem(OPEN_KEY, JSON.stringify({ hub: st.hub, topic: st.topic, show: st.show, open: st.open, side: st.side })); } catch (x) { /* yok say */ } };
  const forget = () => { try { sessionStorage.removeItem(OPEN_KEY); } catch (x) { /* yok say */ } };

  function paint() {
    const root = $$('ptRoot');
    remember();
    const a = document.activeElement, keep = a && root.contains(a) && (a.id === 'ptQ' || a.id === 'ptLog') ? [a.id, a.selectionStart] : null;
    const scroll = root.scrollTop;
    const topics = topicItems(), tasks = taskItems();
    const cur = st.open && S.cards.find((c) => c.id === st.open);
    root.innerHTML = `<div class="pt-head"><h2>İş Takibi</h2><span class="badge mid">Deneme</span>
        <span class="pt-sp"><button type="button" class="ghost pt-sm" data-pttopics>Başlıkları Düzenle</button><button type="button" class="ghost pt-sm" data-ptreset>Tümünü Temizle</button><button type="button" class="primary pt-sm" ${st.hub === 'proje' ? 'data-ptnewtask' : 'data-ptnew'}>${svg(I.plus, 15)} ${st.hub === 'proje' ? 'Yeni Görev' : 'Yeni Konu'}</button></span></div>
      <div class="pt-page"><div class="pt-main">
        <div class="pt-hubs">${hubCard('proje', 'site', 'Proje Görevleri', tasks)}${hubCard('konu', 'chat', 'Genel Konular', topics)}</div>
        ${st.hub === 'proje' ? projectTasks() : cur ? detail(cur) : topicList()}
      </div>${side([...topics, ...kTaskItems(), ...tasks])}</div>`;
    root.scrollTop = scroll;
    if (keep && $$(keep[0])) { $$(keep[0]).focus(); try { $$(keep[0]).setSelectionRange(keep[1], keep[1]); } catch (x) { /* yok say */ } }
  }

  function openNew() {
    const d = $$('ptDlg');
    const people = [...new Set([mine(), ...((T && T.list) || []).map((x) => x.assigneeName), ...S.cards.flatMap((x) => [who(x.owner), x.wait])].filter(Boolean))];
    d.innerHTML = `<h3 style="margin:0 0 12px;padding-bottom:10px;border-bottom:1px solid var(--hair)">Yeni Konu</h3><div class="pt-grid">
      <label class="full">Konu<input id="ptnTitle" maxlength="200" autocomplete="off" placeholder="Ne takip edilecek?"></label>
      <label>Başlık<select id="ptnTopic"><option value="">Başlıksız</option>${topicDefs().map(([n]) => `<option ${st.topic === n ? 'selected' : ''}>${e_(n)}</option>`).join('')}</select></label>
      <label>Durum<select id="ptnCol">${COLS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
      <label>Takip Eden<input id="ptnOwner" list="ptnPeople" maxlength="80" value="${e_(st.person || mine())}"></label>
      <label>Dönüş Beklenen<input id="ptnWait" list="ptnPeople" maxlength="80" placeholder="Ekipten ya da dışarıdan"></label>
      <label class="full">Son Tarih<input id="ptnDue" type="date"></label>
      <label class="full">İlk Not<textarea id="ptnNote" rows="3" maxlength="500" placeholder="Konunun şu anki durumu (isteğe bağlı)"></textarea></label></div>
      <datalist id="ptnPeople">${people.map((n) => `<option value="${e_(n)}">`).join('')}</datalist>
      <p class="alert" id="ptnErr" role="alert" hidden>Konu boş olamaz.</p>
      <div class="row"><button type="button" data-ptclose>Vazgeç</button><button type="button" class="primary" data-ptadd>Konuyu Ekle</button></div>`;
    d.showModal();
    $$('ptnTitle').focus();
  }
  // Yeni proje görevi: gerçek görev listesine (POST /api/tasks) kaydedilir.
  function openNewTask() {
    const d = $$('ptDlg');
    const sites = [...db.sites].sort((a, b) => String(a.code || '~').localeCompare(String(b.code || '~'), 'tr', { numeric: true }));
    const list = typeof people !== 'undefined' ? people : [];
    d.innerHTML = `<h3 style="margin:0 0 12px;padding-bottom:10px;border-bottom:1px solid var(--hair)">Yeni Görev</h3><div class="pt-grid">
      <label class="full">Proje<select id="ptkSite"><option value="">Proje seçin</option>${sites.map((x) => `<option value="${e_(x.id)}">${e_((x.code || '—') + ' · ' + (x.name || 'Adsız Proje'))}</option>`).join('')}</select></label>
      <label class="full">Görev<textarea id="ptkTitle" rows="3" maxlength="200" placeholder="Ör. Cumaya kadar teklif iletilecek"></textarea></label>
      <label>Sorumlu<select id="ptkWho"><option value="">Sorumlu seçin</option>${list.map((x) => `<option value="${e_(x.email)}">${e_(x.name || x.email)}</option>`).join('')}</select></label>
      <label>Son Tarih<input id="ptkDue" type="date"></label></div>
      <p class="alert" id="ptkErr" role="alert" hidden></p>
      <div class="row"><button type="button" data-ptclose>Vazgeç</button><button type="button" class="primary" data-ptaddtask>Görevi Ekle</button></div>`;
    d.showModal();
    $$('ptkSite').focus();
  }
  async function saveTask(btn) {
    const err = (m) => { $$('ptkErr').textContent = m; $$('ptkErr').hidden = false; };
    const site = $$('ptkSite').value, title = $$('ptkTitle').value.replace(/\s+/g, ' ').trim();
    if (!site) return err('Proje seçin.');
    if (!title) return err('Görev metni boş olamaz.');
    btn.disabled = true;
    try {
      await plApi('POST', '', { site, title, assignee: $$('ptkWho').value, due: $$('ptkDue').value });
    } catch (x) { btn.disabled = false; return err(x.message); }
    $$('ptDlg').close();
    pl.loaded = false;
    toast('Görev kaydedildi.');
    await loadTasks();
  }
  // Konuya bağlı görev: konu takip edilen iştir, görev o konuda birine verilen yapılacaktır.
  function openKTask() {
    const d = $$('ptDlg');
    const konular = S.cards.filter((c) => c.col !== 'bitti');
    const names = [...new Set([mine(), ...((typeof people !== 'undefined' && people) || []).map((x) => x.name || x.email)])];
    d.innerHTML = `<h3 style="margin:0 0 12px;padding-bottom:10px;border-bottom:1px solid var(--hair)">Yeni Görev</h3><div class="pt-grid">
      <label class="full">Konu<select id="ptgCard"><option value="">Konu seçin</option>${konular.map((c) => `<option value="${e_(c.id)}" ${st.open === c.id ? 'selected' : ''}>${e_(c.title)}</option>`).join('')}</select></label>
      <label class="full">Görev<textarea id="ptgTitle" rows="3" maxlength="200" placeholder="Ör. Cumaya kadar taslak gönderilecek"></textarea></label>
      <label>Sorumlu<select id="ptgWho">${names.map((n) => `<option>${e_(n)}</option>`).join('')}</select></label>
      <label>Son Tarih<input id="ptgDue" type="date"></label></div>
      ${konular.length ? '' : '<p class="note">Görev bir konuya bağlanır. Önce "Yeni Konu" ile konu açın.</p>'}
      <p class="alert" id="ptgErr" role="alert" hidden></p>
      <div class="row"><button type="button" data-ptclose>Vazgeç</button><button type="button" class="primary" data-ptaddk>Görevi Ekle</button></div>`;
    d.showModal();
    $$('ptgCard').focus();
  }
  function saveKTask() {
    const err = (m) => { $$('ptgErr').textContent = m; $$('ptgErr').hidden = false; };
    const c = S.cards.find((x) => x.id === $$('ptgCard').value), title = $$('ptgTitle').value.replace(/\s+/g, ' ').trim(), w = $$('ptgWho').value;
    if (!c) return err('Konu seçin.');
    if (!title) return err('Görev metni boş olamaz.');
    (c.tasks = c.tasks || []).push({ id: newId(), t: title, who: w === mine() ? 'BEN' : w, due: $$('ptgDue').value, done: false });
    c.touched = today(); save();
    $$('ptDlg').close(); st.hub = 'konu'; st.open = c.id; paint();
  }
  const topicRow = (name, old) => `<div class="pt-trow"><input maxlength="40" value="${e_(name)}" data-ptold="${e_(old)}" placeholder="Başlık adı" aria-label="Başlık adı"><button type="button" class="danger" data-pttdel>Sil</button></div>`;
  function openTopics() {
    const d = $$('ptDlg');
    d.innerHTML = `<h3 style="margin:0 0 10px">Başlıkları Düzenle</h3><div id="ptTList">${topicDefs().map(([n]) => topicRow(n, n)).join('')}</div>
      <button type="button" class="ghost" data-pttadd style="margin:8px 0">+ Başlık Ekle</button><p class="note">Silinen başlığın konuları silinmez, başlıksız kalır.</p>
      <div class="row"><button type="button" data-ptclose>Vazgeç</button><button type="button" class="primary" data-pttsave>Kaydet</button></div>`;
    d.showModal();
  }
  function saveTopics() {
    const next = [], rename = new Map();
    $$('ptTList').querySelectorAll('input').forEach((i) => {
      const name = i.value.trim() || i.dataset.ptold;
      if (!name || next.some((x) => x[0] === name)) return;
      const old = topicDefs().find((x) => x[0] === i.dataset.ptold);
      next.push([name, old ? old[1] : 'adm']);
      if (i.dataset.ptold) rename.set(i.dataset.ptold, name);
    });
    S.cards.forEach((c) => { if (c.topic) c.topic = rename.get(c.topic) || ''; });
    S.topics = next; st.topic = ''; save();
  }
  function addCard(f) {
    const c = { id: newId(), col: f.col, topic: f.topic, title: f.title, owner: f.owner === mine() ? 'BEN' : f.owner, wait: f.wait, due: f.due, since: today(), touched: today(),
      done: f.col === 'bitti' ? today() : '', log: f.note ? [{ d: today(), by: 'BEN', t: f.note }] : [] };
    S.cards.push(c); save(); return c;
  }
  function move(c, col) {
    if (c.col === col) return;
    if (col === 'bekle') c.since = today();
    c.col = col; c.done = col === 'bitti' ? today() : ''; c.touched = today();
  }
  function start() {
    const home = document.querySelector('aside .nav-item[data-nav="ovw"]');
    if (!home) return;
    S = load();
    save();
    try { localStorage.removeItem(OLD_KEY); } catch (x) { /* yok say */ }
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
    const place = () => {
      const r = aside.getBoundingClientRect(), phone = window.innerWidth <= 900;
      root.style.left = phone ? '0px' : Math.max(0, Math.round(r.right)) + 'px';
      root.style.top = phone ? Math.max(0, Math.round(r.bottom)) + 'px' : '0px';
    };
    new ResizeObserver(place).observe(aside);
    window.addEventListener('resize', place);
    const show = (on) => {
      root.hidden = !on; document.body.classList.toggle('pt-on', on); btn.classList.toggle('active', on);
      if (!on) forget();
      if (on && typeof people !== 'undefined' && !people.length) loadPeople();
      if (on) { window.scrollTo(0, 0); place(); requestAnimationFrame(place); paint(); loadTasks(); }
    };
    btn.addEventListener('click', () => show(true));
    let was = null;
    try { was = JSON.parse(sessionStorage.getItem(OPEN_KEY) || 'null'); } catch (x) { /* yok say */ }
    if (was) { Object.assign(st, was); show(true); }
    // Menüde başka bir yere tıklanınca ya da adres değişince deneme kapanır, sistem olduğu gibi görünür.
    document.addEventListener('click', (e) => { if (!root.hidden && e.target.closest('aside .nav-item, aside [data-navsub], .brand-bell') && !e.target.closest('#ptNav')) show(false); }, true);
    window.addEventListener('hashchange', () => show(false));

    const current = () => S.cards.find((c) => c.id === st.open);
    const addLog = () => {
      const c = current(), t = $$('ptLog').value.trim();
      if (!c || !t) return;
      c.log.push({ d: today(), by: 'BEN', t }); c.touched = today(); $$('ptLog').value = ''; save(); paint(); $$('ptLog').focus();
    };
    root.addEventListener('click', (e) => {
      const hit = (a) => e.target.closest(`[${a}]`);
      let x;
      if ((x = hit('data-pthub'))) { st.hub = x.dataset.pthub; st.open = ''; }
      else if ((x = hit('data-pttopic'))) st.topic = x.dataset.pttopic;
      else if ((x = hit('data-ptshow'))) st.show = x.dataset.ptshow;
      else if ((x = hit('data-ptside'))) st.side = x.dataset.ptside;
      else if ((x = hit('data-ptopen'))) { st.open = x.dataset.ptopen; root.scrollTop = 0; }
      else if ((x = hit('data-ptgo'))) {
        const [kind, ...id] = x.dataset.ptgo.split(':');
        st.hub = kind === 'konu' ? 'konu' : 'proje'; st.open = kind === 'konu' ? id.join(':') : '';
      } else if (hit('data-ptback')) st.open = '';
      else if ((x = hit('data-ptcol')) && current()) { move(current(), x.dataset.ptcol); save(); }
      else if (hit('data-ptlog')) { addLog(); return; }
      else if (hit('data-ptnew')) { openNew(); return; }
      else if (hit('data-ptnewtask')) { openNewTask(); return; }
      else if (hit('data-ptnewk')) { openKTask(); return; }
      else if ((x = hit('data-ptkdel')) && current()) {
        if (!confirm('Bu görev silinsin mi?')) return;
        current().tasks = current().tasks.filter((k) => k.id !== x.dataset.ptkdel); save();
      }
      else if (hit('data-pttopics')) { openTopics(); return; }
      else if (hit('data-ptplanner')) { const b = document.querySelector('aside [data-navsub="planner"]'); show(false); if (b) b.click(); return; }
      else if (hit('data-ptreset')) {
        if (!confirm('Bu tarayıcıdaki tüm konular silinsin mi? Geri alınamaz.')) return;
        S = { cards: [], topics: S.topics }; save(); st.open = ''; st.topic = ''; st.person = ''; st.q = '';
      } else if (hit('data-ptdelete') && current()) {
        if (!confirm('Bu konu silinsin mi?')) return;
        S.cards = S.cards.filter((c) => c.id !== st.open); st.open = ''; save();
      } else return;
      paint();
    });
    root.addEventListener('keydown', (e) => {
      if (e.target.id === 'ptLog' && e.key === 'Enter') addLog();
      else if (e.target.dataset && e.target.dataset.ptopen && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); st.open = e.target.dataset.ptopen; paint(); }
    });
    root.addEventListener('input', (e) => { if (e.target.id === 'ptQ') { st.q = e.target.value; paint(); } });
    root.addEventListener('change', (e) => {
      if (e.target.id === 'ptPerson') { st.person = e.target.value; paint(); return; }
      const k = e.target.dataset && e.target.dataset.ptkdone;
      if (k && current()) {
        const task = (current().tasks || []).find((x) => x.id === k);
        if (task) { task.done = e.target.checked; current().touched = today(); save(); paint(); }
        return;
      }
      const f = e.target.dataset && e.target.dataset.ptf;
      if (f && current()) {
        const v = e.target.value.trim();
        if (f === 'title' && !v) { paint(); return; }
        current()[f] = f === 'owner' && v === mine() ? 'BEN' : v; current().touched = today(); save(); paint(); return;
      }
    });
    dlg.addEventListener('click', (e) => {
      if (e.target.closest('[data-ptclose]')) { dlg.close(); return; }
      if (e.target.closest('[data-ptaddtask]')) { saveTask(e.target.closest('[data-ptaddtask]')); return; }
      if (e.target.closest('[data-ptaddk]')) { saveKTask(); return; }
      if (e.target.closest('[data-pttadd]')) { $$('ptTList').insertAdjacentHTML('beforeend', topicRow('', '')); $$('ptTList').lastElementChild.querySelector('input').focus(); return; }
      if (e.target.closest('[data-pttdel]')) { e.target.closest('.pt-trow').remove(); return; }
      if (e.target.closest('[data-pttsave]')) { saveTopics(); dlg.close(); paint(); return; }
      if (!e.target.closest('[data-ptadd]')) return;
      const title = $$('ptnTitle').value.trim();
      if (!title) { $$('ptnErr').hidden = false; $$('ptnTitle').focus(); return; }
      const val = (id) => $$(id).value.trim();
      const c = addCard({ title, topic: val('ptnTopic'), col: val('ptnCol'), owner: val('ptnOwner'), wait: val('ptnWait'), due: val('ptnDue'), note: val('ptnNote') });
      dlg.close(); st.hub = 'konu'; st.open = ''; st.q = ''; st.show = c.col === 'bitti' ? 'done' : 'open';
      if (st.topic && st.topic !== c.topic) st.topic = '';
      if (st.person && st.person !== who(c.owner)) st.person = '';
      paint();
    });
    dlg.addEventListener('input', (e) => { if (e.target.id === 'ptnTitle') $$('ptnErr').hidden = true; });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'ptnTitle') { e.preventDefault(); dlg.querySelector('[data-ptadd]').click(); } });
  }

  // Oturum bilgisi gelene kadar bekler; yalnızca sahip hesapta eklenir.
  let tries = 0;
  const timer = setInterval(() => {
    if (typeof me !== 'undefined' && me.owner) { clearInterval(timer); start(); } else if (++tries > 120) clearInterval(timer);
  }, 500);
})();
