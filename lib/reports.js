// Haftalık Rapor: sistemden otomatik dolan, elle düzenlenebilen yönetici raporu. /api/notes?report=… üzerinden çalışır
// (Hobby planda işlev sayısı sınırlı). Toplantılar/Kayıtlar grubundadır: Kısıtlı rol girmez; silme yalnızca sahip (Çöp Kutusu).
// GET ?report=list · GET ?report=ID · POST ?report=new {week,title,data} · PATCH ?report=ID {title,data,at} · DELETE ?report=ID
// Rapor içeriği (data) istemcide kurulur ve düzenlenir; sunucu yalnızca boyutunu ve türünü denetler. PATCH'te `at` (son bilinen
// güncelleme zamanı) gönderilirse ve rapor bu arada başkası tarafından değiştirilmişse 409 döner (iki kişi birbirinin değişikliğini ezmez).
import { readJson } from './db.js';
import { logActivity } from './activity.js';
import { trashPut, rowsOf } from './trash.js';

export const MAX_DATA = 500_000;   // JSON boyutu (karakter)
const WEEK = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;

let _ready = null;
export function ensureReports(s) {
  if (_ready) return _ready;
  _ready = (async () => {
    await s`CREATE TABLE IF NOT EXISTS weekly_reports (
      id text PRIMARY KEY,
      week text NOT NULL,
      title text NOT NULL DEFAULT '',
      data jsonb NOT NULL,
      created_by text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_by text NOT NULL DEFAULT '',
      updated_at timestamptz NOT NULL DEFAULT now()
    )`;
    await s`CREATE INDEX IF NOT EXISTS weekly_reports_week_ix ON weekly_reports (week DESC, updated_at DESC)`;
    // Elle girilen "Diğer Çalışmalar" (other) ve "Gelecek Haftanın Programı" (next) satırları; hafta = raporun haftası.
    await s`CREATE TABLE IF NOT EXISTS weekly_entries (
      id bigserial PRIMARY KEY,
      week text NOT NULL,
      kind text NOT NULL CHECK (kind IN ('other','next')),
      site_id text NOT NULL DEFAULT '',
      due text NOT NULL DEFAULT '',
      body text NOT NULL,
      created_by text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now()
    )`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}
export function _reset() { _ready = null; }

const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const out = (res, code, body) => { res.status(code).json(body); return true; };
const meta = (r) => ({ id: r.id, week: r.week, title: r.title, createdBy: r.created_by_name || r.created_by, updatedBy: r.updated_by_name || r.updated_by, updatedAt: r.updated_at, createdAt: r.created_at });


function cleanData(d) {
  if (!isObj(d)) return null;
  const json = JSON.stringify(d);
  return json.length <= MAX_DATA ? json : null;
}

export async function handleReport(req, res, user, s, q) {
  await ensureReports(s);
  const key = String(q.report);

  // GET ?report=stages&from=YYYY-MM-DD&to=YYYY-MM-DD: o tarihler arasında proje aşaması değişenler (İşlem Geçmişi'nden, Türkiye saatiyle).
  // Aynı projede birden çok değişiklik varsa ilk "önceki" ile son "yeni" aşama alınır; başa dönenler ve aynı kalanlar listelenmez.
  if (req.method === 'GET' && key === 'stages') {
    const ok = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
    const from = String(q.from || ''), to = String(q.to || '');
    if (!ok(from) || !ok(to) || to < from || (Date.parse(to) - Date.parse(from)) / 864e5 > 31) return out(res, 400, { error: 'Geçersiz tarih aralığı' });
    const rows = await s`SELECT a.entity_id, a.entity_name, a.at, a.changes, st.data->>'code' AS code
      FROM activity_log a LEFT JOIN sites st ON st.id = a.entity_id
      WHERE a.entity = 'lokasyon' AND a.action = 'guncelle' AND a.changes IS NOT NULL
        AND (a.at AT TIME ZONE 'Europe/Istanbul')::date BETWEEN ${from}::date AND ${to}::date ORDER BY a.id`;
    const by = new Map();
    for (const r of rows) {
      const c = (Array.isArray(r.changes) ? r.changes : []).find((x) => x && x.alan === 'Aşama');
      if (!c) continue;
      const cur = by.get(r.entity_id) || { name: r.entity_name || '', code: r.code || '', from: String(c.eski || ''), to: '', at: '' };
      cur.to = String(c.yeni || ''); cur.at = r.at;
      by.set(r.entity_id, cur);
    }
    const stages = [...by.values()].filter((x) => x.from !== x.to).sort((a, b) => new Date(a.at) - new Date(b.at))
      .map((x) => ({ name: x.name, code: x.code, from: x.from, to: x.to, at: x.at }));
    return out(res, 200, { stages });
  }

  // Elle girişler: GET ?report=entries&week= · POST ?report=entry · DELETE ?report=entry&id= (giren kişi ya da sahip; Çöp Kutusu'na gider).
  if (req.method === 'GET' && key === 'entries') {
    const week = String(q.week || '');
    if (!WEEK.test(week)) return out(res, 400, { error: 'Geçersiz hafta' });
    const rows = await s`SELECT e.id, e.kind, e.site_id, e.due, e.body, e.created_by, NULLIF(u.name, '') AS by_name, st.data->>'name' AS site_name
      FROM weekly_entries e LEFT JOIN users u ON u.email = e.created_by LEFT JOIN sites st ON st.id = e.site_id WHERE e.week = ${week} ORDER BY e.id`;
    return out(res, 200, { me: user.email, owner: Boolean(user.owner), entries: rows.map((r) => ({ id: String(r.id), kind: r.kind, siteId: r.site_id, siteName: r.site_name || '', due: r.due, body: r.body, by: r.by_name || r.created_by, mine: r.created_by === user.email })) });
  }
  if (req.method === 'POST' && key === 'entry') {
    const b = (await readJson(req)) || {};
    const week = typeof b.week === 'string' ? b.week : '', kind = b.kind === 'next' ? 'next' : b.kind === 'other' ? 'other' : '';
    const body = text(b.body, 600), siteId = kind === 'next' ? text(b.siteId, 80) : '';
    const due = kind === 'next' && /^\d{4}-\d{2}-\d{2}$/.test(String(b.due || '')) ? String(b.due) : '';
    if (!WEEK.test(week) || !kind) return out(res, 400, { error: 'Geçersiz hafta' });
    if (!body) return out(res, 400, { error: 'Yapılacak işi yazın' });
    if (kind === 'next' && !(await s`SELECT 1 FROM sites WHERE id = ${siteId}`).length) return out(res, 400, { error: 'Bir proje seçin' });
    const r = await s`INSERT INTO weekly_entries (week, kind, site_id, due, body, created_by) VALUES (${week}, ${kind}, ${siteId}, ${due}, ${body}, ${user.email}) RETURNING id`;
    await logActivity({ actor: user.email, action: 'olustur', entity: 'rapor', entityId: String(r[0].id), entityName: week, summary: `${kind === 'next' ? 'Gelecek hafta programı' : 'Diğer çalışma'} girildi: ${body.slice(0, 120)}` });
    return out(res, 201, { id: String(r[0].id) });
  }
  if (req.method === 'DELETE' && key === 'entry') {
    const id = String(q.id || '');
    if (!/^\d+$/.test(id)) return out(res, 400, { error: 'id gerekli' });
    const r = await s`SELECT week, body, created_by FROM weekly_entries WHERE id = ${id}::bigint`;
    if (!r.length) return out(res, 404, { error: 'Kayıt bulunamadı' });
    if (!user.owner && r[0].created_by !== user.email) return out(res, 403, { error: 'Yalnızca kendi girdiğiniz satırı silebilirsiniz' });
    await trashPut(s, { kind: 'wrentry', title: r[0].body.slice(0, 160), context: r[0].week, tables: { weekly_entries: rowsOf(await s`SELECT to_jsonb(t) AS r FROM weekly_entries t WHERE id = ${id}::bigint`) }, by: user.email });
    await s`DELETE FROM weekly_entries WHERE id = ${id}::bigint`;
    await logActivity({ actor: user.email, action: 'sil', entity: 'rapor', entityId: id, entityName: r[0].week, summary: `Rapor satırı silindi: ${r[0].body.slice(0, 120)}` });
    return out(res, 200, { ok: true });
  }

  if (req.method === 'GET' && key === 'list') {
    const rows = await s`SELECT w.id, w.week, w.title, w.created_at, w.updated_at, w.created_by, w.updated_by, NULLIF(uc.name, '') AS created_by_name, NULLIF(uu.name, '') AS updated_by_name
      FROM weekly_reports w LEFT JOIN users uc ON uc.email = w.created_by LEFT JOIN users uu ON uu.email = w.updated_by ORDER BY w.week DESC, w.updated_at DESC LIMIT 200`;
    return out(res, 200, { reports: rows.map(meta), me: user.email, owner: Boolean(user.owner) });
  }

  if (req.method === 'POST' && key === 'new') {
    const b = (await readJson(req)) || {};
    const week = typeof b.week === 'string' ? b.week : '';
    const json = cleanData(b.data);
    if (!WEEK.test(week)) return out(res, 400, { error: 'Geçersiz hafta' });
    if (!json) return out(res, 400, { error: 'Rapor içeriği geçersiz ya da çok büyük' });
    const id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const title = text(b.title, 200) || week;
    const r = await s`INSERT INTO weekly_reports (id, week, title, data, created_by, updated_by) VALUES (${id}, ${week}, ${title}, ${json}::jsonb, ${user.email}, ${user.email}) RETURNING updated_at`;
    await logActivity({ actor: user.email, action: 'olustur', entity: 'rapor', entityId: id, entityName: title, summary: `Haftalık rapor oluşturuldu (${week})` });
    return out(res, 201, { id, updatedAt: r[0].updated_at });
  }

  if (!/^r[a-z0-9]{6,40}$/.test(key)) return out(res, 400, { error: 'Geçersiz rapor' });
  const found = await s`SELECT id, week, title, data, updated_at FROM weekly_reports WHERE id = ${key}`;
  if (!found.length) return out(res, 404, { error: 'Rapor bulunamadı' });
  const cur = found[0];

  if (req.method === 'GET') {
    const m = (await s`SELECT w.id, w.week, w.title, w.created_at, w.updated_at, w.created_by, w.updated_by, NULLIF(uc.name, '') AS created_by_name, NULLIF(uu.name, '') AS updated_by_name
      FROM weekly_reports w LEFT JOIN users uc ON uc.email = w.created_by LEFT JOIN users uu ON uu.email = w.updated_by WHERE w.id = ${key}`)[0];
    return out(res, 200, { report: { ...meta(m), data: cur.data }, owner: Boolean(user.owner) });
  }

  if (req.method === 'PATCH') {
    const b = (await readJson(req)) || {};
    if (b.at && new Date(b.at).getTime() !== new Date(cur.updated_at).getTime()) {
      return out(res, 409, { error: 'Bu rapor başka biri tarafından güncellendi. Yeniden açıp değişikliklerinizi tekrar yapın.' });
    }
    const json = b.data === undefined ? null : cleanData(b.data);
    if (b.data !== undefined && !json) return out(res, 400, { error: 'Rapor içeriği geçersiz ya da çok büyük' });
    const title = b.title === undefined ? cur.title : text(b.title, 200) || cur.week;
    const r = await s`UPDATE weekly_reports SET title = ${title}, data = COALESCE(${json}::jsonb, data), updated_by = ${user.email}, updated_at = now() WHERE id = ${key} RETURNING updated_at`;
    await logActivity({ actor: user.email, action: 'guncelle', entity: 'rapor', entityId: key, entityName: title, summary: `Haftalık rapor güncellendi (${cur.week})` });
    return out(res, 200, { updatedAt: r[0].updated_at });
  }

  if (req.method === 'DELETE') {
    if (!user.owner) return out(res, 403, { error: 'Silme yetkisi yalnızca sahip hesaptadır' });
    const tables = { weekly_reports: rowsOf(await s`SELECT to_jsonb(t) AS r FROM weekly_reports t WHERE id = ${key}`) };
    await trashPut(s, { kind: 'report', title: `${cur.title || cur.week} (${cur.week})`, context: 'Haftalık rapor', tables, by: user.email });
    await s`DELETE FROM weekly_reports WHERE id = ${key}`;
    await logActivity({ actor: user.email, action: 'sil', entity: 'rapor', entityId: key, entityName: cur.title, summary: `Haftalık rapor silindi (${cur.week})` });
    return out(res, 200, { ok: true });
  }

  res.setHeader('allow', 'GET, POST, PATCH, DELETE');
  return out(res, 405, { error: 'Yöntem desteklenmiyor' });
}
