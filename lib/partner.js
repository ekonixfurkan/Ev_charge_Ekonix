// Referans Ortağı (dış kurum) görünümü: yalnızca kendi referansıyla gelen projeler ve yalnızca aşağıda TEK TEK sayılan alanlar.
// Kullanıcının kararı (01.12.2026): ortak proje detayını, o projenin bütün "Şirket İçi Bilgilendirme" notlarını (salt okunur) ve
// yalnızca "Saha Fotoğrafları" klasöründeki fotoğraf/videoları görür. PARA, ORAN ve SKOR görmez.
// KURAL: finans, maliyet, tarife, kira, ücret, kur, gelir paylaşımı, finansman, skor, sözleşme süresi, telefon, diğer klasörler,
// teklif/sözleşme kayıtları bu listeye EKLENMEZ. Projeye yeni alan eklenince ortak kendiliğinden görmez; burada ayrıca yazılır.
// (Serbest metin alanlarının ve notların İÇİNE yazılan rakamlar süzülemez.)
const STAGE = { '01': 'Proje Önerisi', '02': 'Ön Değerlendirme', '03': 'Fizibilite', '04': 'StarCharge Değerlendirmesi', '05': 'Sözleşme Süreci', '06': 'Sözleşme İmzalandı', '07': 'Proje Geliştirme ve İzinler', '08': 'Kurulum', '09': 'Devreye Alma', '10': 'İşletme' };
const STATUS = { active: 'Aktif', hold: 'Beklemede', live: 'Kuruldu', ddfailed: 'Uygun Değil', lost: 'Kaybedildi', cancelled: 'İptal' };
const TYPE = { Hotel: 'Otel', Hospital: 'Hastane', Mall: 'AVM', Office: 'Ofis', 'Industry Zone': 'Sanayi Sitesi', Residence: 'Konut', 'Commercial Center': 'Ticari Merkez', 'Car Inspection Center': 'Araç Muayene İstasyonu', Carpark: 'Otopark', 'High School': 'Lise', University: 'Üniversite', 'Gym & Restaurant': 'Spor Salonu ve Restoran', 'Fuel Station': 'Akaryakıt İstasyonu', 'Logistics Center': 'Lojistik Merkezi', Other: 'Diğer' };
const CHK = {
  scope: { ev: 'EV şarj', pv: 'PV', bess: 'BESS', pvbessev: 'PV-BESS-EV', other: 'Diğer' },
  access: { road: 'Ana yoldan görünür', turn: 'Kolay giriş', restricted: 'Kısıtlı giriş' },
  pave: { concrete: 'Beton', asphalt: 'Asfalt', pavers: 'Kilitli taş', soil: 'Toprak / yeşil alan', roof: 'Çatı / kanopi' },
  lay: { trench: 'Kanal (hendek)', tray: 'Kablo tavası', duct: 'Boru', wall: 'Duvar' },
  pvpot: { carport: 'Otopark kanopisi', roof: 'Çatı', retrofit: 'Mevcut yapıya ek', na: 'Uygun değil' },
  exist: { light: 'Aydınlatma', cctv: 'CCTV', fire: 'Yangın ekipmanı', sec: 'Güvenlik personeli' },
};
const SEL = {
  parkType: { closed: 'Kapalı', open: 'Açık', mixed: 'Açık-Kapalı' },
  roadCross: { street: 'Sokak', main: 'Anayol', onsite: 'Saha İçi Yol' },
  trafoInvest: { y: 'Evet', n: 'Hayır' },
  connType: { AG: 'AG', OG: 'OG', 'OG-AG': 'OG-AG' },
  bess: { req: 'Gerekli', opt: 'Opsiyonel', na: 'Uygulanamaz' },
};
export const PHOTO_FOLDER = 'Saha Fotoğrafları';
const MEDIA = /\.(jpe?g|png|mp4|mov|m4v|webm)$/i;
const VIDEO = /\.(mp4|mov|m4v|webm)$/i;

export const refKey = (v) => String(v || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr-TR');
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const own = (map, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(map, k) ? map[k] : '');
const many = (map, v) => (Array.isArray(v) ? v.map((k) => own(map, k)).filter(Boolean).join(', ') : '');
const stageText = (k) => (own(STAGE, k) ? `${k} ${STAGE[k]}` : '');

function power(units) {
  const t = { dcUnits: 0, acUnits: 0, dcKw: 0, acKw: 0, sockets: 0, kw: 0 };
  for (const u of Array.isArray(units) ? units : []) {
    if (u?.kind === 'CAB') continue;
    const q = Number(u?.qty) || 0;
    const kw = q * (Number(u?.kw) || 0);
    if (u?.kind === 'DC') { t.dcUnits += q; t.dcKw += kw; } else { t.acUnits += q; t.acKw += kw; }
    t.sockets += q * (Number(u?.sockets) || 0);
    t.kw += kw;
  }
  return t;
}

// Kayıttan yeni bir nesne kurulur (kayıt kopyalanıp alan silinmez): sayılmayan hiçbir şey dışarı çıkamaz.
export function partnerProject(d) {
  return {
    id: str(d?.id, 80), code: str(d?.code, 40), name: str(d?.name), city: str(d?.city, 60), district: str(d?.district, 60),
    type: own(TYPE, d?.type) || 'Diğer', stage: stageText(d?.stage), status: own(STATUS, d?.status),
    recordDate: str(d?.recordDate, 10), updatedAt: str(d?.updatedAt, 30),
    group: str(d?.group, 60).trim(),   // proje grubu başlığı (kullanıcı isteği: ortak listede de gruplansın)
    ...power(d?.units),
  };
}

// Alan: [etiket, değer, tür]  tür: '' | 'wide' | 'date' | 'link' | 'area'
function sections(d) {
  const v = d?.survey || {};
  const gps = str(v.gps, 600);
  const i = Object.keys(STAGE).sort().indexOf(d?.stage);
  const next = i >= 0 ? stageText(Object.keys(STAGE).sort()[i + 1]) || 'Süreç tamamlandı' : '';
  return {
    info: [
      { title: 'Proje Bilgileri', fields: [['Proje adı', str(d?.name)], ['Proje kodu', str(d?.code, 40)], ['İletişim kişisi', str(d?.contact)], ['Saha tipi', own(TYPE, d?.type) || 'Diğer'], ['Şirket', str(d?.contactCompany)], ['İl', str(d?.city, 60)], ['İlçe', str(d?.district, 60)], ['Adres', str(d?.address, 500), 'wide'], ['Kayıt tarihi', str(d?.recordDate, 10), 'date']] },
      { title: 'Takip ve Durum', fields: [['Aşama', stageText(d?.stage)], ['Durum', own(STATUS, d?.status)], ['Sorumlu', str(v.lead)], ['Sıradaki iş', next], ['Sıradaki iş tarihi', str(d?.nextActionDate, 10), 'date'], ['Referans', str(v.partner)], ['Son durum', str(d?.statusTr, 2000), 'wide'], ['Engel', str(d?.blockerTr || d?.blocker, 2000), 'wide']] },
      { title: 'Genel Notlar', full: true, fields: [['', str(d?.notes, 8000), 'area']] },
    ],
    units: [{ title: 'Şebeke', fields: [['Şebeke notu (trafo, dağıtım şirketi)', str(d?.gridNote, 1000), 'wide']] }],
    infra: [
      { title: 'Keşif Bilgileri', fields: [['Keşif tarihi', str(v.date, 10), 'date'], ['Keşif Yapan Firma-Kişi İsmi', str(v.biz)], ['GPS / harita bağlantısı', gps, /^https?:\/\//i.test(gps) ? 'link' : 'wide'], ['Ana kapsam', many(CHK.scope, v.scope), 'wide']] },
      { title: 'Otopark Bilgileri', fields: [['Park yeri, toplam', str(v.parkTotal, 20)], ['Park yeri, ayrılmış', str(v.parkDed, 20)], ['Park yeri, ortak', str(v.parkShared, 20)], ['Otopark türü', own(SEL.parkType, v.parkType)]] },
      { title: 'Yol Bilgileri', fields: [['Yol geçişi var mı?', own(SEL.roadCross, v.roadCross)], ['Yol geçişi detayı', str(v.roadNote, 1000)], ['Erişim ve yol durumu', many(CHK.access, v.access), 'wide']] },
      { title: 'Saha Koşulları ve Teknik Yapılabilirlik', fields: [['Trafo yatırımı gerekiyor mu?', own(SEL.trafoInvest, v.trafoInvest)], ['Bağlantı şekli', own(SEL.connType, v.connType)], ['Trafo gücü (kVA)', Number(d?.gridKva) ? str(d.gridKva, 20) : ''], ['Kullanılabilir güç (kW/kVA)', str(v.availKw, 20)], ['Gerilim (V)', str(v.voltage, 20)], ['Bağlantı noktası yeri', str(v.connPoint, 500)], ['BESS', own(SEL.bess, v.bess)], ['Zemin / inşaat işleri', many(CHK.pave, v.pave), 'wide'], ['Kablo döşeme', many(CHK.lay, v.lay), 'wide'], ['İstasyona kablo mesafesi (m)', str(v.cableM, 20)], ['PV potansiyeli', many(CHK.pvpot, v.pvpot), 'wide'], ['Mevcut güvenlik', many(CHK.exist, v.exist), 'wide'], ['Ek notlar', str(v.supp, 4000), 'area']] },
    ],
  };
}
const unitRows = (units) => (Array.isArray(units) ? units : []).map((u) => ({
  kind: u?.kind === 'DC' ? 'DC' : u?.kind === 'CAB' ? 'Dağıtım Kabini' : 'AC',
  kw: Number(u?.kw) || 0, sockets: Number(u?.sockets) || 0, qty: Number(u?.qty) || 0, model: str(u?.model),
}));

// ref boşsa hiçbir proje dönmez. Eşleşme tam addır (büyük/küçük harf ve fazla boşluk yok sayılır); benzer adlar sayılmaz.
export async function partnerProjects(s, ref) {
  const key = refKey(ref);
  if (!key) return [];
  const rows = await s`SELECT data FROM sites`;
  return rows.map((r) => r.data).filter((d) => refKey(d?.survey?.partner) === key).map(partnerProject)
    .sort((a, b) => String(a.code).localeCompare(String(b.code), 'tr', { numeric: true }));
}

// Kimlikle gelen her istek yeniden denetlenir: proje bu referansa ait değilse "yok" sayılır.
async function ownedSite(s, ref, id) {
  const key = refKey(ref);
  if (!key || typeof id !== 'string' || !id) return null;
  const r = await s`SELECT data FROM sites WHERE id = ${id}`;
  return r[0] && refKey(r[0].data?.survey?.partner) === key ? r[0].data : null;
}
const orEmpty = async (q) => { try { return await q; } catch (e) { if (e?.code === '42P01' || /does not exist/.test(String(e?.message))) return []; throw e; } };   // tablo henüz oluşmamışsa

export async function partnerDetail(s, ref, id, { noNotes = false } = {}) {
  const d = await ownedSite(s, ref, id);
  if (!d) return null;
  // Notlar: yazar adı, tarih ve metin. E-posta, grup adı ve iç kimlikler gönderilmez.
  const notes = noNotes ? [] : await orEmpty(s`SELECT n.body, n.created_at, NULLIF(u.name, '') AS name FROM site_notes n LEFT JOIN users u ON u.email = n.author WHERE n.site_id = ${id} ORDER BY n.id`);
  const files = await orEmpty(s`SELECT id, name, uploaded_at FROM site_files WHERE site_id = ${id} AND folder = ${PHOTO_FOLDER} ORDER BY id DESC`);
  return {
    project: partnerProject({ ...d, id }), sections: sections(d), units: unitRows(d.units),
    notesOff: noNotes,
    notes: notes.map((n) => ({ by: n.name || 'Ekonix', at: n.created_at, text: n.body })),
    photos: files.filter((f) => MEDIA.test(f.name)).map((f) => ({ id: String(f.id), name: f.name, video: VIDEO.test(f.name), at: f.uploaded_at })),
  };
}

// Fotoğraf indirme izni: dosya ortağın bir projesine ait, "Saha Fotoğrafları" klasöründe ve görsel/video olmalı.
export async function partnerPhoto(s, ref, fileId) {
  if (!/^\d{1,15}$/.test(String(fileId))) return null;
  const r = await orEmpty(s`SELECT site_id, folder, name, mime, pathname FROM site_files WHERE id = ${String(fileId)}::bigint`);
  const f = r[0];
  if (!f || f.folder !== PHOTO_FOLDER || !MEDIA.test(f.name)) return null;
  return (await ownedSite(s, ref, f.site_id)) ? f : null;
}
