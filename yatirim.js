/* EKONIX · Fizibilite > Yatırımcı Hesabı: ekran. roi.html içinde çalışır (tx, nf, LANG oradan gelir).
   Girilen değerler yalnızca bu tarayıcıda saklanır; koda proje verisi ya da ekipman fiyatı yazılmaz. */
(function () {
  const KEY = 'ekonix-yatirim-v1', MODE_KEY = 'ekonix-fizibilite-mode';
  const root = document.getElementById('inv');
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Proje değerleri boş gelir; yalnızca genel teknik, vergi ve oran varsayımları doludur.
  const blank = () => ({
    term: 10, asExcel: false,
    pv: { eff: 85, deg1: 2, deg: 0.5, acLoss: 1, invImpact: 4.1, omRate: 10 },
    st: { cycles: 330, dod: 93, deg1: 7, deg: 2.5, chEff: 106, disEff: 93 },
    ev: { opRate: 8, omLate: 2, loss: 8, feeFrom: 3, growth: [10, 10, 10, 5, 0, 0, -5, -5, -5] },
    tax: { vEq: 20, vCo: 20, vDev: 20, vOth: 20, vPv: 20, vSvc: 20, cit: 25 },
    fin: {}, list: [], uplift: 0,
    rec: { id: '', code: '', title: '', siteId: '', at: '', dirty: false },
  });
  let P = blank();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s) { const b = blank(); P = Object.assign(b, s); ['pv', 'st', 'ev', 'tax'].forEach((k) => { P[k] = Object.assign(blank()[k], s[k]); }); }
  } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) {} };

  const CAPEX = [['equip', 'Ekipman Maliyeti ($)'], ['cons', 'Kurulum ve İnşaat ($)'], ['dev', 'Geliştirme Giderleri ($)'], ['other', 'Diğer Yatırım (Trafo, Bağlantı) ($)']];
  const TAIL = [['sub', 'Yıllık Teşvik ($)'], ['dispIn', 'Son Yıl Hurda Geliri ($)'], ['dispOut', 'Son Yıl Söküm Maliyeti ($)']];
  const GROUPS = [
    ['ev', 'Elektrikli Araç Şarjı', [
      ['Güç ve Yatırım', [['dc', 'DC Kurulu Güç (kW)'], ['ac', 'AC Kurulu Güç (kW)'], ...CAPEX, ['add6', '6. Yılda Eklenecek Ekipman ($)']]],
      ['Gelir', [['uDc', 'DC Kullanım Oranı (% / gün)'], ['uAc', 'AC Kullanım Oranı (% / gün)'], ['fee1', 'Servis Bedeli ($/kWh)'], ['fee2', 'Olgunluk Dönemi Servis Bedeli ($/kWh)'], ['feeFrom', 'Olgunluk Başlangıç Yılı'], ['elec', 'Elektrik Birim Fiyatı ($/kWh)']]],
      ['Yıllık Giderler', [['share', 'Saha Sahibi Payı (% Servis Bedeli)'], ['opRate', 'Platform ve İşletme Gideri (% Gelir)'], ['insRate', 'Sigorta (% Yatırım)'], ['lease', 'Yıllık Arazi Kirası ($)'], ['omLate', 'Ekipman Bakımı, 6. Yıldan (% Gelir)'], ['loss', 'Hat Kaybı (%)']]],
      ['Diğer', TAIL]]],
    ['pv', 'Güneş Enerjisi', [
      ['Güç ve Yatırım', [['kw', 'Kurulu Güç (kW)'], ...CAPEX]],
      ['Gelir', [['hours', 'Yıllık Eşdeğer Çalışma Saati'], ['selfRate', 'Yerinde Tüketim Oranı (%)'], ['salePrice', 'Elektrik Satış Fiyatı ($/kWh)'], ['exportPrice', 'Şebekeye Satış Fiyatı ($/kWh)']]],
      ['Yıllık Giderler', [['omRate', 'Bakım Gideri (% Gelir)'], ['insurance', 'Yıllık Sigorta ($)'], ['lease', 'Yıllık Arazi Kirası ($)'], ['otherCost', 'Yıllık Diğer Gider ($)'], ['invCost', '13. Yılda İnverter Değişimi ($)']]],
      ['Kayıplar', [['eff', 'Sistem Verimi (%)'], ['deg1', 'İlk Yıl Kapasite Kaybı (%)'], ['deg', 'Sonraki Yıllarda Kayıp (%)'], ['acLoss', 'AC Hat Kaybı (%)'], ['invImpact', 'İnverter Değişim Yılı Üretim Kaybı (%)']]],
      ['Diğer', TAIL]]],
    ['st', 'Enerji Depolama', [
      ['Güç ve Yatırım', [['kw', 'Kurulu Güç (kW)'], ['kwh', 'Depolama Kapasitesi (kWh)'], ...CAPEX]],
      ['Gelir', [['cycles', 'Yıllık Şarj / Deşarj Sayısı'], ['buy', 'Ortalama Şarj Fiyatı ($/kWh)'], ['sell', 'Ortalama Deşarj Fiyatı ($/kWh)']]],
      ['Yıllık Giderler', [['om', 'İşletme ve Bakım ($)'], ['insurance', 'Yıllık Sigorta ($)'], ['lease', 'Yıllık Arazi Kirası ($)'], ['otherCost', 'Yıllık Diğer Gider ($)'], ['cellCost', 'Hücre Değişim Maliyeti ($)'], ['cellYear', 'Hücre Değişim Yılı']]],
      ['Kayıplar', [['dod', 'Deşarj Derinliği (%)'], ['deg1', 'İlk Yıl Kapasite Kaybı (%)'], ['deg', 'Sonraki Yıllarda Kayıp (%)'], ['chEff', 'Şarj Katsayısı (%)'], ['disEff', 'Deşarj Verimi (%)']]],
      ['Diğer', TAIL]]],
    ['tax', 'Vergiler (%)', [['', [['vEq', 'KDV: Ekipman'], ['vCo', 'KDV: İnşaat'], ['vDev', 'KDV: Geliştirme'], ['vOth', 'KDV: Diğer'], ['vPv', 'KDV: Güneş Elektriği Satışı'], ['vSvc', 'KDV: Hizmetler'], ['cit', 'Kurumlar Vergisi']]]]],
    ['fin', 'Finansman', [['', [['ltv', 'Kredi Oranı (% Yatırım)'], ['rate', 'Yıllık Faiz (%)'], ['tenor', 'Vade (Yıl)']]]]],
  ];

  // Bölüm sekmeleri: hepsi en üstte görünür; nokta, o bölüme değer girildiğini gösterir.
  let sec = 'ev';
  const filled = { ev: () => +P.ev.dc > 0 || +P.ev.ac > 0, pv: () => +P.pv.kw > 0, st: () => +P.st.kwh > 0, list: () => P.list.some((x) => x.name), fin: () => +P.fin.ltv > 0 };
  const tabsHtml = () => [...GROUPS, ['list', 'Ekipman Listesi']].map(([g, title]) => `<button type="button" data-ivtab="${g}" aria-pressed="${g === sec}"><span>${esc(tx(title))}</span>${filled[g] && filled[g]() ? '<i></i>' : ''}</button>`).join('');
  const paintTabs = () => { document.getElementById('ivTabs').innerHTML = tabsHtml(); };

  const field = (g, k, label) => `<label class="iv-f"><span>${esc(tx(label))}</span><input type="number" step="any" inputmode="decimal" data-iv="${g}.${k}" value="${esc(P[g][k] ?? '')}"></label>`;
  // Alt başlıklar yan yana sütunlardır; talep artışı son sütunun altına girer.
  function inputsHtml() {
    const growth = () => `<h4>${esc(tx('Yıllık Talep Artışı (%)'))}</h4><div class="iv-growth">${P.ev.growth.map((v, i) => `<label><span>${i + 2}</span><input type="number" step="any" data-ivg="${i}" value="${esc(v)}"></label>`).join('')}</div>`;
    return GROUPS.map(([g, , parts]) => `<div class="card iv-g" data-ivsec="${g}" ${g === sec ? '' : 'hidden'}><div class="iv-cols">${parts.map(([sub, fs], n) => `<div class="iv-col">${sub ? `<h4>${esc(tx(sub))}</h4>` : ''}<div class="iv-grid">${fs.map(([k, l]) => field(g, k, l)).join('')}</div>${g === 'ev' && n === parts.length - 1 ? growth() : ''}</div>`).join('')}</div></div>`).join('');
  }
  const optsHtml = () => `<label class="iv-term"><span>${esc(tx('İşletme Süresi (Yıl)'))}</span><input type="number" min="1" max="25" data-iv="term" value="${esc(P.term)}"></label>
    <label class="iv-chk" title="${esc(tx('Kapalıyken şablondaki dört formül hatası düzeltilmiş olarak hesaplanır.'))}"><input type="checkbox" data-iv="asExcel" ${P.asExcel ? 'checked' : ''}><span>${esc(tx('Excel ile birebir hesapla'))}</span></label>
    <button type="button" class="btn ghost sm" data-ivprint>${esc(tx('PDF / Yazdır'))}</button>`;

  const money = (v) => (v < 0 ? '−' : '') + '$' + nf(Math.abs(Math.round(v)));
  const cell = (v, unit = '$') => `<td class="${v < -0.5 ? 'neg' : ''}">${Math.abs(v) < 0.5 ? '–' : (v < 0 ? '−' : '') + unit + nf(Math.abs(Math.round(v)))}</td>`;
  const pctv = (v) => (v === null || v === undefined ? '—' : (v < 0 ? '−' : '') + (LANG === 'tr' ? '%' + nf(Math.abs(v) * 100, 1) : nf(Math.abs(v) * 100, 1) + '%'));
  const yrs = (v) => (v === null ? tx('Dönmüyor') : tx('{0} yıl', nf(v, 1)));
  const riskOf = (v) => (v !== null && v >= 0.2 ? ['good', 'Kabul Edilebilir'] : v !== null && v >= 0.12 ? ['warn', 'Sınırda'] : ['bad', 'Yüksek Risk']);

  function missing() {
    const ev = P.ev, out = [];
    const has = (v) => +v > 0;
    const anyEv = has(ev.dc) || has(ev.ac), anyPv = has(P.pv.kw), anySt = has(P.st.kwh);
    if (!anyEv && !anyPv && !anySt) return [tx('Kurulu güç (şarj, güneş ya da depolama)')];
    if (anyEv) {
      if (!has(ev.equip) && !has(ev.cons)) out.push(tx('Şarj yatırımı'));
      if (has(ev.dc) && !has(ev.uDc)) out.push(tx('DC kullanım oranı'));
      if (has(ev.ac) && !has(ev.uAc)) out.push(tx('AC kullanım oranı'));
      if (!has(ev.fee1)) out.push(tx('Servis bedeli'));
      if (!has(ev.elec)) out.push(tx('Elektrik birim fiyatı'));
    }
    if (anyPv && (!has(P.pv.hours) || (!has(P.pv.salePrice) && !has(P.pv.exportPrice)))) out.push(tx('Güneş: çalışma saati ve satış fiyatı'));
    if (anySt && (!has(P.st.buy) || !has(P.st.sell))) out.push(tx('Depolama: şarj ve deşarj fiyatı'));
    return out;
  }

  const kpi = (l, v, s) => `<div class="kpi vcell"><div class="l">${esc(tx(l))}</div><div class="v">${v}</div><div class="s">${s || ''}</div></div>`;
  function flowTable(r) {
    const years = Array.from({ length: r.T }, (_, i) => i + 1), A = r.all;
    const row = (label, arr, zeroCol, cls, unit) => `<tr class="${cls || ''}"><td>${esc(tx(label))}</td>${zeroCol === undefined ? '<td>–</td>' : cell(zeroCol, unit)}${arr.map((v) => cell(v, unit)).join('')}</tr>`;
    const L = r.ev.lines;
    let h = `<thead><tr><th>${esc(tx('Kalem'))}</th><th>0</th>${years.map((y) => `<th>${y}</th>`).join('')}</tr></thead><tbody>`;
    if (r.ev.on) h += row('Şarj Edilen Enerji (kWh)', L.kwh, undefined, '', '') + row('Servis Bedeli Geliri', L.svc) + row('Elektrik Geliri', L.el);
    if (r.pv.on) h += row('Güneş Geliri', r.pv.rev);
    if (r.st.on) h += row('Depolama Geliri', r.st.rev);
    h += row('Toplam Gelir', A.rev, undefined, 'tot');
    if (r.ev.on) h += row('Saha Sahibi Payı', L.own) + row('Platform ve İşletme Gideri', L.plat) + row('Elektrik Alışı', L.power) + row('Sigorta', L.ins) + row('Arazi Kirası', L.lease) + row('Ekipman Bakımı', L.om);
    if (r.pv.on) h += row('Güneş Giderleri', r.pv.costs);
    if (r.st.on) h += row('Depolama Giderleri', r.st.costs);
    h += row('Toplam Gider', A.costs, undefined, 'tot') + row('Kâr (Gelir − Gider)', A.rev.map((v, i) => v + A.costs[i]), undefined, 'tot') + row('Ödenecek KDV', A.vat) + row('Kurumlar Vergisi', A.cit);
    if (A.extra.some((v) => v)) h += row('Ek Ekipman Yatırımı', A.extra.map((v) => -v));
    h += row('Net Nakit Akışı', A.ncf.slice(1), A.ncf[0], 'tot') + row('Kümülatif Nakit', A.cum.slice(1), A.cum[0]) + row('Amortisman (Nakit Çıkışı Değil)', A.dep);
    if (r.lev) h += row('Kredi Faizi', r.lev.interest) + row('Anapara Ödemesi', r.lev.principal, r.lev.loan) + row('Faiz Vergi Avantajı', r.lev.shield) + row('Kredili Nakit Akışı', r.lev.cf.slice(1), r.lev.cf[0], 'tot');
    return h + '</tbody>';
  }

  function sensTable(r, title, cols) {
    const res = cols.map(([label, a]) => [label, window.YATIRIM.stress(r, P, ...a)]);
    return `<div class="tbl"><table class="iv-sens"><thead><tr><th>${esc(tx(title))}</th>${res.map(([l]) => `<th>${esc(l)}</th>`).join('')}</tr></thead><tbody>
      <tr><td>${esc(tx('Proje IRR'))}</td>${res.map(([, x]) => `<td class="${riskOf(x.irr)[0]}">${pctv(x.irr)}</td>`).join('')}</tr>
      <tr><td>${esc(tx('Geri Dönüş'))}</td>${res.map(([, x]) => `<td>${yrs(x.payback)}</td>`).join('')}</tr></tbody></table></div>`;
  }
  function sensHtml(r) {
    const sign = (v) => (v === 0 ? tx('Baz') : (v > 0 ? '+' : '−') + (LANG === 'tr' ? '%' + Math.abs(Math.round(v * 100)) : Math.abs(Math.round(v * 100)) + '%'));
    let h = sensTable(r, 'Satış Fiyatı Değişimi', [-0.2, -0.1, 0, 0.1, 0.2].map((v) => [sign(v), [v, 0, 0]]))
      + sensTable(r, 'TL Değer Kaybı (USD Karşısında)', [0, 0.1, 0.2, 0.3, 0.4].map((v) => [sign(v), [0, v, 0]]))
      + sensTable(r, 'Talep Sapması', [-0.3, -0.2, -0.1, 0, 0.1].map((v) => [sign(v), [0, 0, v]]));
    const e = P.ev, kw = (+e.dc || 0) + (+e.ac || 0), u = kw ? ((+e.dc || 0) * (+e.uDc || 0) + (+e.ac || 0) * (+e.uAc || 0)) / kw : 0;
    if (r.ev.on && u > 0) h += sensTable(r, 'Kullanım Oranı', [5, 8, 10, 15].map((v) => [LANG === 'tr' ? '%' + v : v + '%', [0, 0, v / u - 1]]));
    const combos = [['İyimser', 0.1, -0.05, 0.1], ['Baz', 0, 0, 0], ['Hafif Baskı', -0.05, 0.15, -0.1], ['Ağır Baskı', -0.1, 0.3, -0.2], ['Uç Senaryo', -0.2, 0.5, -0.35]];
    h += `<div class="tbl"><table class="iv-sens"><thead><tr><th>${esc(tx('Birleşik Senaryo'))}</th><th>${esc(tx('Fiyat'))}</th><th>${esc(tx('TL Kaybı'))}</th><th>${esc(tx('Talep'))}</th><th>${esc(tx('Proje IRR'))}</th><th>${esc(tx('Geri Dönüş'))}</th><th>${esc(tx('Risk'))}</th></tr></thead><tbody>${combos.map(([name, a, b, c]) => {
      const x = window.YATIRIM.stress(r, P, a, b, c), k = riskOf(x.irr);
      return `<tr><td>${esc(tx(name))}</td><td>${sign(a)}</td><td>${sign(b)}</td><td>${sign(c)}</td><td class="${k[0]}">${pctv(x.irr)}</td><td>${yrs(x.payback)}</td><td><span class="pill ${k[0]}">${esc(tx(k[1]))}</span></td></tr>`;
    }).join('')}</tbody></table></div>`;
    return h;
  }

  function resultsHtml() {
    const miss = missing();
    if (miss.length) return `<div class="card iv-empty"><h2>${esc(tx('Sonuç için eksik bilgiler'))}</h2><ul>${miss.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>`;
    const r = window.YATIRIM.run(P);
    const parts = [[r.ev, 'Şarj IRR', r.irrEv], [r.pv, 'Güneş IRR', r.irrPv], [r.st, 'Depolama IRR', r.irrSt]].filter(([m]) => m.on);
    return `<div class="iv-kpis">${kpi('Toplam Yatırım', money(r.all.capex))}${kpi('Proje IRR (Kredisiz)', pctv(r.irr))}${kpi('Geri Dönüş', yrs(r.payback))}${kpi('Kredili IRR', r.lev ? pctv(r.lev.irr) : '—', r.lev ? esc(tx('Öz kaynak {0}', money(r.all.capex - r.lev.loan))) : esc(tx('Finansman girilmedi')))}${parts.map(([, n, v]) => kpi(n, pctv(v))).join('')}${kpi('Dönem Sonu Net Nakit', money(r.all.cum[r.T]))}</div>
      <div class="card"><h2>${esc(tx('Yıllık Nakit Akışı (ABD Doları)'))}</h2><div class="tbl"><table class="iv-flow">${flowTable(r)}</table></div></div>
      <div class="card"><h2>${esc(tx('Duyarlılık Analizi'))}</h2><div class="sub">${esc(tx('Girilen projeye göre hesaplanır. Tam bir TL modeli değildir.'))}</div>${sensHtml(r)}</div>`;
  }

  // Fırsatlara eklenen üniteler (/api/sites, oturum çereziyle). Fiyat fırsatlarda tutulmaz; buraya yazılan fiyat model adıyla hatırlanır.
  let allSites = [];
  let sites = null, sitesErr = false;
  const unitName = (u) => (u.model || '').trim() || (u.kind === 'CAB' ? tx('Dağıtım Kabini') : `${u.kind} ${nf(+u.kw || 0)} kW`);
  function allUnits() {
    const map = new Map();
    (sites || []).forEach((s) => (s.units || []).forEach((u) => {
      const name = unitName(u), key = `${u.kind}|${name}|${+u.kw || 0}`;
      const x = map.get(key) || { name, kind: u.kind, kw: +u.kw || 0, qty: 0, sites: new Set() };
      x.qty += +u.qty || 0; x.sites.add(s.id); map.set(key, x);
    }));
    return [...map.values()].sort((a, b) => b.qty - a.qty);
  }
  const rowFor = (name, qty) => ({ name, qty, price: (P.prices || {})[name] || '' });
  async function loadSites() {
    try {
      const r = await fetch('/api/sites', { credentials: 'same-origin' });
      if (!r.ok) throw new Error(r.status);
      allSites = (await r.json()).sites || [];
      sites = allSites.filter((s) => (s.units || []).length);
    } catch (e) { sitesErr = true; }
    paintList(); paintRec();
  }
  function fromSites() {
    if (sitesErr) return `<p class="sub">${esc(tx('Fırsatlar yüklenemedi.'))}</p>`;
    if (!sites) return `<p class="sub">${esc(tx('Yükleniyor…'))}</p>`;
    if (!sites.length) return `<p class="sub">${esc(tx('Fırsatlarda kayıtlı ünite yok.'))}</p>`;
    const opts = sites.slice().sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''))).map((s) => `<option value="${esc(s.id)}">${esc([s.code, s.name].filter(Boolean).join(' · '))}</option>`).join('');
    return `<label class="iv-f iv-pick"><span>${esc(tx('Bir fırsatın ünitelerini al'))}</span><select data-ivsite><option value="">${esc(tx('Fırsat seçin…'))}</option>${opts}</select></label>
      <h4>${esc(tx('Fırsatlardaki Üniteler'))}</h4><div class="tbl iv-units"><table><thead><tr><th>${esc(tx('Model'))}</th><th>${esc(tx('Güç (kW)'))}</th><th>${esc(tx('Toplam Adet'))}</th><th>${esc(tx('Fırsat Sayısı'))}</th><th></th></tr></thead><tbody>${allUnits().map((u) => `<tr><td>${esc(u.name)}</td><td>${u.kw ? nf(u.kw) : '–'}</td><td>${nf(u.qty)}</td><td>${nf(u.sites.size)}</td><td><button type="button" class="btn ghost sm" data-ivunit="${esc(u.name)}">${esc(tx('Listeye Ekle'))}</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  function useSite(id) {
    const s = (sites || []).find((x) => String(x.id) === id);
    if (!s) return;
    if (P.list.some((x) => x.name) && !window.confirm(tx('Ekipman listesi bu fırsatın üniteleriyle değiştirilsin mi?'))) { paintList(); return; }
    const map = new Map(); let dc = 0, ac = 0;
    s.units.forEach((u) => {
      const q = +u.qty || 0, name = unitName(u);
      map.set(name, (map.get(name) || 0) + q);
      if (u.kind === 'DC') dc += q * (+u.kw || 0); else if (u.kind === 'AC') ac += q * (+u.kw || 0);
    });
    P.list = [...map].map(([name, q]) => rowFor(name, q));
    P.ev.dc = dc || ''; P.ev.ac = ac || '';
    if (!P.rec.siteId) P.rec.siteId = String(s.id);
    if (!P.rec.title) P.rec.title = s.name || s.code || '';
    P.rec.dirty = true; save(); paintRec();
    root.querySelector('[data-iv="ev.dc"]').value = P.ev.dc; root.querySelector('[data-iv="ev.ac"]').value = P.ev.ac;
    paint(); paintList(); paintTabs();
    document.getElementById('ivMsg').textContent = tx('{0} aktarıldı: DC {1} kW, AC {2} kW', s.code || s.name, nf(dc), nf(ac));
  }

  function listHtml() {
    const rows = P.list.length ? P.list : [{}];
    const total = rows.reduce((a, x) => a + (+x.qty || 0) * (+x.price || 0), 0), landed = total * (1 + (+P.uplift || 0) / 100);
    return `<div class="iv-cols iv-eq"><div class="iv-col">${fromSites()}</div><div class="iv-col"><p class="sub" id="ivMsg" role="status"></p><div class="tbl"><table class="iv-list"><thead><tr><th>${esc(tx('Ürün'))}</th><th>${esc(tx('Adet'))}</th><th>${esc(tx('Birim Fiyat ($)'))}</th><th>${esc(tx('Tutar ($)'))}</th><th></th></tr></thead><tbody>${rows.map((x, i) => `<tr><td><input type="text" data-ivl="${i}.name" value="${esc(x.name)}"></td><td><input type="number" data-ivl="${i}.qty" value="${esc(x.qty)}"></td><td><input type="number" step="any" data-ivl="${i}.price" value="${esc(x.price)}"></td><td data-ivsum="${i}">${nf((+x.qty || 0) * (+x.price || 0))}</td><td><button type="button" class="btn ghost sm" data-ivrm="${i}" aria-label="${esc(tx('Sil'))}">✕</button></td></tr>`).join('')}</tbody></table></div>
      <div class="iv-listfoot"><button type="button" class="btn ghost sm" data-ivadd>${esc(tx('+ Satır Ekle'))}</button><label class="iv-f"><span>${esc(tx('Vergi ve Nakliye Payı (%)'))}</span><input type="number" step="any" data-iv="uplift" value="${esc(P.uplift)}"></label><span id="ivTotal">${esc(tx('Toplam {0}, vergi ve nakliye dahil {1}', money(total), money(landed)))}</span><button type="button" class="btn sm" data-ivuse="${Math.round(landed)}">${esc(tx('Şarj Ekipman Maliyetine Aktar'))}</button></div></div></div>`;
  }

  /* ---------- Sistem kayıtları (EKOFZB-0001): /api/files?fz=… ---------- */
  let canSave = false, owner = false, records = [], busy = false;
  async function api(method, key, body) {
    const r = await fetch('/api/files?fz=' + encodeURIComponent(key), { method, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(tx(d.error || 'İşlem yapılamadı.'));
    return d;
  }
  async function loadRecords() {
    try { const d = await api('GET', 'list'); records = d.records || []; owner = Boolean(d.owner); canSave = true; } catch (e) { canSave = false; }
    document.querySelector('[data-fzmode="saved"]').hidden = !canSave;
    paintRec(); paintSaved();
  }
  const hasContent = () => +P.ev.dc > 0 || +P.ev.ac > 0 || +P.pv.kw > 0 || +P.st.kwh > 0 || P.list.some((x) => x.name);
  function recHtml() {
    const c = P.rec;
    const opts = allSites.slice().sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''))).map((s) => `<option value="${esc(s.id)}" ${String(s.id) === String(c.siteId) ? 'selected' : ''}>${esc([s.code, s.name].filter(Boolean).join(' · '))}</option>`).join('');
    return `<span class="iv-code">${esc(c.code || tx('Yeni Hesap'))}</span><input type="text" maxlength="120" data-ivrec="title" value="${esc(c.title)}" placeholder="${esc(tx('Hesap adı'))}" aria-label="${esc(tx('Hesap adı'))}">
      <select data-ivrec="siteId" aria-label="${esc(tx('Fırsat'))}"><option value="">${esc(tx('Fırsata bağlı değil'))}</option>${opts}</select>
      <button type="button" class="btn sm" data-ivsave="">${esc(tx('Kaydet'))}</button>${c.id ? `<button type="button" class="btn ghost sm" data-ivsave="copy">${esc(tx('Kopya Olarak Kaydet'))}</button>` : ''}
      <button type="button" class="btn ghost sm" data-ivclear>${esc(tx('Yeni Hesap'))}</button><span class="iv-state ${c.dirty ? 'warn' : ''}" id="ivState">${c.dirty ? esc(tx('Kaydedilmedi')) : c.id ? esc(tx('Kaydedildi')) : ''}</span>`;
  }
  function paintRec() { const el = document.getElementById('ivRec'); if (!el) return; el.hidden = !canSave; el.innerHTML = recHtml(); }
  function touch() {
    if (P.rec.dirty) return;
    P.rec.dirty = true;
    const el = document.getElementById('ivState'); if (el) { el.textContent = tx('Kaydedilmedi'); el.className = 'iv-state warn'; }
  }
  async function saveRecord(copy) {
    if (busy) return;
    const c = P.rec;
    if (!c.title.trim()) { window.alert(tx('Hesaba bir ad verin')); document.querySelector('[data-ivrec="title"]').focus(); return; }
    const r = missing().length ? null : window.YATIRIM.run(P);
    const data = Object.assign({}, P, { summary: r ? { capex: r.all.capex, irr: r.irr, payback: r.payback } : {} });
    delete data.rec; delete data.prices;
    busy = true;
    try {
      const isNew = copy || !c.id;
      const d = await api(isNew ? 'POST' : 'PUT', isNew ? 'new' : c.id, { title: c.title, siteId: c.siteId, data, at: isNew ? undefined : c.at });
      P.rec = { id: d.record.id, code: d.record.code, title: d.record.title, siteId: d.record.siteId, at: d.record.at, dirty: false };
      save(); await loadRecords();
    } catch (e) { window.alert(e.message); }
    busy = false;
  }
  async function openRecord(id) {
    if (P.rec.dirty && hasContent() && String(P.rec.id) !== String(id) && !window.confirm(tx('Kaydedilmemiş değişiklikler silinecek. Devam edilsin mi?'))) return;
    try {
      const d = await api('GET', id), b = blank(), x = d.data || {}, prices = P.prices;
      P = Object.assign(b, x, { prices });
      ['pv', 'st', 'ev', 'tax'].forEach((k) => { P[k] = Object.assign(blank()[k], x[k]); });
      if (!P.ev.growth.length) P.ev.growth = blank().ev.growth;
      P.rec = { id: d.record.id, code: d.record.code, title: d.record.title, siteId: d.record.siteId, at: d.record.at, dirty: false };
      delete P.summary;
      save(); build(); setMode('inv'); window.scrollTo(0, 0);
    } catch (e) { window.alert(e.message); }
  }
  function paintSaved() {
    const el = document.getElementById('fzSaved');
    const v = (x, f) => (x === '' || x === undefined || x === null ? '—' : f(x));
    el.innerHTML = `<div class="card">${records.length ? `<div class="tbl"><table class="fz-list"><thead><tr><th>${esc(tx('No'))}</th><th>${esc(tx('Hesap Adı'))}</th><th>${esc(tx('Fırsat'))}</th><th>${esc(tx('Toplam Yatırım'))}</th><th>${esc(tx('Proje IRR'))}</th><th>${esc(tx('Geri Dönüş'))}</th><th>${esc(tx('Son Güncelleme'))}</th><th></th></tr></thead><tbody>${records.map((x) => `<tr>
      <td class="iv-code">${esc(x.code)}</td><td>${esc(x.title)}</td><td>${esc(x.siteName || '—')}</td><td>${v(x.summary.capex, money)}</td><td>${v(x.summary.irr, pctv)}</td><td>${v(x.summary.payback, yrs)}</td>
      <td>${esc(new Date(x.at).toLocaleDateString(window.LOC || 'tr'))} · ${esc(x.updatedBy)}</td>
      <td><button type="button" class="btn sm" data-fzopen="${esc(x.id)}">${esc(tx('Aç'))}</button>${owner ? ` <button type="button" class="btn ghost sm" data-fzdel="${esc(x.id)}">${esc(tx('Sil'))}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<p class="sub">${esc(tx('Henüz kayıtlı hesap yok.'))}</p>`}</div>`;
  }
  document.getElementById('fzSaved').addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.fzopen) openRecord(t.dataset.fzopen);
    else if (t.dataset.fzdel) {
      const x = records.find((r) => r.id === t.dataset.fzdel);
      if (!x || !window.confirm(tx('{0} silinsin mi? Çöp Kutusu\'nda 30 gün bekler.', x.code))) return;
      try {
        await api('DELETE', x.id);
        if (P.rec.id === x.id) { P.rec = Object.assign(blank().rec, { title: P.rec.title, siteId: P.rec.siteId, dirty: true }); save(); }
        await loadRecords();
      } catch (err) { window.alert(err.message); }
    }
  });

  const paint = () => { document.getElementById('ivOut').innerHTML = resultsHtml(); };
  const paintList = () => { document.getElementById('ivList').innerHTML = listHtml(); };
  function build() {
    root.innerHTML = `<div class="iv-rec" id="ivRec" ${canSave ? '' : 'hidden'}>${recHtml()}</div><div class="iv-bar"><nav class="iv-tabs" id="ivTabs">${tabsHtml()}</nav><div class="iv-opts">${optsHtml()}</div></div><div class="iv"><div class="iv-in">${inputsHtml()}<div class="card iv-g" data-ivsec="list" id="ivList" ${sec === 'list' ? '' : 'hidden'}></div></div><section class="iv-res"><div id="ivOut"></div></section></div>`;
    paint(); paintList();
  }

  root.addEventListener('input', (e) => {
    const el = e.target, d = el.dataset;
    if (d.ivrec) { P.rec[d.ivrec] = el.value; touch(); save(); return; }
    if (d.iv) {
      const [g, k] = d.iv.split('.'), v = el.type === 'checkbox' ? el.checked : el.value === '' ? '' : +el.value;
      if (k) P[g][k] = v; else P[g] = v;
    } else if (d.ivg !== undefined) P.ev.growth[+d.ivg] = el.value === '' ? 0 : +el.value;
    else if (d.ivl) {
      const [i, k] = d.ivl.split('.');
      if (!P.list[i]) P.list[i] = {};
      P.list[i][k] = el.value;
      if (k === 'price' && P.list[i].name) (P.prices || (P.prices = {}))[P.list[i].name] = el.value;
    } else return;
    touch(); save(); paint(); paintTabs();
    if (d.ivl || d.iv === 'uplift') {   // yazarken odak kaybolmasın: yalnızca tutarlar güncellenir
      const total = P.list.reduce((a, x) => a + (+x.qty || 0) * (+x.price || 0), 0), landed = total * (1 + (+P.uplift || 0) / 100);
      P.list.forEach((x, i) => { const c = root.querySelector(`[data-ivsum="${i}"]`); if (c) c.textContent = nf((+x.qty || 0) * (+x.price || 0)); });
      document.getElementById('ivTotal').textContent = tx('Toplam {0}, vergi ve nakliye dahil {1}', money(total), money(landed));
      root.querySelector('[data-ivuse]').dataset.ivuse = Math.round(landed);
    }
  });
  root.addEventListener('change', (e) => { if (e.target.dataset.ivsite !== undefined) useSite(e.target.value); });
  root.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    const d = t.dataset;
    if (d.ivsave !== undefined) saveRecord(d.ivsave === 'copy');
    else if (d.ivtab) {
      sec = d.ivtab; paintTabs();
      root.querySelectorAll('[data-ivsec]').forEach((x) => { x.hidden = x.dataset.ivsec !== sec; });
    } else if (d.ivunit !== undefined) {
      P.list = P.list.filter((x) => x.name || x.qty || x.price);
      const x = P.list.find((y) => y.name === d.ivunit);
      if (x) x.qty = (+x.qty || 0) + 1; else P.list.push(rowFor(d.ivunit, 1));
      touch(); save(); paintList(); paintTabs();
    } else if (d.ivadd !== undefined) { if (!P.list.length) P.list.push({}); P.list.push({}); save(); paintList(); }
    else if (d.ivrm !== undefined) { P.list.splice(+d.ivrm, 1); touch(); save(); paintList(); }
    else if (d.ivuse !== undefined) {
      if (!+d.ivuse) return;
      P.ev.equip = +d.ivuse; touch(); save(); root.querySelector('[data-iv="ev.equip"]').value = P.ev.equip; paint(); root.querySelector('[data-ivtab="ev"]').click(); window.scrollTo(0, 0);
    } else if (d.ivclear !== undefined) {
      if (P.rec.dirty && hasContent() && !window.confirm(tx('Kaydedilmemiş değişiklikler silinecek. Devam edilsin mi?'))) return;
      const prices = P.prices; P = blank(); P.prices = prices; save(); build();
    } else if (d.ivprint !== undefined) window.print();
  });

  const setMode = (m) => {
    m = m === 'share' || m === 'saved' ? m : 'inv';
    if (m === 'saved') loadRecords();
    document.body.dataset.mode = m;
    document.querySelectorAll('[data-fzmode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.fzmode === m)));
    try { localStorage.setItem(MODE_KEY, m === 'saved' ? 'inv' : m); } catch (e) {}
  };
  document.querySelectorAll('[data-fzmode]').forEach((b) => { b.onclick = () => { setMode(b.dataset.fzmode); window.scrollTo(0, 0); }; });
  let m0 = 'inv';
  try { m0 = new URLSearchParams(location.search).get('mode') || localStorage.getItem(MODE_KEY) || 'inv'; } catch (e) {}
  setMode(m0);
  build();
  loadSites();
  const want = new URLSearchParams(location.search).get('fz');
  loadRecords().then(() => { if (want && canSave) openRecord(want); });
})();
