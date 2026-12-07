// Masam (görev uygulaması) için SALT OKUNUR özet: sahip hesaba atanmış açık görevler. /api/tasks?masam üzerinden çalışır
// (Hobby planda işlev sayısı sınırlı). İş Takibi'ndeki "Bana Atananlar" paneliyle aynı kural: bitmemiş Genel Konular görevi
// (col <> 'bitti') ve projesi duran, tamamlanmamış proje görevi; sorumluları arasında sahip hesap olanlar.
// Yalnızca listede görünen alanlar döner (ad, kaynak, durum, termin, tarih); bu uçtan hiçbir şey yazılamaz.
// Kimlik: Authorization: Bearer <anahtar>. Anahtarın kendisi burada durmaz, yalnızca SHA-256 özeti durur (256 bit rastgele
// anahtar, özetten geri çıkarılamaz). Anahtarı değiştirmek için yeni anahtarın özetini buraya yaz.
import { createHash, timingSafeEqual } from 'node:crypto';
import { isOwner } from './users.js';
import { sql } from './db.js';
import { ensureWork, WORK_COLS } from './work.js';

const KEY_HASH = '8fe001d719f5f9da732e2331c692bfd7c6926ce26345601552ac26006079c253';

function allowed(req) {
  const key = String(req.headers.authorization || '').replace(/^Bearer /, '');
  return timingSafeEqual(createHash('sha256').update(key).digest(), Buffer.from(KEY_HASH, 'hex'));
}
const mine = (v) => String(v || '').split(',').some((e) => isOwner(e.trim()));

// ensureTasks: site_tasks tablosunu kuran işlev (api/tasks.js). Anahtar doğrulanmadan veritabanına dokunulmaz.
export async function handleMasam(req, res, ensureTasks) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Yalnızca okuma' });
  if (!allowed(req)) return res.status(401).json({ error: 'Yetkisiz' });
  if (!process.env.DATABASE_URL) return res.status(503).json({ error: 'Veritabanı gerekli' });
  await ensureTasks();
  const s = sql();
  await ensureWork(s);
  const konu = await s`SELECT w.id, w.title, w.col, w.owner, to_char(w.due, 'YYYY-MM-DD') AS due, w.created_at, t.name AS topic
      FROM work_items w LEFT JOIN work_topics t ON t.id = w.topic_id WHERE w.col <> 'bitti' AND w.owner <> '' ORDER BY w.id DESC`;
  const proje = await s`SELECT t.id, t.title, t.assignee, to_char(t.due, 'YYYY-MM-DD') AS due, t.created_at, st.data->>'name' AS site
      FROM site_tasks t JOIN sites st ON st.id = t.site_id WHERE NOT t.done AND t.assignee <> '' ORDER BY t.id DESC`;
  const items = [
    ...konu.filter((r) => mine(r.owner)).map((r) => ({
      id: 'konu-' + r.id, code: '', title: String(r.title || '').slice(0, 500), status: r.col, statusLabel: WORK_COLS[r.col] || r.col,
      source: r.topic || 'Konusuz', due: r.due || '', createdAt: r.created_at,
    })),
    ...proje.filter((r) => mine(r.assignee)).map((r) => ({
      id: 'proje-' + r.id, code: '', title: String(r.title || 'Başlıksız Görev').slice(0, 500), status: 'yap', statusLabel: 'Proje Görevi',
      source: r.site || '', due: r.due || '', createdAt: r.created_at,
    })),
  ];
  return res.status(200).json({ items });
}
