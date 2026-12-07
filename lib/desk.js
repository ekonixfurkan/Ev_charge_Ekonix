// Talepler: gelen istekleri (yazı, video, ses, fotoğraf) tek ekranda takip eder. /api/files üzerinden çalışır
// (Hobby planda işlev sayısı sınırlı). Sahip talep girer, değiştirir ve siler; giriş yapan diğer herkes salt okunur görür.
// Kısıtlı rol görmez (okuma dahil); Referans Ortağı requireAuth'ta zaten kapalıdır.
// GET ?desk=list · GET ?desk=report · GET ?desk=ID · POST ?desk=new · PUT ?desk=ID · DELETE ?desk=ID (Çöp Kutusu)
// PUT ?deskfile=ID {transcript} · DELETE ?deskfile=ID (Çöp Kutusu) · belge kaydı: POST {action:'deskfile', desk, kind, name, pathname}
// İndirme/oynatma: ?download=ID&desk=1[&inline=1]. Dosya yolu dosya adından türetilmez (Türkçe karakter sorunu olmasın); özgün ad yalnızca `name` sütunundadır.
// Numara EKOTLP-0001: kimlikten gelir, geri gitmez.
import { readJson } from './db.js';
import { logActivity } from './activity.js';
import { trashPut, rowsOf } from './trash.js';
import { _deps, extOf, cleanName } from './files.js';

export const DESK_STATUS = { bekliyor: 'Bekliyor', yapiliyor: 'Yapılıyor', onay: 'Onay Bekleniyor', donus: 'Dönüş Bekleniyor', yapildi: 'Yapıldı', askida: 'Askıda', arsiv: 'Arşiv' };
export const deskCode = (n) => 'EKOTLP-' + String(n).padStart(4, '0');
export const DESK_MAX = 300 * 1024 * 1024;

// Talep dosyası: resim, video, ses, PDF, Word, Excel. Uzantı -> içerik türü.
export const DESK_TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic',
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', weba: 'audio/webm', amr: 'audio/amr',
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', txt: 'text/plain',
};
export const isDeskName = (n) => Object.prototype.hasOwnProperty.call(DESK_TYPES, extOf(n));

let _ready = null;
export function ensureDesk(s) {
  if (_ready) return _ready;
  _ready = (async () => {
    await s`CREATE TABLE IF NOT EXISTS desk_requests (
      id bigserial PRIMARY KEY,
      msg text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'bekliyor' CHECK (status IN ('bekliyor','yapiliyor','onay','donus','yapildi','askida','arsiv')),
      done_note text NOT NULL DEFAULT '',
      created_by text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      done_at timestamptz,
      updated_by text NOT NULL DEFAULT '',
      updated_at timestamptz NOT NULL DEFAULT now()
    )`;
    await s`CREATE TABLE IF NOT EXISTS desk_files (
      id bigserial PRIMARY KEY,
      req_id bigint NOT NULL REFERENCES desk_requests(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('in','out')),
      name text NOT NULL,
      size bigint NOT NULL DEFAULT 0,
      mime text NOT NULL DEFAULT '',
      pathname text NOT NULL UNIQUE,
      transcript text NOT NULL DEFAULT '',
      uploaded_by text NOT NULL DEFAULT '',
      uploaded_at timestamptz NOT NULL DEFAULT now()
    )`;
    await s`CREATE INDEX IF NOT EXISTS desk_files_req_ix ON desk_files (req_id, id)`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}
export function _reset() { _ready = null; }

const multi = (v, max) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '');
const out = (res, code, body) => { res.status(code).json(body); return true; };
const ownerOnly = (res) => out(res, 403, { error: 'Bu işlem yalnızca sahip hesaba açıktır' });
const log = (user, action, r, summary, changes = null) => logActivity({ actor: user.email, action, entity: 'talep', entityId: String(r.id), entityName: deskCode(r.id), summary, changes });

export const deskExists = async (s, id) => { await ensureDesk(s); return /^\d+$/.test(String(id)) && (await s`SELECT 1 FROM desk_requests WHERE id = ${String(id)}::bigint`).length > 0; };
export async function deskFileRow(s, id) {
  await ensureDesk(s);
  const r = await s`SELECT name, mime, pathname FROM desk_files WHERE id = ${id}::bigint`;
  return r[0] || null;
}

const fileShape = (r) => ({ id: String(r.id), kind: r.kind, name: r.name, size: Number(r.size), mime: r.mime, transcript: r.transcript, uploadedBy: r.uploaded_by_name || r.uploaded_by, uploadedAt: r.uploaded_at });
const reqShape = (r) => ({ id: String(r.id), code: deskCode(r.id), msg: r.msg, note: r.done_note, status: r.status, createdAt: r.created_at, doneAt: r.done_at, createdBy: r.created_by_name || r.created_by });

export async function handleDeskQuery(req, res, user, s, q) {
  if (q.download !== undefined) return false; // indirme /api/files'ın indirme koluna aittir
  if (q.desk === undefined && q.deskfile === undefined) return false;
  if (user.role === 'restricted') return out(res, 403, { error: 'Bu hesabın bu bölüme erişimi yok' });
  await ensureDesk(s);
  const base = { me: user.email, owner: Boolean(user.owner) };

  if (q.desk !== undefined) {
    const key = String(q.desk);

    if (req.method === 'GET' && key === 'list') {
      const rows = await s`SELECT r.id, r.msg, r.status, r.done_note, r.created_at, r.done_at,
        (SELECT count(*)::int FROM desk_files f WHERE f.req_id = r.id AND f.kind = 'in') AS n_in,
        (SELECT count(*)::int FROM desk_files f WHERE f.req_id = r.id AND f.kind = 'out') AS n_out,
        (SELECT f.name FROM desk_files f WHERE f.req_id = r.id ORDER BY f.id LIMIT 1) AS first_name,
        (SELECT f.transcript FROM desk_files f WHERE f.req_id = r.id AND f.transcript <> '' ORDER BY f.id LIMIT 1) AS first_tr,
        (SELECT left(string_agg(f.transcript || ' ' || f.name, ' '), 3000) FROM desk_files f WHERE f.req_id = r.id) AS hay
        FROM desk_requests r ORDER BY r.id DESC`;
      return out(res, 200, { ...base, requests: rows.map((r) => ({ id: String(r.id), code: deskCode(r.id), msg: r.msg, note: r.done_note, status: r.status, createdAt: r.created_at, doneAt: r.done_at, nIn: r.n_in, nOut: r.n_out, firstName: r.first_name || '', firstTr: r.first_tr || '', hay: r.hay || '' })) });
    }

    if (req.method === 'GET' && key === 'report') {
      const rows = await s`SELECT id, msg, status, done_note, created_at, done_at FROM desk_requests WHERE status = 'yapildi' ORDER BY id`;
      const files = await s`SELECT req_id, kind, name FROM desk_files WHERE req_id IN (SELECT id FROM desk_requests WHERE status = 'yapildi') ORDER BY id`;
      return out(res, 200, { requests: rows.map((r) => ({ ...reqShape({ ...r, created_by: '' }), files: files.filter((f) => String(f.req_id) === String(r.id)).map((f) => ({ kind: f.kind, name: f.name })) })) });
    }

    if (req.method === 'POST' && key === 'new') {
      if (!user.owner) return ownerOnly(res);
      const b = (await readJson(req)) || {};
      const msg = multi(b.msg, 20000);
      const hasFiles = b.files === true || b.files === 1;   // dosyalar arkadan yüklenecek; mesaj boş olabilir
      if (!msg && !hasFiles) return out(res, 400, { error: 'Mesaj yazın ya da dosya ekleyin' });
      const r = (await s`INSERT INTO desk_requests (msg, created_by, updated_by) VALUES (${msg}, ${user.email}, ${user.email}) RETURNING id, msg, status, done_note, created_at, done_at, created_by`)[0];
      await log(user, 'olustur', r, 'Talep açıldı');
      return out(res, 201, { request: reqShape(r) });
    }

    if (!/^\d+$/.test(key)) return out(res, 400, { error: 'id gerekli' });
    const found = await s`SELECT r.*, NULLIF(u.name, '') AS created_by_name FROM desk_requests r LEFT JOIN users u ON u.email = r.created_by WHERE r.id = ${key}::bigint`;
    if (!found.length) return out(res, 404, { error: 'Talep bulunamadı' });
    const old = found[0];

    if (req.method === 'GET') {
      const files = await s`SELECT f.*, NULLIF(u.name, '') AS uploaded_by_name FROM desk_files f LEFT JOIN users u ON u.email = f.uploaded_by WHERE f.req_id = ${key}::bigint ORDER BY f.id`;
      return out(res, 200, { ...base, request: reqShape(old), files: files.map(fileShape), max: DESK_MAX });
    }

    if (req.method === 'PUT') {
      if (!user.owner) return ownerOnly(res);
      const b = (await readJson(req)) || {};
      const next = { msg: old.msg, note: old.done_note, status: old.status, doneAt: old.done_at };
      if (typeof b.msg === 'string') next.msg = multi(b.msg, 20000);
      if (typeof b.note === 'string') next.note = multi(b.note, 20000);
      if (b.status !== undefined) {
        if (!Object.prototype.hasOwnProperty.call(DESK_STATUS, b.status)) return out(res, 400, { error: 'Geçersiz durum' });
        next.status = b.status;
        // Yapıldı olunca tarih dolar; Arşiv hariç başka duruma dönerse sıfırlanır; Arşive girip çıkarken korunur.
        if (next.status === 'yapildi') next.doneAt = old.done_at || new Date().toISOString();
        else if (next.status !== 'arsiv') next.doneAt = null;
      }
      await s`UPDATE desk_requests SET msg = ${next.msg}, done_note = ${next.note}, status = ${next.status}, done_at = ${next.doneAt}, updated_by = ${user.email}, updated_at = now() WHERE id = ${key}::bigint`;
      const changes = [];
      if (next.status !== old.status) changes.push({ alan: 'Durum', eski: DESK_STATUS[old.status], yeni: DESK_STATUS[next.status] });
      if (next.msg !== old.msg) changes.push({ alan: 'Mesaj', eski: old.msg.slice(0, 120) || '—', yeni: next.msg.slice(0, 120) || '—' });
      if (next.note !== old.done_note) changes.push({ alan: 'Yapılan Not', eski: old.done_note.slice(0, 120) || '—', yeni: next.note.slice(0, 120) || '—' });
      if (changes.length) await log(user, 'guncelle', old, changes.map((c) => `${c.alan}: ${c.eski} → ${c.yeni}`).join('; '), changes);
      const cur = (await s`SELECT r.*, NULLIF(u.name, '') AS created_by_name FROM desk_requests r LEFT JOIN users u ON u.email = r.created_by WHERE r.id = ${key}::bigint`)[0];
      return out(res, 200, { request: reqShape(cur) });
    }

    if (req.method === 'DELETE') {
      if (!user.owner) return ownerOnly(res);
      const tables = {
        desk_requests: rowsOf(await s`SELECT to_jsonb(t) AS r FROM desk_requests t WHERE id = ${key}::bigint`),
        desk_files: rowsOf(await s`SELECT to_jsonb(t) AS r FROM desk_files t WHERE req_id = ${key}::bigint`),
      };
      await trashPut(s, { kind: 'desk', title: deskCode(old.id), context: `${tables.desk_files.length} dosya`, tables, by: user.email });
      await s`DELETE FROM desk_files WHERE req_id = ${key}::bigint`;
      await s`DELETE FROM desk_requests WHERE id = ${key}::bigint`;
      await log(user, 'sil', old, 'Talep silindi');
      return out(res, 200, { ok: true });
    }
  }

  if (q.deskfile !== undefined) {
    const id = String(q.deskfile);
    if (!/^\d+$/.test(id)) return out(res, 400, { error: 'id gerekli' });
    const f = await s`SELECT * FROM desk_files WHERE id = ${id}::bigint`;
    if (!f.length) return out(res, 404, { error: 'Dosya bulunamadı' });

    if (req.method === 'PUT') {
      if (!user.owner) return ownerOnly(res);
      const b = (await readJson(req)) || {};
      const tr = multi(b.transcript, 50000);
      await s`UPDATE desk_files SET transcript = ${tr} WHERE id = ${id}::bigint`;
      await s`UPDATE desk_requests SET updated_by = ${user.email}, updated_at = now() WHERE id = ${f[0].req_id}`;
      return out(res, 200, { ok: true });
    }
    if (req.method === 'DELETE') {
      if (!user.owner) return ownerOnly(res);
      await trashPut(s, { kind: 'deskfile', title: f[0].name, context: deskCode(f[0].req_id), tables: { desk_files: rowsOf(await s`SELECT to_jsonb(t) AS r FROM desk_files t WHERE id = ${id}::bigint`) }, by: user.email });
      await s`DELETE FROM desk_files WHERE id = ${id}::bigint`;
      await log(user, 'dosya-sil', { id: f[0].req_id }, `Dosya silindi: ${f[0].name}`);
      return out(res, 200, { ok: true });
    }
  }

  res.setHeader('allow', 'GET, POST, PUT, DELETE');
  return out(res, 405, { error: 'Yöntem desteklenmiyor' });
}

// POST {action:'deskfile'}: tarayıcıdan Blob'a yüklenen dosyanın kaydı (yalnızca sahip).
export async function registerDeskFile(res, user, s, b) {
  if (user.role === 'restricted') return res.status(403).json({ error: 'Bu hesabın bu bölüme erişimi yok' });
  if (!user.owner) return res.status(403).json({ error: 'Bu işlem yalnızca sahip hesaba açıktır' });
  const rid = typeof b.desk === 'string' ? b.desk : String(b.desk || '');
  if (!(await deskExists(s, rid))) return res.status(404).json({ error: 'Talep bulunamadı' });
  const kind = b.kind === 'out' ? 'out' : 'in';
  const fname = cleanName(b.name), pathname = typeof b.pathname === 'string' ? b.pathname : '';
  if (!fname || !isDeskName(fname)) return res.status(400).json({ error: 'Bu dosya türü desteklenmiyor' });
  if (!pathname.startsWith(`desk/${rid}/`) || pathname.includes('..')) return res.status(400).json({ error: 'Geçersiz dosya yolu' });
  let meta;
  try { meta = await _deps.head(pathname); } catch { return res.status(400).json({ error: 'Yüklenen dosya bulunamadı' }); }
  if (meta.size > DESK_MAX) { try { await _deps.del(pathname); } catch { /* yok say */ } return res.status(400).json({ error: `${fname} 300 MB sınırını aşıyor` }); }
  const r = await s`INSERT INTO desk_files (req_id, kind, name, size, mime, pathname, uploaded_by)
    VALUES (${rid}::bigint, ${kind}, ${fname}, ${meta.size}, ${DESK_TYPES[extOf(fname)] || meta.contentType || ''}, ${pathname}, ${user.email}) ON CONFLICT (pathname) DO NOTHING RETURNING id`;
  if (!r.length) return res.status(200).json({ ok: true, duplicate: true });
  await log(user, 'dosya-ekle', { id: rid }, `Dosya eklendi: ${fname} (${kind === 'out' ? 'yapılan' : 'gelen'})`);
  return res.status(201).json({ ok: true, id: String(r[0].id) });
}
