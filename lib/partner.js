// Referans Ortağı (dış kurum) görünümü: yalnızca kendi referansıyla gelen projeler ve yalnızca aşağıda TEK TEK sayılan alanlar.
// KURAL: bu listeye finans, maliyet, gelir paylaşımı, skor, not, kişi/telefon, dosya ya da iç takip bilgisi EKLENMEZ.
// Projeye yeni bir alan eklenince ortak kendiliğinden görmez; görmesi isteniyorsa burada ayrıca yazılmalıdır.
const STAGE = { '01': 'Proje Önerisi', '02': 'Ön Değerlendirme', '03': 'Fizibilite', '04': 'StarCharge Değerlendirmesi', '05': 'Sözleşme Süreci', '06': 'Sözleşme İmzalandı', '07': 'Proje Geliştirme ve İzinler', '08': 'Kurulum', '09': 'Devreye Alma', '10': 'İşletme' };
const STATUS = { active: 'Aktif', hold: 'Beklemede', live: 'Kuruldu', ddfailed: 'Uygun Değil', lost: 'Kaybedildi', cancelled: 'İptal' };
const TYPE = { Hotel: 'Otel', Hospital: 'Hastane', Mall: 'AVM', Office: 'Ofis', 'Industry Zone': 'Sanayi Sitesi', Residence: 'Konut', 'Commercial Center': 'Ticari Merkez', 'Car Inspection Center': 'Araç Muayene İstasyonu', Carpark: 'Otopark', 'High School': 'Lise', University: 'Üniversite', 'Gym & Restaurant': 'Spor Salonu ve Restoran', 'Fuel Station': 'Akaryakıt İstasyonu', 'Logistics Center': 'Lojistik Merkezi', Other: 'Diğer' };

export const refKey = (v) => String(v || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr-TR');
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');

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
  const stage = Object.prototype.hasOwnProperty.call(STAGE, d?.stage) ? d.stage : '';
  return {
    code: str(d?.code, 40), name: str(d?.name), city: str(d?.city, 60), district: str(d?.district, 60),
    type: TYPE[d?.type] || 'Diğer',
    stage: stage ? `${stage} ${STAGE[stage]}` : '',
    status: STATUS[d?.status] || '',
    recordDate: str(d?.recordDate, 10), updatedAt: str(d?.updatedAt, 30),
    ...power(d?.units),
  };
}

// ref boşsa hiçbir proje dönmez. Eşleşme tam addır (büyük/küçük harf ve fazla boşluk yok sayılır); benzer adlar sayılmaz.
export async function partnerProjects(s, ref) {
  const key = refKey(ref);
  if (!key) return [];
  const rows = await s`SELECT data FROM sites`;
  return rows.map((r) => r.data).filter((d) => refKey(d?.survey?.partner) === key).map(partnerProject)
    .sort((a, b) => String(a.code).localeCompare(String(b.code), 'tr', { numeric: true }));
}
