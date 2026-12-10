// Çöp Kutusu: silinen kayıt önce buraya kopyalanır, sonra asıl tablosundan silinir (mevcut sorgular değişmez).
// Dosyanın kendisi (Blob) süre dolana kadar silinmez. 30 gün sonra kalıcı olarak temizlenir. Geri alma yalnızca sahip hesapta.
// Kopyalanamazsa silme de yapılmaz: trashPut hata fırlatır, çağıran taraf asıl DELETE'e geçmez.
import { _deps as _files, DEFAULT_FOLDERS } from './files.js';

export const TRASH_DAYS = 30;
export const _deps = { del: (p) => _files.del(p) };

let _ready = null;
export function ensureTrash(s) {
  if (_ready) return _ready;
  _ready = (async () => {
    await s`CREATE TABLE IF NOT EXISTS trash (
      id bigserial PRIMARY KEY,
      kind text NOT NULL,
      title text NOT NULL DEFAULT '',
      context text NOT NULL DEFAULT '',
      payload jsonb NOT NULL,
      deleted_by text NOT NULL DEFAULT '',
      deleted_at timestamptz NOT NULL DEFAULT now()
    )`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}
export function _reset() { _ready = null; }

// Satırlar `SELECT to_jsonb(t) AS r FROM tablo t …` sonucudur.
export const rowsOf = (res) => (res || []).map((x) => x.r);

export async function trashPut(s, { kind, title, context = '', tables, by }) {
  await ensureTrash(s);
  await s`INSERT INTO trash (kind, title, context, payload, deleted_by)
    VALUES (${kind}, ${String(title || '').slice(0, 200)}, ${String(context || '').slice(0, 200)}, ${JSON.stringify({ tables })}::jsonb, ${by})`;
  try { await purgeExpired(s); } catch { /* temizlik sonraki sefere kalır */ }
}

const pathsOf = (payload) => ['site_files', 'shipment_files', 'contract_files', 'quote_files', 'desk_files', 'depot_files'].flatMap((t) => ((payload && payload.tables && payload.tables[t]) || []).map((r) => r.pathname).filter(Boolean));

// Süresi dolanlar: önce dosyalar depodan, sonra çöp kaydı silinir. Depodan silinemezse kayıt kalır, sonra yeniden denenir.
export async function purgeExpired(s) {
  await ensureTrash(s);
  const old = await s`SELECT id, payload FROM trash WHERE deleted_at < now() - make_interval(days => ${TRASH_DAYS}) ORDER BY id LIMIT 20`;
  for (const row of old) {
    const paths = pathsOf(row.payload);
    if (paths.length) { try { await _deps.del(paths); } catch { continue; } }
    await s`DELETE FROM trash WHERE id = ${row.id}`;
  }
}

export async function trashList(s) {
  await purgeExpired(s);
  const rows = await s`SELECT t.id, t.kind, t.title, t.context, t.deleted_by, t.deleted_at, NULLIF(u.name, '') AS deleted_by_name
    FROM trash t LEFT JOIN users u ON u.email = t.deleted_by ORDER BY t.id DESC LIMIT 500`;
  return rows.map((r) => ({ id: String(r.id), kind: r.kind, title: r.title, context: r.context, deletedBy: r.deleted_by_name || r.deleted_by, deletedAt: r.deleted_at,
    daysLeft: Math.max(0, TRASH_DAYS - Math.floor((Date.now() - new Date(r.deleted_at).getTime()) / 864e5)) }));
}

class TrashError extends Error { constructor(m, status = 409) { super(m); this.status = status; } }

// Geri alma. Üst kayıt (proje / sevkiyat) önce eklenir; alt kaydın üstü yoksa reddedilir. Başarısız olursa çöp kaydı durur.
export async function trashRestore(s, id) {
  await ensureTrash(s);
  const found = await s`SELECT * FROM trash WHERE id = ${id}::bigint`;
  if (!found.length) throw new TrashError('Kayıt çöp kutusunda bulunamadı', 404);
  const item = found[0], t = (item.payload && item.payload.tables) || {};
  const j = (name) => JSON.stringify(t[name] || []);
  const has = (name) => Array.isArray(t[name]) && t[name].length > 0;

  if (has('sites')) {
    await s`INSERT INTO sites SELECT * FROM jsonb_populate_recordset(NULL::sites, ${j('sites')}::jsonb) ON CONFLICT DO NOTHING`;
    const ok = await s`SELECT 1 FROM sites WHERE id = ${t.sites[0].id}`;
    if (!ok.length) throw new TrashError('Proje geri alınamadı: aynı proje kodu başka bir projede kullanılıyor');
  }
  // Proje görevi: projesi yoksa geri alınamaz (görev projeye bağlı görünür).
  if (has('site_tasks')) {
    const ok = await s`SELECT 1 FROM sites WHERE id = ${t.site_tasks[0].site_id}`;
    if (!ok.length) throw new TrashError('Bağlı olduğu proje silinmiş; önce projeyi geri alın');
    await s`INSERT INTO site_tasks SELECT * FROM jsonb_populate_recordset(NULL::site_tasks, ${j('site_tasks')}::jsonb) ON CONFLICT DO NOTHING`;
  }
  if (has('contracts')) await s`INSERT INTO contracts SELECT * FROM jsonb_populate_recordset(NULL::contracts, ${j('contracts')}::jsonb) ON CONFLICT DO NOTHING`;
  for (const cid of [...new Set((t.contract_files || []).map((r) => r.contract_id))]) {
    const ok = await s`SELECT 1 FROM contracts WHERE id = ${cid}`;
    if (!ok.length) throw new TrashError('Bağlı olduğu sözleşme silinmiş; önce sözleşmeyi geri alın');
  }
  if (has('contract_events')) await s`INSERT INTO contract_events SELECT * FROM jsonb_populate_recordset(NULL::contract_events, ${j('contract_events')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('contract_files')) await s`INSERT INTO contract_files SELECT * FROM jsonb_populate_recordset(NULL::contract_files, ${j('contract_files')}::jsonb) ON CONFLICT DO NOTHING`;
  // Teklif: önce teklif; revizyon ve belgenin teklifi yoksa geri alma reddedilir.
  if (has('quotes')) await s`INSERT INTO quotes SELECT * FROM jsonb_populate_recordset(NULL::quotes, ${j('quotes')}::jsonb) ON CONFLICT DO NOTHING`;
  for (const qid of [...new Set(['quote_revisions', 'quote_files'].flatMap((n) => (t[n] || []).map((r) => r.quote_id)))]) {
    const ok = await s`SELECT 1 FROM quotes WHERE id = ${qid}`;
    if (!ok.length) throw new TrashError('Bağlı olduğu teklif silinmiş; önce teklifi geri alın');
  }
  if (has('quote_revisions')) await s`INSERT INTO quote_revisions SELECT * FROM jsonb_populate_recordset(NULL::quote_revisions, ${j('quote_revisions')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('quote_events')) await s`INSERT INTO quote_events SELECT * FROM jsonb_populate_recordset(NULL::quote_events, ${j('quote_events')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('quote_files')) await s`INSERT INTO quote_files SELECT * FROM jsonb_populate_recordset(NULL::quote_files, ${j('quote_files')}::jsonb) ON CONFLICT DO NOTHING`;
  // Talep: önce talep; dosyanın talebi yoksa geri alma reddedilir.
  if (has('desk_requests')) await s`INSERT INTO desk_requests SELECT * FROM jsonb_populate_recordset(NULL::desk_requests, ${j('desk_requests')}::jsonb) ON CONFLICT DO NOTHING`;
  for (const rid of [...new Set((t.desk_files || []).map((r) => r.req_id))]) {
    const ok = await s`SELECT 1 FROM desk_requests WHERE id = ${String(rid)}::bigint`;
    if (!ok.length) throw new TrashError('Bağlı olduğu talep silinmiş; önce talebi geri alın');
  }
  if (has('desk_files')) await s`INSERT INTO desk_files SELECT * FROM jsonb_populate_recordset(NULL::desk_files, ${j('desk_files')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('feasibility')) await s`INSERT INTO feasibility SELECT * FROM jsonb_populate_recordset(NULL::feasibility, ${j('feasibility')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('work_topics')) await s`INSERT INTO work_topics SELECT * FROM jsonb_populate_recordset(NULL::work_topics, ${j('work_topics')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('work_items')) await s`INSERT INTO work_items SELECT * FROM jsonb_populate_recordset(NULL::work_items, ${j('work_items')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('work_notes')) await s`INSERT INTO work_notes SELECT * FROM jsonb_populate_recordset(NULL::work_notes, ${j('work_notes')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('weekly_entries')) await s`INSERT INTO weekly_entries SELECT * FROM jsonb_populate_recordset(NULL::weekly_entries, ${j('weekly_entries')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('weekly_reports')) await s`INSERT INTO weekly_reports SELECT * FROM jsonb_populate_recordset(NULL::weekly_reports, ${j('weekly_reports')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('prospects')) await s`INSERT INTO prospects SELECT * FROM jsonb_populate_recordset(NULL::prospects, ${j('prospects')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('shipments')) await s`INSERT INTO shipments SELECT * FROM jsonb_populate_recordset(NULL::shipments, ${j('shipments')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('depot_moves')) await s`INSERT INTO depot_moves SELECT * FROM jsonb_populate_recordset(NULL::depot_moves, ${j('depot_moves')}::jsonb) ON CONFLICT DO NOTHING`;

  for (const sid of [...new Set(['site_files', 'site_notes', 'site_folders'].flatMap((n) => (t[n] || []).map((r) => r.site_id)))]) {
    const ok = await s`SELECT 1 FROM sites WHERE id = ${sid}`;
    // Grup notu birden çok projeye yazılmıştır: bazıları silinmiş olsa da kalanlara geri döner.
    if (!ok.length && !(item.kind === 'note' && (t.site_notes || []).length > 1)) throw new TrashError('Bağlı olduğu proje silinmiş; önce projeyi geri alın');
  }
  for (const sid of [...new Set((t.shipment_files || []).map((r) => r.ship_id))]) {
    const ok = await s`SELECT 1 FROM shipments WHERE id = ${sid}`;
    if (!ok.length) throw new TrashError('Bağlı olduğu sevkiyat silinmiş; önce sevkiyatı geri alın');
  }

  for (const mid of [...new Set((t.depot_files || []).map((r) => r.move_id))]) {
    const ok = await s`SELECT 1 FROM depot_moves WHERE id = ${mid}`;
    if (!ok.length) throw new TrashError('Bağlı olduğu sevk kaydı silinmiş; önce sevk kaydını geri alın');
  }

  if (has('depot_files')) await s`INSERT INTO depot_files SELECT * FROM jsonb_populate_recordset(NULL::depot_files, ${j('depot_files')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('site_folders')) await s`INSERT INTO site_folders SELECT * FROM jsonb_populate_recordset(NULL::site_folders, ${j('site_folders')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('site_files')) {
    await s`INSERT INTO site_files SELECT * FROM jsonb_populate_recordset(NULL::site_files, ${j('site_files')}::jsonb) ON CONFLICT DO NOTHING`;
    // Özel klasör bu arada kaldırılmış olabilir: dosya görünsün diye klasör kaydı yeniden eklenir (varsayılan klasörlerde etkisizdir).
    for (const f of t.site_files.filter((x) => !DEFAULT_FOLDERS.includes(x.folder))) await s`INSERT INTO site_folders (site_id, name, created_by) VALUES (${f.site_id}, ${f.folder}, ${item.deleted_by}) ON CONFLICT DO NOTHING`;
  }
  if (has('shipment_files')) await s`INSERT INTO shipment_files SELECT * FROM jsonb_populate_recordset(NULL::shipment_files, ${j('shipment_files')}::jsonb) ON CONFLICT DO NOTHING`;
  if (has('site_notes')) await s`INSERT INTO site_notes SELECT n.* FROM jsonb_populate_recordset(NULL::site_notes, ${j('site_notes')}::jsonb) n WHERE EXISTS (SELECT 1 FROM sites st WHERE st.id = n.site_id) ON CONFLICT DO NOTHING`;

  await s`DELETE FROM trash WHERE id = ${id}::bigint`;
  return { kind: item.kind, title: item.title, tables: t };
}
