// Depo: stok, sevk planı ve çıkış hareketleri. Stoka giriş elle yazılmaz; "Depoda" ya da "Teslim Edildi" durumundaki
// sevkiyatların kalemlerinden hesaplanır. Çıkış kayıtları burada tutulur. /api/files içinden çağrılır (işlev sınırı):
//   GET    ?depot=1                 girişler (sevkiyat kalemleri) + çıkış kayıtları + belgeleri
//   PUT    ?depotmove=1 {kayıt}     oluştur / güncelle
//   DELETE ?depotmove=ID            sil (yalnızca sahip; Çöp Kutusu)
//   DELETE ?depotfile=ID            belge sil (yalnızca sahip ya da dosya silme yetkisi)
//   POST   {action:'depotfile'}     yükleme bitince belge kaydı
//   GET    ?download=ID&dep=1       belgeyi indir / aç
//   POST   {action:'depotimage'}    ürün görseli kaydı (model başına en son yüklenen gösterilir)
//   GET    ?download=ID&dep=img     ürün görseli
import { readJson } from './db.js';
import { logActivity } from './activity.js';
import { _deps, MAX_BYTES, TYPES, cleanName, extOf, isAllowedName } from './files.js';
import { trashPut, rowsOf } from './trash.js';
import { ensureShips } from './shipments.js';

export const DEPOT_STATUSES = ['planlandi', 'cikti', 'teslim'];
const STATUS_NAME = { planlandi: 'Planlandı', cikti: 'Çıktı', teslim: 'Teslim Edildi' };
const IN_STOCK = ['depoda', 'teslim'];   // bu durumdaki sevkiyatların ürünleri depoya girmiş sayılır
export const depotCode = (n) => 'EKODEP-' + String(n).padStart(4, '0');

let _ready = null;
export function ensureDepot(s) {
  if (_ready) return _ready;
  _ready = (async () => {
    await ensureShips(s);
    await s`CREATE TABLE IF NOT EXISTS depot_moves (
      id bigserial PRIMARY KEY,
      data jsonb NOT NULL,
      created_by text NOT NULL DEFAULT '',
      updated_by text NOT NULL DEFAULT '',
      updated_at timestamptz NOT NULL DEFAULT now()
    )`;
    await s`CREATE TABLE IF NOT EXISTS depot_files (
      id bigserial PRIMARY KEY,
      move_id bigint NOT NULL,
      name text NOT NULL,
      size bigint NOT NULL DEFAULT 0,
      mime text NOT NULL DEFAULT '',
      pathname text NOT NULL UNIQUE,
      uploaded_by text NOT NULL DEFAULT '',
      uploaded_at timestamptz NOT NULL DEFAULT now()
    )`;
    // Ürün görselleri: eskisi silinmez, model başına en son satır gösterilir.
    await s`CREATE TABLE IF NOT EXISTS depot_images (
      id bigserial PRIMARY KEY,
      model text NOT NULL,
      mime text NOT NULL DEFAULT '',
      pathname text NOT NULL UNIQUE,
      uploaded_by text NOT NULL DEFAULT '',
      uploaded_at timestamptz NOT NULL DEFAULT now()
    )`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}
export function _reset() { _ready = null; }

const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : '');
const qty = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, 100000) : 0; };
const out = (res, code, body) => { res.status(code).json(body); return true; };
const isId = (v) => /^\d{1,12}$/.test(String(v));

export function cleanMove(d) {
  const items = (Array.isArray(d.items) ? d.items : []).slice(0, 60).map((it) => ({
    model: text(it && it.model, 140),
    qty: qty(it && it.qty),
    serials: (Array.isArray(it && it.serials) ? it.serials : String((it && it.serials) || '').split(/[\n,;]+/))
      .map((x) => text(x, 60)).filter(Boolean).slice(0, 500),
  })).filter((it) => it.model || it.qty);
  return {
    status: DEPOT_STATUSES.includes(d.status) ? d.status : 'planlandi',
    date: day(d.date),
    carrier: d.carrier === 'biz' ? 'biz' : 'depo',   // biz teslim alacağız / depo gönderecek
    site: text(d.site, 80),
    to: text(d.to, 160),
    address: text(d.address, 300),
    waybill: text(d.waybill, 60),
    note: text(d.note, 1000),
    items,
  };
}

// Kayda engel olan eksik: boş dizge = sorun yok.
export function checkMove(m) {
  if (!m.items.length) return 'En az bir ürün ekleyin';
  if (m.items.some((i) => !i.model || !i.qty)) return 'Her satırda ürün ve adet olmalı';
  if (m.items.some((i) => i.serials.length > i.qty)) return 'Seri numarası sayısı adetten fazla';
  if (!m.date) return 'Tarih seçin';
  if (!m.site && !m.to) return 'Proje seçin ya da alıcıyı yazın';
  if (m.status !== 'planlandi' && !m.waybill) return 'İrsaliye numarasını yazın';
  return '';
}

async function incoming(s) {
  const rows = await s`SELECT id, data FROM shipments ORDER BY updated_at DESC LIMIT 500`;
  const list = [];
  for (const r of rows) {
    const d = r.data || {};
    for (const it of d.items || []) {
      if (!it.model || !it.qty) continue;
      list.push({ shipId: r.id, code: d.code || '', no: d.no || '', date: d.arrived || d.eta || '', in: IN_STOCK.includes(d.status), model: it.model, qty: it.qty, devices: Array.isArray(it.devices) ? it.devices : [] });
    }
  }
  return list;
}

// Depodan çıkmış sayılan bir kayıt için yeterli stok var mı? Yetmeyen ilk ürün döner.
export function shortage(inRows, moves, move, selfId) {
  const have = new Map();
  for (const r of inRows) if (r.in) have.set(r.model, (have.get(r.model) || 0) + r.qty);
  for (const m of moves) if (String(m.id) !== String(selfId) && m.status !== 'planlandi') for (const it of m.items || []) have.set(it.model, (have.get(it.model) || 0) - it.qty);
  const want = new Map();
  for (const it of move.items) want.set(it.model, (want.get(it.model) || 0) + it.qty);
  for (const [model, n] of want) { const h = Math.max(0, have.get(model) || 0); if (n > h) return { model, have: h, want: n }; }
  return null;
}

const fileShape = (r) => ({ id: String(r.id), moveId: String(r.move_id), name: r.name, size: Number(r.size), mime: r.mime });
const moveShape = (r) => ({ ...r.data, id: String(r.id), code: depotCode(r.id), updatedAt: r.updated_at, updatedByName: r.updated_by_name || '' });
const brief = (m) => m.items.map((i) => `${i.model} × ${i.qty}`).join(', ');

export async function handleDepotQuery(req, res, user, s, q) {
  if (q.download !== undefined) return false;
  if (q.depot === undefined && q.depotmove === undefined && q.depotfile === undefined) return false;
  await ensureDepot(s);

  if (req.method === 'GET' && q.depot !== undefined) {
    const rows = await s`SELECT m.id, m.data, m.updated_at, NULLIF(u.name, '') AS updated_by_name FROM depot_moves m LEFT JOIN users u ON u.email = m.updated_by ORDER BY m.id DESC LIMIT 1000`;
    const files = await s`SELECT * FROM depot_files ORDER BY id`;
    const images = Object.fromEntries((await s`SELECT id, model FROM depot_images ORDER BY id`).map((r) => [r.model, String(r.id)]));
    return out(res, 200, { images, incoming: await incoming(s), moves: rows.map((r) => ({ ...moveShape(r), files: files.filter((f) => String(f.move_id) === String(r.id)).map(fileShape) })), owner: Boolean(user.owner), delFiles: Boolean(user.owner || user.delFiles) });
  }

  if (req.method === 'PUT' && q.depotmove !== undefined) {
    const b = (await readJson(req)) || {};
    const id = b.id ? String(b.id) : '';
    if (id && !isId(id)) return out(res, 400, { error: 'Geçersiz kayıt' });
    const move = cleanMove(b);
    const problem = checkMove(move);
    if (problem) return out(res, 400, { error: problem });
    let prev = null;
    if (id) {
      const r = await s`SELECT data, updated_at FROM depot_moves WHERE id = ${id}::bigint`;
      if (!r.length) return out(res, 404, { error: 'Kayıt bulunamadı' });
      if (b.at && new Date(b.at).getTime() !== new Date(r[0].updated_at).getTime()) return out(res, 409, { error: 'Bu kayıt başka biri tarafından güncellendi. Yeniden açıp tekrar deneyin.' });
      prev = r[0].data;
    }
    if (move.status !== 'planlandi') {
      const moves = (await s`SELECT id, data FROM depot_moves`).map((r) => ({ ...r.data, id: r.id }));
      const miss = shortage(await incoming(s), moves, move, id);
      if (miss) return out(res, 400, { error: `Depoda yeterli ürün yok: ${miss.model} (mevcut ${miss.have}, istenen ${miss.want})` });
    }
    const json = JSON.stringify(move);
    const r = id
      ? await s`UPDATE depot_moves SET data = ${json}::jsonb, updated_by = ${user.email}, updated_at = now() WHERE id = ${id}::bigint RETURNING id, updated_at`
      : await s`INSERT INTO depot_moves (data, created_by, updated_by) VALUES (${json}::jsonb, ${user.email}, ${user.email}) RETURNING id, updated_at`;
    const code = depotCode(r[0].id);
    const what = !prev ? `Sevk kaydı oluşturuldu (${STATUS_NAME[move.status]}): ${brief(move)}`
      : prev.status !== move.status ? `Durum: ${STATUS_NAME[prev.status]} → ${STATUS_NAME[move.status]}${move.waybill ? ` (irsaliye ${move.waybill})` : ''}`
        : `Güncellendi: ${brief(move)}`;
    await logActivity({ actor: user.email, action: prev ? 'guncelle' : 'olustur', entity: 'depo', entityId: String(r[0].id), entityName: code, summary: what.slice(0, 500) });
    return out(res, 200, { id: String(r[0].id), code, updatedAt: r[0].updated_at });
  }

  if (req.method === 'DELETE' && q.depotmove !== undefined) {
    if (!user.owner) return out(res, 403, { error: 'Silme yetkisi yalnızca sahip hesaptadır' });
    const id = String(q.depotmove);
    if (!isId(id)) return out(res, 400, { error: 'id gerekli' });
    const tables = {
      depot_moves: rowsOf(await s`SELECT to_jsonb(t) AS r FROM depot_moves t WHERE id = ${id}::bigint`),
      depot_files: rowsOf(await s`SELECT to_jsonb(t) AS r FROM depot_files t WHERE move_id = ${id}::bigint`),
    };
    if (!tables.depot_moves.length) return out(res, 404, { error: 'Kayıt bulunamadı' });
    await trashPut(s, { kind: 'depot', title: depotCode(id), context: brief(tables.depot_moves[0].data).slice(0, 200), tables, by: user.email });
    await s`DELETE FROM depot_files WHERE move_id = ${id}::bigint`;
    await s`DELETE FROM depot_moves WHERE id = ${id}::bigint`;
    await logActivity({ actor: user.email, action: 'sil', entity: 'depo', entityId: id, entityName: depotCode(id), summary: 'Sevk kaydı silindi' });
    return out(res, 200, { ok: true });
  }

  if (req.method === 'DELETE' && q.depotfile !== undefined) {
    if (!(user.owner || user.delFiles)) return out(res, 403, { error: 'Silme yetkisi yalnızca sahip hesaptadır' });
    const id = String(q.depotfile);
    if (!isId(id)) return out(res, 400, { error: 'id gerekli' });
    const r = await s`SELECT * FROM depot_files WHERE id = ${id}::bigint`;
    if (!r.length) return out(res, 404, { error: 'Belge bulunamadı' });
    await trashPut(s, { kind: 'depotfile', title: r[0].name, context: depotCode(r[0].move_id), tables: { depot_files: rowsOf(await s`SELECT to_jsonb(t) AS r FROM depot_files t WHERE id = ${id}::bigint`) }, by: user.email });
    await s`DELETE FROM depot_files WHERE id = ${id}::bigint`;
    await logActivity({ actor: user.email, action: 'sil', entity: 'depo', entityId: String(r[0].move_id), entityName: depotCode(r[0].move_id), summary: `Belge silindi: ${r[0].name}` });
    return out(res, 200, { ok: true });
  }

  res.setHeader('allow', 'GET, PUT, DELETE');
  return out(res, 405, { error: 'Yöntem desteklenmiyor' });
}

export async function depotMoveExists(s, id) {
  await ensureDepot(s);
  if (!isId(id)) return false;
  return (await s`SELECT 1 FROM depot_moves WHERE id = ${String(id)}::bigint`).length > 0;
}

export async function registerDepotFile(res, user, s, b) {
  const move = String(b.move || '');
  if (!(await depotMoveExists(s, move))) return res.status(404).json({ error: 'Kayıt bulunamadı' });
  const fname = cleanName(b.name), pathname = typeof b.pathname === 'string' ? b.pathname : '';
  if (!fname || !isAllowedName(fname)) return res.status(400).json({ error: 'Bu dosya türü desteklenmiyor (Excel, PDF, Word, JPG, PNG)' });
  if (!pathname.startsWith(`depot/${move}/`)) return res.status(400).json({ error: 'Geçersiz dosya yolu' });
  let meta;
  try { meta = await _deps.head(pathname); } catch { return res.status(400).json({ error: 'Yüklenen dosya bulunamadı' }); }
  if (meta.size > MAX_BYTES) { try { await _deps.del(pathname); } catch { /* yok say */ } return res.status(400).json({ error: 'Dosya 25 MB sınırını aşıyor' }); }
  const r = await s`INSERT INTO depot_files (move_id, name, size, mime, pathname, uploaded_by)
    VALUES (${move}::bigint, ${fname}, ${meta.size}, ${TYPES[extOf(fname)] || meta.contentType || ''}, ${pathname}, ${user.email}) ON CONFLICT (pathname) DO NOTHING RETURNING id`;
  if (!r.length) return res.status(200).json({ ok: true, duplicate: true });
  await logActivity({ actor: user.email, action: 'olustur', entity: 'depo', entityId: move, entityName: depotCode(move), summary: `Belge eklendi: ${fname}` });
  return res.status(201).json({ ok: true, id: String(r[0].id) });
}

export async function registerDepotImage(res, user, s, b) {
  await ensureDepot(s);
  const model = text(b.model, 140), fname = cleanName(b.name), pathname = typeof b.pathname === 'string' ? b.pathname : '';
  if (!model) return res.status(400).json({ error: 'Ürün gerekli' });
  if (!['jpg', 'jpeg', 'png'].includes(extOf(fname))) return res.status(400).json({ error: 'Görsel JPG ya da PNG olmalı' });
  if (!pathname.startsWith('depot/img/')) return res.status(400).json({ error: 'Geçersiz dosya yolu' });
  try { await _deps.head(pathname); } catch { return res.status(400).json({ error: 'Yüklenen dosya bulunamadı' }); }
  await s`INSERT INTO depot_images (model, mime, pathname, uploaded_by) VALUES (${model}, ${TYPES[extOf(fname)]}, ${pathname}, ${user.email}) ON CONFLICT (pathname) DO NOTHING`;
  await logActivity({ actor: user.email, action: 'guncelle', entity: 'depo', entityId: '', entityName: model.slice(0, 120), summary: 'Ürün görseli yüklendi' });
  return res.status(201).json({ ok: true });
}

export async function depotImageRow(s, id) {
  await ensureDepot(s);
  const r = await s`SELECT model AS name, mime, pathname FROM depot_images WHERE id = ${id}::bigint`;
  return r[0] || null;
}

export async function depotFileRow(s, id) {
  await ensureDepot(s);
  const r = await s`SELECT name, mime, pathname FROM depot_files WHERE id = ${id}::bigint`;
  return r[0] || null;
}
