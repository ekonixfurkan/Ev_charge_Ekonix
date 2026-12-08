// Fizibilite hesapları (Yatırımcı Hesabı kayıtları). /api/files üzerinden çalışır (Hobby planda işlev sayısı sınırlı).
// GET ?fz=list · GET ?fz=ID · POST ?fz=new · PUT ?fz=ID · DELETE ?fz=ID (yalnızca sahip, Çöp Kutusu'na gider).
// Yatırım rakamı içerdiği için Kısıtlı rol görmez; Referans Ortağı requireAuth'ta zaten kapalıdır.
// Numara EKOFZB-0001: kimlikten gelir, geri gitmez.
import { readJson } from './db.js';
import { logActivity } from './activity.js';
import { trashPut, rowsOf } from './trash.js';

export const fzCode = (n) => 'EKOFZB-' + String(n).padStart(4, '0');

let _ready = null;
export function ensureFeasibility(s) {
  if (_ready) return _ready;
  _ready = (async () => {
    await s`CREATE TABLE IF NOT EXISTS feasibility (
      id bigserial PRIMARY KEY,
      title text NOT NULL DEFAULT '',
      site_id text NOT NULL DEFAULT '',
      data jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_by text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_by text NOT NULL DEFAULT '',
      updated_at timestamptz NOT NULL DEFAULT now()
    )`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}
export function _reset() { _ready = null; }

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? '' : Number(v));
const group = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {})
  .filter(([k]) => /^[A-Za-z0-9]{1,20}$/.test(k) && k !== 'growth').slice(0, 60).map(([k, v]) => [k, num(v)]));

// Yalnızca hesabın bilinen alanları saklanır; sayılar sayıya çevrilir.
export function cleanData(d) {
  const x = d && typeof d === 'object' ? d : {};
  const ev = group(x.ev);
  ev.growth = (Array.isArray(x.ev && x.ev.growth) ? x.ev.growth : []).slice(0, 30).map((v) => num(v) || 0);
  const sum = x.summary || {};
  return {
    term: num(x.term) || 10, asExcel: x.asExcel === true, uplift: num(x.uplift) || 0,
    pv: group(x.pv), st: group(x.st), ev, tax: group(x.tax), fin: group(x.fin),
    list: (Array.isArray(x.list) ? x.list : []).slice(0, 100).map((r) => ({ name: text(r && r.name, 120), qty: num(r && r.qty), price: num(r && r.price) })),
    summary: { capex: num(sum.capex), irr: num(sum.irr), payback: num(sum.payback) },
  };
}

const out = (res, code, body) => { res.status(code).json(body); return true; };
const log = (user, action, r, summary, changes = null) => logActivity({ actor: user.email, action, entity: 'fizibilite', entityId: String(r.id), entityName: fzCode(r.id), summary, changes });
const shape = (r) => ({
  id: String(r.id), code: fzCode(r.id), title: r.title, siteId: r.site_id, siteName: r.site_name || '', summary: (r.data && r.data.summary) || {},
  createdBy: r.created_by_name || r.created_by, createdAt: r.created_at, updatedBy: r.updated_by_name || r.updated_by, at: new Date(r.updated_at).toISOString(),
});
const figures = (d) => { const s = (d && d.summary) || {}; return `Yatırım ${s.capex === '' || s.capex === undefined ? '—' : Math.round(s.capex) + ' $'}, IRR ${s.irr === '' || s.irr === undefined ? '—' : '%' + (s.irr * 100).toFixed(1)}`; };

export async function handleFeasibilityQuery(req, res, user, s, q) {
  if (q.fz === undefined) return false;
  if (user.role === 'restricted') return out(res, 403, { error: 'Bu hesabın bu bölüme erişimi yok' });
  await ensureFeasibility(s);
  const base = { owner: Boolean(user.owner) };
  const key = String(q.fz);

  if (req.method === 'GET' && key === 'list') {
    const rows = await s`SELECT f.id, f.title, f.site_id, jsonb_build_object('summary', f.data->'summary') AS data, f.created_by, f.created_at, f.updated_by, f.updated_at,
      NULLIF(u.name, '') AS updated_by_name, st.data->>'name' AS site_name
      FROM feasibility f LEFT JOIN users u ON u.email = f.updated_by LEFT JOIN sites st ON st.id = f.site_id ORDER BY f.id DESC LIMIT 500`;
    return out(res, 200, { ...base, records: rows.map(shape) });
  }

  if (req.method === 'POST' && key === 'new') {
    const b = (await readJson(req)) || {};
    const title = text(b.title, 120);
    if (!title) return out(res, 400, { error: 'Hesaba bir ad verin' });
    const data = cleanData(b.data);
    const r = (await s`INSERT INTO feasibility (title, site_id, data, created_by, updated_by) VALUES (${title}, ${text(b.siteId, 80)}, ${JSON.stringify(data)}::jsonb, ${user.email}, ${user.email}) RETURNING *`)[0];
    await log(user, 'olustur', r, `Fizibilite kaydedildi: ${title}. ${figures(data)}`);
    return out(res, 201, { ...base, record: shape(r) });
  }

  if (!/^\d+$/.test(key)) return out(res, 400, { error: 'id gerekli' });
  const found = await s`SELECT * FROM feasibility WHERE id = ${key}::bigint`;
  if (!found.length) return out(res, 404, { error: 'Hesap bulunamadı' });
  const old = found[0];

  if (req.method === 'GET') return out(res, 200, { ...base, record: shape(old), data: old.data });

  if (req.method === 'PUT') {
    const b = (await readJson(req)) || {};
    const title = text(b.title, 120);
    if (!title) return out(res, 400, { error: 'Hesaba bir ad verin' });
    if (b.at && new Date(old.updated_at).toISOString() !== b.at) return out(res, 409, { error: 'Bu hesabı bu arada başka biri değiştirdi. Listeden yeniden açın ya da "Kopya Olarak Kaydet" deyin.' });
    const data = cleanData(b.data);
    const r = (await s`UPDATE feasibility SET title = ${title}, site_id = ${text(b.siteId, 80)}, data = ${JSON.stringify(data)}::jsonb, updated_by = ${user.email}, updated_at = now() WHERE id = ${key}::bigint RETURNING *`)[0];
    await log(user, 'guncelle', r, `Fizibilite güncellendi: ${title}. Eski: ${figures(old.data)}. Yeni: ${figures(data)}`);
    return out(res, 200, { ...base, record: shape(r) });
  }

  if (req.method === 'DELETE') {
    if (!user.owner) return out(res, 403, { error: 'Bu işlem yalnızca sahip hesaba açıktır' });
    await trashPut(s, { kind: 'feasibility', title: `${fzCode(old.id)} ${old.title}`, tables: { feasibility: rowsOf(await s`SELECT to_jsonb(t) AS r FROM feasibility t WHERE id = ${key}::bigint`) }, by: user.email });
    await s`DELETE FROM feasibility WHERE id = ${key}::bigint`;
    await log(user, 'sil', old, `Fizibilite silindi: ${old.title}`);
    return out(res, 200, { ok: true });
  }
  return out(res, 405, { error: 'Yöntem desteklenmiyor' });
}
