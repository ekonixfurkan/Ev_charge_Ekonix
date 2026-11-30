// Teklif Takibi: otomatik teklif numarası, revizyonlar (R1, R2…), durum geçmişi, belgeler. /api/files üzerinden çalışır
// (Hobby planda işlev sayısı sınırlı). Giriş yapan herkes görür; yazmayı Kısıtlı rolde requireAuth engeller; silme yalnızca sahip.
// GET ?quotes=1 · GET ?quote=ID · POST ?quote=new · PUT ?quote=ID · DELETE ?quote=ID (sahip, Çöp Kutusu)
// POST ?quote=ID&rev=1 (yeni revizyon) · PUT ?quoterev=ID · DELETE ?quoterev=ID (sahip, Çöp Kutusu)
// POST ?quote=ID&status=1 · DELETE ?quoteevent=ID (sahip; yanlış durum kaydı) · POST ?quote=ID&link=1 {contractId}
// DELETE ?quotefile=ID (sahip, Çöp Kutusu) · belge kaydı: POST {action:'quotefile', quote, rev, name, pathname} · indirme: ?download=ID&quo=1
// Güncel durum ve tutar saklanmaz; her okumada durum kayıtlarından ve son revizyondan hesaplanır (geri almada bayatlamaz).
import { readJson } from './db.js';
import { logActivity } from './activity.js';
import { trashPut, rowsOf } from './trash.js';
import { isDate, ensureContracts } from './contracts.js';
import { _deps, MAX_BYTES, TYPES, cleanName, extOf, isAllowedName } from './files.js';

export const Q_STATUS = { hazirlaniyor: 'Hazırlanıyor', gonderildi: 'Gönderildi', gorusuluyor: 'Görüşülüyor', kabul: 'Kabul Edildi', red: 'Reddedildi' };
export const Q_REASONS = { fiyat: 'Fiyat', rakip: 'Rakip', ertelendi: 'Ertelendi', butce: 'Bütçe / Finansman', teknik: 'Teknik Uygunluk', yanit: 'Yanıt Yok', diger: 'Diğer' };
export const Q_CURRENCIES = ['USD', 'EUR', 'TRY'];

let _ready = null;
export function ensureQuotes(s) {
  if (_ready) return _ready;
  _ready = (async () => {
    await s`CREATE TABLE IF NOT EXISTS quotes (id text PRIMARY KEY, data jsonb NOT NULL, created_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now())`;
    await s`CREATE TABLE IF NOT EXISTS quote_revisions (id bigserial PRIMARY KEY, quote_id text NOT NULL, rev int NOT NULL, on_date date NOT NULL, amount numeric(16,2), currency text NOT NULL DEFAULT 'USD', valid_until date, note text NOT NULL DEFAULT '', by_email text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now())`;
    await s`CREATE INDEX IF NOT EXISTS quote_revisions_ix ON quote_revisions (quote_id, rev)`;
    await s`CREATE TABLE IF NOT EXISTS quote_events (id bigserial PRIMARY KEY, quote_id text NOT NULL, status text NOT NULL, reason text NOT NULL DEFAULT '', on_date date NOT NULL, note text NOT NULL DEFAULT '', by_email text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now())`;
    await s`CREATE INDEX IF NOT EXISTS quote_events_ix ON quote_events (quote_id, id)`;
    await s`CREATE TABLE IF NOT EXISTS quote_files (id bigserial PRIMARY KEY, quote_id text NOT NULL, rev_id bigint, label text NOT NULL DEFAULT '', name text NOT NULL, size bigint NOT NULL DEFAULT 0, mime text NOT NULL DEFAULT '', pathname text NOT NULL UNIQUE, uploaded_by text NOT NULL DEFAULT '', uploaded_at timestamptz NOT NULL DEFAULT now())`;
    await s`CREATE TABLE IF NOT EXISTS quote_counter (id int PRIMARY KEY, n int NOT NULL)`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}
export function _reset() { _ready = null; }

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const multi = (v, max) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '');
const date = (v) => (isDate(v) ? v : '');
export const qCode = (n) => 'EKOTKF-' + String(n).padStart(4, '0');
async function nextCode(s) {
  await s`INSERT INTO quote_counter (id, n) VALUES (1, 0) ON CONFLICT (id) DO NOTHING`;
  const r = await s`UPDATE quote_counter SET n = n + 1 WHERE id = 1 RETURNING n`; // atomik: silinen numara yeniden kullanılmaz
  return qCode(r[0].n);
}

// Yalnızca bu alanlar saklanır; numara, durum ve tutar istemciden alınmaz.
const cleanInfo = (d) => ({
  company: text(d.company, 160), person: text(d.person, 120), subject: text(d.subject, 200),
  owner: text(d.owner, 120), siteId: text(d.siteId, 80), note: multi(d.note, 3000),
});
// Tutar boş bırakılabilir (hazırlanırken); girildiyse 0 ile 1 trilyon arasında sayı olmalı.
function revInput(b) {
  const blank = b.amount === null || b.amount === undefined || b.amount === '';
  const n = blank ? null : Number(b.amount);
  return {
    date: date(b.date), amount: n === null ? null : Math.round(n * 100) / 100,
    badAmount: n !== null && !(Number.isFinite(n) && n >= 0 && n <= 1e12),
    currency: Q_CURRENCIES.includes(b.currency) ? b.currency : 'USD',
    validUntil: date(b.validUntil), note: multi(b.revNote ?? b.note, 1000),
  };
}
function revProblem(r) {
  if (!r.date) return 'Teklif tarihini girin';
  if (r.badAmount) return 'Tutar geçersiz';
  if (r.validUntil && r.validUntil < r.date) return 'Geçerlilik tarihi teklif tarihinden önce olamaz';
  return '';
}
function statusInput(b) {
  const status = Object.prototype.hasOwnProperty.call(Q_STATUS, b.status) ? b.status : '';
  return { status, reason: status === 'red' && Object.prototype.hasOwnProperty.call(Q_REASONS, b.reason) ? b.reason : '', date: date(b.date), note: multi(b.note, 1000) };
}
function statusProblem(e) {
  if (!e.status || !e.date) return 'Durum ve tarih gerekli';
  if (e.status === 'red' && !e.reason) return 'Reddedilme nedenini seçin';
  return '';
}

const num = (v) => (v === null || v === undefined ? null : Number(v));
const revShape = (r) => ({ id: String(r.id), rev: r.rev, date: r.d, amount: num(r.amount), currency: r.currency, validUntil: r.v || '', note: r.note, by: r.by_name || r.by_email, at: r.at });
const evShape = (r) => ({ id: String(r.id), status: r.status, reason: r.reason, date: r.d, note: r.note, by: r.by_name || r.by_email, at: r.at });
const revisions = (s, id) => s`SELECT r.id, r.rev, to_char(r.on_date, 'YYYY-MM-DD') AS d, r.amount, r.currency, to_char(r.valid_until, 'YYYY-MM-DD') AS v, r.note, r.by_email, r.at, NULLIF(u.name, '') AS by_name
  FROM quote_revisions r LEFT JOIN users u ON u.email = r.by_email WHERE r.quote_id = ${id} ORDER BY r.rev, r.id`;
const events = (s, id) => s`SELECT e.id, e.status, e.reason, to_char(e.on_date, 'YYYY-MM-DD') AS d, e.note, e.by_email, e.at, NULLIF(u.name, '') AS by_name
  FROM quote_events e LEFT JOIN users u ON u.email = e.by_email WHERE e.quote_id = ${id} ORDER BY e.on_date, e.id`;
const fileShape = (r) => ({ id: String(r.id), revId: r.rev_id ? String(r.rev_id) : '', label: r.label, name: r.name, size: Number(r.size), mime: r.mime, uploadedBy: r.uploaded_by_name || r.uploaded_by, uploadedAt: r.uploaded_at });

// Güncel durum: tarihe (aynı günde giriş sırasına) göre son kayıt. Güncel tutar: en yüksek numaralı revizyon.
export function summaryOf(revList, evList) {
  const r = revList[revList.length - 1], e = evList[evList.length - 1];
  return {
    status: e ? e.status : 'hazirlaniyor', since: e ? e.d : '', reason: e ? e.reason : '',
    rev: r ? r.rev : 0, date: r ? r.d : '', amount: r ? num(r.amount) : null, currency: r ? r.currency : 'USD', validUntil: r ? r.v || '' : '',
  };
}
async function quoteOf(s, id, data) { return { ...data, id, ...summaryOf(await revisions(s, id), await events(s, id)) }; }

const addRev = async (s, id, rev, r, user) => String((await s`INSERT INTO quote_revisions (quote_id, rev, on_date, amount, currency, valid_until, note, by_email)
  VALUES (${id}, ${rev}, ${r.date}::date, ${r.amount}, ${r.currency}, ${r.validUntil || null}::date, ${r.note}, ${user.email}) RETURNING id`)[0].id);
const addEvent = (s, id, e, user) => s`INSERT INTO quote_events (quote_id, status, reason, on_date, note, by_email) VALUES (${id}, ${e.status}, ${e.reason}, ${e.date}::date, ${e.note}, ${user.email})`;
const touch = (s, id, user) => s`UPDATE quotes SET updated_by = ${user.email}, updated_at = now() WHERE id = ${id}`;

// ---- İşlem Geçmişi: neyin neden neye döndüğü alan alan yazılır ----
export const money = (a, c) => (a === null || a === undefined ? '—' : `${Number(a).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${c}`);
const revName = (n) => (n ? `R${n}` : 'İlk teklif');
const dmy = (v) => (v ? v.split('-').reverse().join('.') : '—');
const label = (d) => [d.code, d.company].filter(Boolean).join(' · ');
const log = (user, action, id, d, summary, changes = null) => logActivity({ actor: user.email, action, entity: 'teklif', entityId: id, entityName: label(d), summary, changes });
const diff = (pairs) => pairs.filter(([, a, b]) => String(a) !== String(b)).map(([alan, eski, yeni]) => ({ alan, eski: eski || '—', yeni: yeni || '—' }));
const sumUp = (ch) => ch.map((c) => `${c.alan}: ${c.eski} → ${c.yeni}`).join('; ');

export const quoteExists = async (s, id) => { await ensureQuotes(s); return (await s`SELECT 1 FROM quotes WHERE id = ${id}`).length > 0; };
export async function quoteFileRow(s, id) {
  await ensureQuotes(s);
  const r = await s`SELECT name, mime, pathname FROM quote_files WHERE id = ${id}::bigint`;
  return r[0] || null;
}

const out = (res, code, body) => { res.status(code).json(body); return true; };
const ownerOnly = (res) => out(res, 403, { error: 'Silme yetkisi yalnızca sahip hesaptadır' });

export async function handleQuoteQuery(req, res, user, s, q) {
  if (q.download !== undefined) return false; // indirme /api/files'ın indirme koluna aittir
  if (q.quotes === undefined && q.quote === undefined && q.quoterev === undefined && q.quoteevent === undefined && q.quotefile === undefined) return false;
  await ensureQuotes(s);

  if (req.method === 'GET' && q.quotes !== undefined) {
    const rows = await s`SELECT t.id, t.data, t.updated_at, (SELECT count(*)::int FROM quote_files f WHERE f.quote_id = t.id) AS files FROM quotes t ORDER BY t.created_at DESC, t.id DESC`;
    const lastRev = await s`SELECT DISTINCT ON (quote_id) quote_id, rev, to_char(on_date, 'YYYY-MM-DD') AS d, amount, currency, to_char(valid_until, 'YYYY-MM-DD') AS v FROM quote_revisions ORDER BY quote_id, rev DESC, id DESC`;
    const lastEv = await s`SELECT DISTINCT ON (quote_id) quote_id, status, reason, to_char(on_date, 'YYYY-MM-DD') AS d FROM quote_events ORDER BY quote_id, on_date DESC, id DESC`;
    const R = new Map(lastRev.map((r) => [r.quote_id, [r]])), E = new Map(lastEv.map((e) => [e.quote_id, [e]]));
    return out(res, 200, { quotes: rows.map((r) => ({ ...r.data, id: r.id, files: r.files, updatedAt: r.updated_at, ...summaryOf(R.get(r.id) || [], E.get(r.id) || []) })), me: user.email, owner: Boolean(user.owner) });
  }

  if (q.quote !== undefined) {
    const key = String(q.quote);
    if (req.method === 'POST' && key === 'new') {
      const b = (await readJson(req)) || {};
      const info = cleanInfo(b);
      if (!info.company) return out(res, 400, { error: 'Firma zorunlu' });
      const r = revInput({ ...b, revNote: b.revNote || '' });   // teklifin genel notu revizyon notuna kopyalanmaz
      const e = statusInput({ status: b.status || 'hazirlaniyor', reason: b.reason, date: b.statusDate || b.date });
      const problem = revProblem(r) || statusProblem(e);
      if (problem) return out(res, 400, { error: problem });
      const id = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const doc = { ...info, code: await nextCode(s), revSeq: 0 };
      await s`INSERT INTO quotes (id, data, created_by, updated_by) VALUES (${id}, ${JSON.stringify(doc)}::jsonb, ${user.email}, ${user.email})`;
      const revId = await addRev(s, id, 0, r, user);
      await addEvent(s, id, e, user);
      await log(user, 'olustur', id, doc, `Teklif oluşturuldu · ${money(r.amount, r.currency)} · ${Q_STATUS[e.status]}`);
      return out(res, 201, { quote: await quoteOf(s, id, doc), revId });
    }
    const found = await s`SELECT data FROM quotes WHERE id = ${key}`;
    if (!found.length) return out(res, 404, { error: 'Teklif bulunamadı' });
    const old = found[0].data;

    if (req.method === 'GET') {
      const rv = await revisions(s, key), ev = await events(s, key);
      const files = await s`SELECT f.*, NULLIF(u.name, '') AS uploaded_by_name FROM quote_files f LEFT JOIN users u ON u.email = f.uploaded_by WHERE f.quote_id = ${key} ORDER BY f.id DESC`;
      // Bağlı sözleşme sonradan silinmiş olabilir: yalnızca duruyorsa gösterilir.
      let contract = null;
      if (old.contractId) {
        await ensureContracts(s);
        const c = await s`SELECT data FROM contracts WHERE id = ${old.contractId}`;
        if (c.length) contract = { id: old.contractId, code: c[0].data.code };
      }
      return out(res, 200, { quote: { ...old, id: key, ...summaryOf(rv, ev) }, revisions: rv.map(revShape), events: ev.map(evShape), files: files.map(fileShape), contract, owner: Boolean(user.owner), max: MAX_BYTES });
    }

    if (req.method === 'PUT') {
      const info = cleanInfo((await readJson(req)) || {});
      if (!info.company) return out(res, 400, { error: 'Firma zorunlu' });
      const next = { ...old, ...info };
      await s`UPDATE quotes SET data = ${JSON.stringify(next)}::jsonb, updated_by = ${user.email}, updated_at = now() WHERE id = ${key}`;
      // Geçmişte proje kimliği değil kodu görünsün.
      const siteName = async (sid) => {
        if (!sid) return '';
        try { const p = await s`SELECT data->>'code' AS code, data->>'name' AS name FROM sites WHERE id = ${sid}`; return p[0]?.code || p[0]?.name || sid; } catch { return sid; }
      };
      const moved = old.siteId !== next.siteId ? [['Proje', await siteName(old.siteId), await siteName(next.siteId)]] : [];
      const changes = diff([['Firma', old.company, next.company], ['İlgili Kişi', old.person, next.person], ['Konu', old.subject, next.subject], ['Sorumlu', old.owner, next.owner], ...moved, ['Not', old.note, next.note]]);
      if (changes.length) await log(user, 'guncelle', key, next, sumUp(changes), changes);
      return out(res, 200, { quote: await quoteOf(s, key, next) });
    }

    if (req.method === 'POST' && q.rev !== undefined) {
      const b = (await readJson(req)) || {};
      const r = revInput(b);
      const e = statusInput({ status: b.status === 'gonderildi' ? 'gonderildi' : 'hazirlaniyor', date: r.date });
      const problem = revProblem(r);
      if (problem) return out(res, 400, { error: problem });
      const before = summaryOf(await revisions(s, key), await events(s, key));
      // Revizyon numarası geri gitmez: silinen R2'nin numarası yeniden verilmez (müşteriye gitmiş olabilir).
      const seq = (await s`UPDATE quotes SET data = jsonb_set(data, '{revSeq}', to_jsonb(COALESCE((data->>'revSeq')::int, 0) + 1)) WHERE id = ${key} RETURNING (data->>'revSeq')::int AS n`)[0].n;
      const revId = await addRev(s, key, seq, r, user);
      e.note = `R${seq}`;
      await addEvent(s, key, e, user);
      await touch(s, key, user);
      const changes = diff([['Tutar', money(before.amount, before.currency), money(r.amount, r.currency)], ['Geçerlilik', dmy(before.validUntil), dmy(r.validUntil)], ['Durum', Q_STATUS[before.status], Q_STATUS[e.status]]]);
      await log(user, 'guncelle', key, old, `Yeni revizyon R${seq} · ${money(r.amount, r.currency)}`, changes);
      return out(res, 201, { quote: await quoteOf(s, key, { ...old, revSeq: seq }), revId });
    }

    if (req.method === 'POST' && q.status !== undefined) {
      const e = statusInput((await readJson(req)) || {});
      const problem = statusProblem(e);
      if (problem) return out(res, 400, { error: problem });
      const before = summaryOf(await revisions(s, key), await events(s, key));
      await addEvent(s, key, e, user);
      await touch(s, key, user);
      const name = Q_STATUS[e.status] + (e.reason ? ` (${Q_REASONS[e.reason]})` : '');
      await log(user, 'guncelle', key, old, `Durum: ${Q_STATUS[before.status]} → ${name}`, [{ alan: 'Durum', eski: Q_STATUS[before.status], yeni: name }]);
      return out(res, 201, { quote: await quoteOf(s, key, old) });
    }

    if (req.method === 'POST' && q.link !== undefined) {
      const cid = text((await readJson(req))?.contractId, 80);
      await ensureContracts(s);
      const c = cid ? await s`SELECT data FROM contracts WHERE id = ${cid}` : [];
      if (!c.length) return out(res, 404, { error: 'Sözleşme bulunamadı' });
      await s`UPDATE quotes SET data = jsonb_set(data, '{contractId}', to_jsonb(${cid}::text)), updated_by = ${user.email}, updated_at = now() WHERE id = ${key}`;
      await log(user, 'guncelle', key, old, `Sözleşme açıldı: ${c[0].data.code}`);
      return out(res, 200, { ok: true });
    }

    if (req.method === 'DELETE') {
      if (!user.owner) return ownerOnly(res);
      const tables = {
        quotes: rowsOf(await s`SELECT to_jsonb(t) AS r FROM quotes t WHERE id = ${key}`),
        quote_revisions: rowsOf(await s`SELECT to_jsonb(t) AS r FROM quote_revisions t WHERE quote_id = ${key}`),
        quote_events: rowsOf(await s`SELECT to_jsonb(t) AS r FROM quote_events t WHERE quote_id = ${key}`),
        quote_files: rowsOf(await s`SELECT to_jsonb(t) AS r FROM quote_files t WHERE quote_id = ${key}`),
      };
      await trashPut(s, { kind: 'quote', title: label(old), context: `${tables.quote_files.length} dosya`, tables, by: user.email });
      await s`DELETE FROM quote_revisions WHERE quote_id = ${key}`;
      await s`DELETE FROM quote_events WHERE quote_id = ${key}`;
      await s`DELETE FROM quote_files WHERE quote_id = ${key}`;
      await s`DELETE FROM quotes WHERE id = ${key}`;
      await log(user, 'sil', key, old, 'Teklif silindi');
      return out(res, 200, { ok: true });
    }
  }

  if (q.quoterev !== undefined || q.quoteevent !== undefined || q.quotefile !== undefined) {
    const id = String(q.quoterev ?? q.quoteevent ?? q.quotefile);
    if (!/^\d+$/.test(id)) return out(res, 400, { error: 'id gerekli' });

    if (q.quoterev !== undefined && req.method === 'PUT') {
      const cur = await s`SELECT quote_id, rev, to_char(on_date, 'YYYY-MM-DD') AS d, amount, currency, to_char(valid_until, 'YYYY-MM-DD') AS v, note FROM quote_revisions WHERE id = ${id}::bigint`;
      if (!cur.length) return out(res, 404, { error: 'Revizyon bulunamadı' });
      const was = cur[0], r = revInput((await readJson(req)) || {});
      const problem = revProblem(r);
      if (problem) return out(res, 400, { error: problem });
      await s`UPDATE quote_revisions SET on_date = ${r.date}::date, amount = ${r.amount}, currency = ${r.currency}, valid_until = ${r.validUntil || null}::date, note = ${r.note} WHERE id = ${id}::bigint`;
      await touch(s, was.quote_id, user);
      const changes = diff([['Teklif Tarihi', dmy(was.d), dmy(r.date)], ['Tutar', money(num(was.amount), was.currency), money(r.amount, r.currency)], ['Geçerlilik', dmy(was.v), dmy(r.validUntil)], ['Revizyon Notu', was.note, r.note]])
        .map((c) => ({ ...c, alan: `${revName(was.rev)}: ${c.alan}` }));
      const t = await s`SELECT data FROM quotes WHERE id = ${was.quote_id}`;
      if (changes.length) await log(user, 'guncelle', was.quote_id, t[0]?.data || {}, sumUp(changes), changes);
      return out(res, 200, { ok: true });
    }

    if (req.method === 'DELETE') {
      if (!user.owner) return ownerOnly(res);
      if (q.quoteevent !== undefined) {
        const r = await s`SELECT quote_id, status FROM quote_events WHERE id = ${id}::bigint`;
        if (!r.length) return out(res, 404, { error: 'Kayıt bulunamadı' });
        const n = await s`SELECT count(*)::int AS n FROM quote_events WHERE quote_id = ${r[0].quote_id}`;
        if (n[0].n < 2) return out(res, 409, { error: 'Tek durum kaydı silinemez' });
        await s`DELETE FROM quote_events WHERE id = ${id}::bigint`;
        const t = await s`SELECT data FROM quotes WHERE id = ${r[0].quote_id}`;
        await log(user, 'sil', r[0].quote_id, t[0]?.data || {}, `Durum kaydı silindi: ${Q_STATUS[r[0].status] || r[0].status}`);
        return out(res, 200, { ok: true });
      }
      if (q.quoterev !== undefined) {
        const r = await s`SELECT quote_id, rev, amount, currency FROM quote_revisions WHERE id = ${id}::bigint`;
        if (!r.length) return out(res, 404, { error: 'Revizyon bulunamadı' });
        const n = await s`SELECT count(*)::int AS n FROM quote_revisions WHERE quote_id = ${r[0].quote_id}`;
        if (n[0].n < 2) return out(res, 409, { error: 'Tek revizyon silinemez; teklifi silin' });
        const t = await s`SELECT data FROM quotes WHERE id = ${r[0].quote_id}`;
        const tables = {
          quote_revisions: rowsOf(await s`SELECT to_jsonb(t) AS r FROM quote_revisions t WHERE id = ${id}::bigint`),
          quote_files: rowsOf(await s`SELECT to_jsonb(t) AS r FROM quote_files t WHERE rev_id = ${id}::bigint`),
        };
        await trashPut(s, { kind: 'quoterev', title: `${t[0]?.data?.code || ''} ${revName(r[0].rev)}`.trim(), context: `${money(num(r[0].amount), r[0].currency)} · ${tables.quote_files.length} dosya`, tables, by: user.email });
        await s`DELETE FROM quote_files WHERE rev_id = ${id}::bigint`;
        await s`DELETE FROM quote_revisions WHERE id = ${id}::bigint`;
        await log(user, 'sil', r[0].quote_id, t[0]?.data || {}, `Revizyon silindi: ${revName(r[0].rev)} · ${money(num(r[0].amount), r[0].currency)}`);
        return out(res, 200, { ok: true });
      }
      const f = await s`SELECT * FROM quote_files WHERE id = ${id}::bigint`;
      if (!f.length) return out(res, 404, { error: 'Belge bulunamadı' });
      const t = await s`SELECT data FROM quotes WHERE id = ${f[0].quote_id}`;
      await trashPut(s, { kind: 'quotefile', title: f[0].label || f[0].name, context: [t[0]?.data?.code, f[0].name].filter(Boolean).join(' · '), tables: { quote_files: rowsOf(await s`SELECT to_jsonb(t) AS r FROM quote_files t WHERE id = ${id}::bigint`) }, by: user.email });
      await s`DELETE FROM quote_files WHERE id = ${id}::bigint`;
      await log(user, 'dosya-sil', f[0].quote_id, t[0]?.data || {}, `Belge silindi: ${f[0].name}`);
      return out(res, 200, { ok: true });
    }
  }

  res.setHeader('allow', 'GET, POST, PUT, DELETE');
  return out(res, 405, { error: 'Yöntem desteklenmiyor' });
}

// POST {action:'quotefile'}: tarayıcıdan Blob'a yüklenen belgenin kaydı.
export async function registerQuoteFile(res, user, s, b) {
  const qid = typeof b.quote === 'string' ? b.quote : '';
  if (!(await quoteExists(s, qid))) return res.status(404).json({ error: 'Teklif bulunamadı' });
  const fname = cleanName(b.name), pathname = typeof b.pathname === 'string' ? b.pathname : '';
  if (!fname || !isAllowedName(fname)) return res.status(400).json({ error: 'Bu dosya türü desteklenmiyor (Excel, PDF, Word, JPG, PNG)' });
  if (!pathname.startsWith(`quotes/${qid}/`) || pathname.includes('..')) return res.status(400).json({ error: 'Geçersiz dosya yolu' });
  let meta;
  try { meta = await _deps.head(pathname); } catch { return res.status(400).json({ error: 'Yüklenen dosya bulunamadı' }); }
  if (meta.size > MAX_BYTES) { try { await _deps.del(pathname); } catch { /* yok say */ } return res.status(400).json({ error: 'Dosya 25 MB sınırını aşıyor' }); }
  let revId = null;
  if (/^\d+$/.test(String(b.rev || ''))) {
    const r = await s`SELECT 1 FROM quote_revisions WHERE id = ${String(b.rev)}::bigint AND quote_id = ${qid}`;
    if (r.length) revId = String(b.rev);
  }
  const lbl = text(b.label, 160) || fname.replace(/\.[A-Za-z0-9]{1,8}$/, '');
  const r = await s`INSERT INTO quote_files (quote_id, rev_id, label, name, size, mime, pathname, uploaded_by)
    VALUES (${qid}, ${revId}::bigint, ${lbl}, ${fname}, ${meta.size}, ${TYPES[extOf(fname)] || meta.contentType || ''}, ${pathname}, ${user.email}) ON CONFLICT (pathname) DO NOTHING RETURNING id`;
  if (!r.length) return res.status(200).json({ ok: true, duplicate: true });
  const t = await s`SELECT data FROM quotes WHERE id = ${qid}`;
  await log(user, 'dosya-ekle', qid, t[0].data, `Belge eklendi: ${lbl}`);
  return res.status(201).json({ ok: true, id: String(r[0].id) });
}
