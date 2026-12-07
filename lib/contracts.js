// Sözleşme Takibi: NDA, MoU ve sonradan eklenecek türler; aşama geçmişi (kimde bekliyor), belgeler. /api/files üzerinden çalışır
// (Hobby planda işlev sayısı sınırlı; ayrıca Kısıtlı Kullanıcı da okuyabilsin diye "Kayıtlar" kısıtı olmayan uç). Yazma: requireAuth kısıtlı rolü zaten engeller.
// GET ?contracts=1 · GET ?contract=ID · POST ?contract=new · PUT ?contract=ID · POST ?contract=ID&event=1 · DELETE ?contract=ID (sahip, Çöp Kutusu)
// PUT ?cevent=ID {date} (sahip; aşama tarihini düzelt) · DELETE ?cevent=ID (sahip; yanlış aşama kaydı) · DELETE ?cfile=ID (sahip, Çöp Kutusu) · POST ?ctypes=1 {name} / DELETE ?ctypes=ADI (sahip)
// Belge kaydı: POST {action:'contractfile', contract, name, pathname, label, event} · indirme: ?download=ID&con=1
import { readJson } from './db.js';
import { logActivity } from './activity.js';
import { trashPut, rowsOf } from './trash.js';
import { _deps, MAX_BYTES, TYPES, cleanName, extOf, isAllowedName } from './files.js';

export const CT_STAGES = {
  taslak: 'Taslak Hazırlanıyor', gonderildi: 'Karşı Tarafa Gönderildi', inceleme: 'Geri Dönüş İncelemede', onay: 'Metin Onaylandı',
  imza: 'İmza Aşamasında', imzalandi: 'İmzalandı', vazgecildi: 'Vazgeçildi', fesih: 'Feshedildi',
};
export const CT_BALL = { biz: 'Biz', avukat: 'Avukat', karsi: 'Karşı Taraf' };
export const CT_DEFAULT_TYPES = ['NDA', 'MoU'];
const TYPES_KEY = 'contract_types';

let _ready = null;
export function ensureContracts(s) {
  if (_ready) return _ready;
  _ready = (async () => {
    await s`CREATE TABLE IF NOT EXISTS contracts (id text PRIMARY KEY, data jsonb NOT NULL, created_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now())`;
    await s`CREATE TABLE IF NOT EXISTS contract_events (id bigserial PRIMARY KEY, contract_id text NOT NULL, stage text NOT NULL, ball text NOT NULL DEFAULT '', on_date date NOT NULL, note text NOT NULL DEFAULT '', by_email text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now())`;
    await s`CREATE INDEX IF NOT EXISTS contract_events_ix ON contract_events (contract_id, id)`;
    await s`CREATE TABLE IF NOT EXISTS contract_files (id bigserial PRIMARY KEY, contract_id text NOT NULL, event_id bigint, label text NOT NULL DEFAULT '', name text NOT NULL, size bigint NOT NULL DEFAULT 0, mime text NOT NULL DEFAULT '', pathname text NOT NULL UNIQUE, uploaded_by text NOT NULL DEFAULT '', uploaded_at timestamptz NOT NULL DEFAULT now())`;
    await s`CREATE TABLE IF NOT EXISTS contract_counter (id int PRIMARY KEY, n int NOT NULL)`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}
export function _reset() { _ready = null; }

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const multi = (v, max) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '');
export const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const date = (v) => (isDate(v) ? v : '');
export const ctCode = (n) => 'EKOSOZ-' + String(n).padStart(4, '0');
async function nextCode(s) {
  await s`INSERT INTO contract_counter (id, n) VALUES (1, 0) ON CONFLICT (id) DO NOTHING`;
  const r = await s`UPDATE contract_counter SET n = n + 1 WHERE id = 1 RETURNING n`; // atomik: silinen numara yeniden kullanılmaz
  return ctCode(r[0].n);
}

export async function listTypes(s) {
  const r = await s`SELECT data FROM config WHERE key = ${TYPES_KEY}`;
  const v = r[0] && r[0].data && r[0].data.types;
  return Array.isArray(v) && v.length ? v : [...CT_DEFAULT_TYPES];
}
const saveTypes = (s, types) => s`INSERT INTO config (key, data) VALUES (${TYPES_KEY}, ${JSON.stringify({ types })}::jsonb) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data`;

// Yalnızca bu alanlar saklanır; aşama bilgisi (stage, ball, since, round) olaylardan hesaplanır, istemciden alınmaz.
export function cleanContract(d, types) {
  const type = types.find((t) => t.toLocaleLowerCase('tr-TR') === text(d.type, 60).toLocaleLowerCase('tr-TR')) || '';
  return {
    type, company: text(d.company, 160), person: text(d.person, 120), subject: text(d.subject, 200),
    signedOn: date(d.signedOn), endsOn: d.openEnded ? '' : date(d.endsOn), openEnded: Boolean(d.openEnded), secrecyEndsOn: date(d.secrecyEndsOn),
    owner: text(d.owner, 120), signer: text(d.signer, 120), note: multi(d.note, 3000),
    sites: Array.isArray(d.sites) ? [...new Set(d.sites.filter((x) => typeof x === 'string' && x).map((x) => x.slice(0, 80)))].slice(0, 30) : [],
  };
}

const evShape = (r) => ({ id: String(r.id), stage: r.stage, ball: r.ball, date: r.d, note: r.note, by: r.by_name || r.by_email, at: r.at });
const events = (s, id) => s`SELECT e.id, e.stage, e.ball, to_char(e.on_date, 'YYYY-MM-DD') AS d, e.note, e.by_email, e.at, NULLIF(u.name, '') AS by_name
  FROM contract_events e LEFT JOIN users u ON u.email = e.by_email WHERE e.contract_id = ${id} ORDER BY e.on_date, e.id`;
const fileShape = (r) => ({ id: String(r.id), eventId: r.event_id ? String(r.event_id) : '', label: r.label, name: r.name, size: Number(r.size), mime: r.mime, uploadedBy: r.uploaded_by_name || r.uploaded_by, uploadedAt: r.uploaded_at });

// Güncel aşama: tarihe (aynı günde giriş sırasına) göre son olay; geçmiş tarihli sonradan girilen kayıt güncel aşamayı bozmaz.
// `since` = bekleme başlangıcı: aynı aşamada ve aynı kişide (top) süren son kayıt dizisinin ilk tarihi. Aşama değiştirmeden girilen not ya da
// hatırlatma (aynı aşama, aynı kişi) beklemeyi sıfırlamaz. `lastOn` = en son kaydın tarihi.
export function stateOf(list) {
  const last = list[list.length - 1];
  let i = list.length - 1;
  while (i > 0 && list[i - 1].stage === last.stage && list[i - 1].ball === last.ball) i--;
  return {
    stage: last ? last.stage : 'taslak', ball: last ? last.ball : '', since: last ? list[i].d : '', lastOn: last ? last.d : '',
    round: list.filter((e) => e.stage === 'gonderildi').length,
    signedEvent: [...list].reverse().find((e) => e.stage === 'imzalandi')?.d || '',
  };
}
async function refresh(s, id, user) {
  const st = stateOf(await events(s, id));
  const cur = await s`SELECT data FROM contracts WHERE id = ${id}`;
  const d = { ...cur[0].data, stage: st.stage, ball: st.ball, since: st.since, lastOn: st.lastOn, round: st.round };
  if (st.signedEvent && !d.signedOn) d.signedOn = st.signedEvent; // imza tarihi girilmediyse "İmzalandı" kaydının tarihi
  await s`UPDATE contracts SET data = ${JSON.stringify(d)}::jsonb, updated_by = ${user.email}, updated_at = now() WHERE id = ${id}`;
  return d;
}
function eventInput(b) {
  const stage = Object.prototype.hasOwnProperty.call(CT_STAGES, b.stage) ? b.stage : '';
  const closed = stage === 'imzalandi' || stage === 'vazgecildi' || stage === 'fesih';
  return { stage, ball: !closed && Object.prototype.hasOwnProperty.call(CT_BALL, b.ball) ? b.ball : '', date: date(b.date), note: multi(b.note, 1000) };
}
const addEvent = async (s, id, e, user) => (await s`INSERT INTO contract_events (contract_id, stage, ball, on_date, note, by_email) VALUES (${id}, ${e.stage}, ${e.ball}, ${e.date}::date, ${e.note}, ${user.email}) RETURNING id`)[0].id;
const label = (d) => [d.code, d.company].filter(Boolean).join(' · ');
const touch = (s, id, user) => s`UPDATE contracts SET updated_by = ${user.email}, updated_at = now() WHERE id = ${id}`;
const log = (user, action, id, d, summary) => logActivity({ actor: user.email, action, entity: 'sozlesme', entityId: id, entityName: label(d), summary });

export const contractExists = async (s, id) => { await ensureContracts(s); return (await s`SELECT 1 FROM contracts WHERE id = ${id}`).length > 0; };
export async function contractFileRow(s, id) {
  await ensureContracts(s);
  const r = await s`SELECT name, mime, pathname FROM contract_files WHERE id = ${id}::bigint`;
  return r[0] || null;
}

const out = (res, code, body) => { res.status(code).json(body); return true; };
const ownerOnly = (res) => out(res, 403, { error: 'Silme yetkisi yalnızca sahip hesaptadır' });

export async function handleContractQuery(req, res, user, s, q) {
  if (q.download !== undefined) return false; // indirme /api/files'ın indirme koluna aittir
  if (q.contracts === undefined && q.contract === undefined && q.cevent === undefined && q.cfile === undefined && q.ctypes === undefined) return false;
  await ensureContracts(s);

  if (req.method === 'GET' && q.contracts !== undefined) {
    // Son güncelleme: kayıt (bilgi, aşama, belge) hangi kişi tarafından en son ne zaman değiştirildi. Eskiden belge yüklemek kaydı
    // güncellemiyordu; o yüzden daha yeni bir belge varsa onun yükleyeni ve zamanı alınır.
    const rows = await s`SELECT c.id, c.data, (SELECT count(*)::int FROM contract_files f WHERE f.contract_id = c.id) AS files,
        l.at AS updated_at, COALESCE(NULLIF(u.name, ''), l.by_email) AS updated_by_name
      FROM contracts c
      CROSS JOIN LATERAL (SELECT x.at, x.by_email FROM (
        SELECT c.updated_at AS at, c.updated_by AS by_email
        UNION ALL SELECT f.uploaded_at, f.uploaded_by FROM contract_files f WHERE f.contract_id = c.id) x ORDER BY x.at DESC LIMIT 1) l
      LEFT JOIN users u ON u.email = l.by_email
      ORDER BY c.created_at DESC, c.id DESC`;
    // Aşama, bekleme başlangıcı ve tur her okumada kayıtlardan hesaplanır (eski kayıtlarda saklanan değer bayat olabilir).
    const evs = await s`SELECT contract_id, stage, ball, to_char(on_date, 'YYYY-MM-DD') AS d FROM contract_events ORDER BY on_date, id`;
    const byC = new Map();
    for (const e of evs) { if (!byC.has(e.contract_id)) byC.set(e.contract_id, []); byC.get(e.contract_id).push(e); }
    const live = (r) => { const l = byC.get(r.id); if (!l) return r.data; const st = stateOf(l); return { ...r.data, stage: st.stage, ball: st.ball, since: st.since, lastOn: st.lastOn, round: st.round }; };
    return out(res, 200, { contracts: rows.map((r) => ({ ...live(r), id: r.id, files: r.files, updatedAt: r.updated_at, updatedByName: r.updated_by_name || '' })), types: await listTypes(s), me: user.email, owner: Boolean(user.owner) });
  }

  if (q.ctypes !== undefined) {
    if (!user.owner) return out(res, 403, { error: 'Sözleşme türlerini yalnızca sahip hesap düzenler' });
    const types = await listTypes(s);
    if (req.method === 'POST') {
      const name = text((await readJson(req))?.name, 60);
      if (!name) return out(res, 400, { error: 'Tür adı girin' });
      if (types.some((t) => t.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))) return out(res, 409, { error: 'Bu tür zaten var' });
      const next = [...types, name]; await saveTypes(s, next);
      return out(res, 201, { types: next });
    }
    if (req.method === 'DELETE') {
      const name = String(q.ctypes);
      if (!types.includes(name)) return out(res, 404, { error: 'Tür bulunamadı' });
      const used = await s`SELECT 1 FROM contracts WHERE data->>'type' = ${name} LIMIT 1`;
      if (used.length) return out(res, 409, { error: 'Bu türde sözleşme var; silinemez' });
      const next = types.filter((t) => t !== name);
      if (!next.length) return out(res, 409, { error: 'En az bir tür kalmalı' });
      await saveTypes(s, next);
      return out(res, 200, { types: next });
    }
  }

  if (q.contract !== undefined) {
    const key = String(q.contract);
    if (req.method === 'POST' && key === 'new') {
      const b = (await readJson(req)) || {};
      const doc = cleanContract(b, await listTypes(s));
      if (!doc.type || !doc.company) return out(res, 400, { error: 'Sözleşme türü ve karşı taraf zorunlu' });
      const e = eventInput({ stage: b.stage || 'taslak', ball: b.ball, date: b.eventDate });
      if (!e.stage || !e.date) return out(res, 400, { error: 'Aşama ve tarih gerekli' });
      const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      doc.code = await nextCode(s);
      await s`INSERT INTO contracts (id, data, created_by, updated_by) VALUES (${id}, ${JSON.stringify(doc)}::jsonb, ${user.email}, ${user.email})`;
      const eventId = String(await addEvent(s, id, e, user)); // ilk aşamanın belgesi bu kayda bağlanır
      const d = await refresh(s, id, user);
      await log(user, 'olustur', id, d, `Sözleşme oluşturuldu (${d.type}) · ${CT_STAGES[d.stage]}`);
      return out(res, 201, { contract: { ...d, id }, eventId });
    }
    const found = await s`SELECT data FROM contracts WHERE id = ${key}`;
    if (!found.length) return out(res, 404, { error: 'Sözleşme bulunamadı' });
    const old = found[0].data;

    if (req.method === 'GET') {
      const files = await s`SELECT f.*, NULLIF(u.name, '') AS uploaded_by_name FROM contract_files f LEFT JOIN users u ON u.email = f.uploaded_by WHERE f.contract_id = ${key} ORDER BY f.id DESC`;
      const evl = await events(s, key), stn = evl.length ? stateOf(evl) : null;
      return out(res, 200, { contract: { ...old, ...(stn ? { stage: stn.stage, ball: stn.ball, since: stn.since, lastOn: stn.lastOn, round: stn.round } : {}), id: key }, events: evl.map(evShape), files: files.map(fileShape), types: await listTypes(s), owner: Boolean(user.owner), max: MAX_BYTES });
    }
    if (req.method === 'PUT') {
      const types = await listTypes(s);
      const doc = cleanContract((await readJson(req)) || {}, types.includes(old.type) ? types : [...types, old.type]);
      if (!doc.type || !doc.company) return out(res, 400, { error: 'Sözleşme türü ve karşı taraf zorunlu' });
      const next = { ...old, ...doc, code: old.code };
      await s`UPDATE contracts SET data = ${JSON.stringify(next)}::jsonb, updated_by = ${user.email}, updated_at = now() WHERE id = ${key}`;
      const d = await refresh(s, key, user);
      await log(user, 'guncelle', key, d, 'Sözleşme bilgileri güncellendi');
      return out(res, 200, { contract: { ...d, id: key } });
    }
    if (req.method === 'POST' && q.event !== undefined) {
      const e = eventInput((await readJson(req)) || {});
      if (!e.stage || !e.date) return out(res, 400, { error: 'Aşama ve tarih gerekli' });
      const eventId = await addEvent(s, key, e, user);
      const d = await refresh(s, key, user);
      await log(user, 'guncelle', key, d, `Aşama: ${CT_STAGES[e.stage]}${e.ball ? ' · top: ' + CT_BALL[e.ball] : ''}`);
      return out(res, 201, { contract: { ...d, id: key }, eventId: String(eventId) });
    }
    if (req.method === 'DELETE') {
      if (!user.owner) return ownerOnly(res);
      const tables = {
        contracts: rowsOf(await s`SELECT to_jsonb(t) AS r FROM contracts t WHERE id = ${key}`),
        contract_events: rowsOf(await s`SELECT to_jsonb(t) AS r FROM contract_events t WHERE contract_id = ${key}`),
        contract_files: rowsOf(await s`SELECT to_jsonb(t) AS r FROM contract_files t WHERE contract_id = ${key}`),
      };
      await trashPut(s, { kind: 'contract', title: `${label(old)} (${old.type})`, context: `${tables.contract_files.length} dosya`, tables, by: user.email });
      await s`DELETE FROM contract_events WHERE contract_id = ${key}`;
      await s`DELETE FROM contract_files WHERE contract_id = ${key}`;
      await s`DELETE FROM contracts WHERE id = ${key}`;
      await log(user, 'sil', key, old, 'Sözleşme silindi');
      return out(res, 200, { ok: true });
    }
  }

  // PUT ?cevent=ID {date}: yanlış girilen aşama tarihini düzeltir (yalnızca sahip). Güncel aşama ve tarih kayıtlardan yeniden hesaplanır.
  if (req.method === 'PUT' && q.cevent !== undefined) {
    if (!user.owner) return ownerOnly(res);
    const id = String(q.cevent);
    if (!/^\d+$/.test(id)) return out(res, 400, { error: 'id gerekli' });
    const nd = date(((await readJson(req)) || {}).date);
    if (!nd) return out(res, 400, { error: 'Geçerli bir tarih girin' });
    const r = await s`SELECT contract_id, stage, to_char(on_date, 'YYYY-MM-DD') AS d FROM contract_events WHERE id = ${id}::bigint`;
    if (!r.length) return out(res, 404, { error: 'Kayıt bulunamadı' });
    if (r[0].d !== nd) {
      await s`UPDATE contract_events SET on_date = ${nd}::date WHERE id = ${id}::bigint`;
      const d = await refresh(s, r[0].contract_id, user);
      const dmy = (v) => v.split('-').reverse().join('.');
      await log(user, 'guncelle', r[0].contract_id, d, `Aşama tarihi düzeltildi (${CT_STAGES[r[0].stage] || r[0].stage}): ${dmy(r[0].d)} → ${dmy(nd)}`);
    }
    return out(res, 200, { ok: true });
  }

  if (req.method === 'DELETE' && (q.cevent !== undefined || q.cfile !== undefined)) {
    if (!user.owner) return ownerOnly(res);
    const id = String(q.cevent !== undefined ? q.cevent : q.cfile);
    if (!/^\d+$/.test(id)) return out(res, 400, { error: 'id gerekli' });
    if (q.cevent !== undefined) {
      const r = await s`SELECT contract_id, stage FROM contract_events WHERE id = ${id}::bigint`;
      if (!r.length) return out(res, 404, { error: 'Kayıt bulunamadı' });
      const n = await s`SELECT count(*)::int AS n FROM contract_events WHERE contract_id = ${r[0].contract_id}`;
      if (n[0].n < 2) return out(res, 409, { error: 'Tek aşama kaydı silinemez' });
      await s`DELETE FROM contract_events WHERE id = ${id}::bigint`;
      await s`UPDATE contract_files SET event_id = NULL WHERE event_id = ${id}::bigint`;
      const d = await refresh(s, r[0].contract_id, user);
      await log(user, 'sil', r[0].contract_id, d, `Aşama kaydı silindi: ${CT_STAGES[r[0].stage] || r[0].stage}`);
      return out(res, 200, { ok: true });
    }
    const f = await s`SELECT * FROM contract_files WHERE id = ${id}::bigint`;
    if (!f.length) return out(res, 404, { error: 'Belge bulunamadı' });
    const c = await s`SELECT data FROM contracts WHERE id = ${f[0].contract_id}`;
    await trashPut(s, { kind: 'contractfile', title: f[0].label || f[0].name, context: [c[0]?.data?.code, f[0].name].filter(Boolean).join(' · '), tables: { contract_files: rowsOf(await s`SELECT to_jsonb(t) AS r FROM contract_files t WHERE id = ${id}::bigint`) }, by: user.email });
    await s`DELETE FROM contract_files WHERE id = ${id}::bigint`;
    await touch(s, f[0].contract_id, user);
    await log(user, 'dosya-sil', f[0].contract_id, c[0]?.data || {}, `Belge silindi: ${f[0].name}`);
    return out(res, 200, { ok: true });
  }

  res.setHeader('allow', 'GET, POST, PUT, DELETE');
  return out(res, 405, { error: 'Yöntem desteklenmiyor' });
}

// POST {action:'contractfile'}: tarayıcıdan Blob'a yüklenen belgenin kaydı.
export async function registerContractFile(res, user, s, b) {
  const cid = typeof b.contract === 'string' ? b.contract : '';
  if (!(await contractExists(s, cid))) return res.status(404).json({ error: 'Sözleşme bulunamadı' });
  const fname = cleanName(b.name), pathname = typeof b.pathname === 'string' ? b.pathname : '';
  if (!fname || !isAllowedName(fname)) return res.status(400).json({ error: 'Bu dosya türü desteklenmiyor (Excel, PDF, Word, JPG, PNG)' });
  if (!pathname.startsWith(`contracts/${cid}/`) || pathname.includes('..')) return res.status(400).json({ error: 'Geçersiz dosya yolu' });
  let meta;
  try { meta = await _deps.head(pathname); } catch { return res.status(400).json({ error: 'Yüklenen dosya bulunamadı' }); }
  if (meta.size > MAX_BYTES) { try { await _deps.del(pathname); } catch { /* yok say */ } return res.status(400).json({ error: 'Dosya 25 MB sınırını aşıyor' }); }
  let eventId = null;
  if (/^\d+$/.test(String(b.event || ''))) {
    const e = await s`SELECT 1 FROM contract_events WHERE id = ${String(b.event)}::bigint AND contract_id = ${cid}`;
    if (e.length) eventId = String(b.event);
  }
  const lbl = text(b.label, 160) || fname.replace(/\.[A-Za-z0-9]{1,8}$/, '');
  const r = await s`INSERT INTO contract_files (contract_id, event_id, label, name, size, mime, pathname, uploaded_by)
    VALUES (${cid}, ${eventId}::bigint, ${lbl}, ${fname}, ${meta.size}, ${TYPES[extOf(fname)] || meta.contentType || ''}, ${pathname}, ${user.email}) ON CONFLICT (pathname) DO NOTHING RETURNING id`;
  if (!r.length) return res.status(200).json({ ok: true, duplicate: true });
  await touch(s, cid, user);
  const c = await s`SELECT data FROM contracts WHERE id = ${cid}`;
  await log(user, 'dosya-ekle', cid, c[0].data, `Belge eklendi: ${lbl}`);
  return res.status(201).json({ ok: true, id: String(r[0].id) });
}
