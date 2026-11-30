// Zamanlı Analiz: planlar, ölçümler ve zamanlayıcı. api/olcum.js (Vercel Schedules) ve api/sites.js (?za=…, yalnızca sahip) kullanır.
// ŞU AN DENEME AŞAMASI: TomTom'un saklama koşulları ve kotası doğrulanmadı; TRIAL sınırları bu yüzden sunucuda zorunludur.
import { put, get } from '@vercel/blob';
import { sql, ensureSchema } from './db.js';
import { searchStations, stationAvailability, openKey, validArea } from './tomtom.js';

export const TRIAL = { maxSlots: 48, intervals: [30, 60], maxStations: 10, monthCap: 2500 };
const TR_OFFSET = 3 * 3600e3;          // Türkiye saati (UTC+3, yaz saati yok)
const EARLY = 60e3;                    // zamanlayıcı birkaç saniye erken gelirse de o ölçüm sayılır
const NOTE_PATH = 'monitor/durum.json';
export const _deps = { sql, ensureSchema, put, get, fetch: (...a) => fetch(...a), now: () => Date.now() };

export async function tomtomKey(s) {
  if (process.env.TOMTOM_API_KEY) return { key: process.env.TOMTOM_API_KEY, source: 'env' };
  const r = await s`SELECT data FROM config WHERE key = 'tomtom_key'`;
  const key = r[0] ? openKey(r[0].data) : '';
  return { key, source: key ? 'db' : '' };
}

// ---- Tablolar ----
let _ready = null;
export function ensureMonitor(s) {
  if (_ready) return _ready;
  _ready = (async () => {
    await s`CREATE TABLE IF NOT EXISTS za_plans (
      id bigserial PRIMARY KEY,
      created_by text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      status text NOT NULL DEFAULT 'active',
      reason text NOT NULL DEFAULT '',
      stopped_at timestamptz,
      data jsonb NOT NULL,
      stations jsonb NOT NULL
    )`;
    await s`CREATE TABLE IF NOT EXISTS za_samples (
      plan_id bigint NOT NULL,
      slot timestamptz NOT NULL,
      taken_at timestamptz NOT NULL DEFAULT now(),
      source text NOT NULL DEFAULT '',
      ok boolean NOT NULL DEFAULT false,
      requests integer NOT NULL DEFAULT 0,
      error text NOT NULL DEFAULT '',
      vals jsonb,
      PRIMARY KEY (plan_id, slot)
    )`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}
export const resetForTests = () => { _ready = null; _logReady = null; };

// ---- Kullanım dökümü: her TomTom isteği kimin, hangi proje için, ne amaçla yaptığıyla kaydedilir ----
let _logReady = null;
export function ensureUsageLog(s) {
  if (_logReady) return _logReady;
  _logReady = (async () => {
    await s`CREATE TABLE IF NOT EXISTS tomtom_log (
      id bigserial PRIMARY KEY,
      at timestamptz NOT NULL DEFAULT now(),
      user_email text NOT NULL DEFAULT '',
      site_id text NOT NULL DEFAULT '',
      kind text NOT NULL DEFAULT '',
      requests integer NOT NULL DEFAULT 0
    )`;
    await s`CREATE INDEX IF NOT EXISTS tomtom_log_at_ix ON tomtom_log (at)`;
  })().catch((e) => { _logReady = null; throw e; });
  return _logReady;
}

// ---- TomTom istek sayacı (günlük: anlık analizle ortak; aylık: bu sistemin bu ay yaptığı bütün istekler) ----
// who: { kind: 'anlik' | 'zamanli' | 'anahtar', user, siteId }
export async function addUsage(s, n, who = {}) {
  const now = new Date(_deps.now()).toISOString(), day = now.slice(0, 10), month = now.slice(0, 7);
  await s`INSERT INTO config (key, data) VALUES ('tomtom_usage', ${JSON.stringify({ day, n })}::jsonb)
    ON CONFLICT (key) DO UPDATE SET data = jsonb_build_object('day', ${day}::text, 'n', (CASE WHEN config.data->>'day' = ${day} THEN (config.data->>'n')::int ELSE 0 END) + ${n}::int)`;
  await s`INSERT INTO config (key, data) VALUES ('tomtom_month', ${JSON.stringify({ month, n })}::jsonb)
    ON CONFLICT (key) DO UPDATE SET data = jsonb_build_object('month', ${month}::text, 'n', (CASE WHEN config.data->>'month' = ${month} THEN (config.data->>'n')::int ELSE 0 END) + ${n}::int)`;
  try {   // döküm yazılamasa da sayaç ve analiz bozulmaz (fark raporda "dökümü olmayan" görünür)
    await ensureUsageLog(s);
    await s`INSERT INTO tomtom_log (at, user_email, site_id, kind, requests) VALUES (${now}, ${String(who.user || '')}, ${String(who.siteId || '').slice(0, 80)}, ${String(who.kind || '')}, ${n})`;
  } catch { /* yok say */ }
}

// ---- Kullanım raporu ve tahmini tutar ayarı (ay = UTC ayı, aylık sayaçla aynı) ----
async function billing(s) {
  const r = await s`SELECT data FROM config WHERE key = 'tomtom_billing'`;
  const d = r[0]?.data || {};
  return { quota: d.quota ?? null, price: d.price ?? null };
}
export async function saveBilling(s, body) {
  const read = (v, max, whole) => {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(String(v).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > max || (whole && !Number.isInteger(n))) throw fail(400, 'Geçersiz hak ya da fiyat değeri');
    return n;
  };
  const d = { quota: read(body?.quota, 1e8, true), price: read(body?.price, 1000, false) };
  await s`INSERT INTO config (key, data) VALUES ('tomtom_billing', ${JSON.stringify(d)}::jsonb) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data`;
  return d;
}
export async function usageReport(s, wanted) {
  await ensureUsageLog(s);
  const nowMonth = new Date(_deps.now()).toISOString().slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(String(wanted || '')) ? String(wanted) : nowMonth;
  const rows = await s`SELECT site_id, user_email, kind, sum(requests)::int AS n, max(at) AS last FROM tomtom_log
    WHERE to_char(at AT TIME ZONE 'UTC', 'YYYY-MM') = ${month} GROUP BY site_id, user_email, kind`;
  const months = (await s`SELECT DISTINCT to_char(at AT TIME ZONE 'UTC', 'YYYY-MM') AS m FROM tomtom_log`).map((r) => r.m);
  const names = {};
  try {
    const u = await s`SELECT email, name FROM users WHERE email = ANY(${[...new Set(rows.map((r) => r.user_email))]}::text[])`;
    for (const x of u) names[x.email] = x.name || '';
  } catch { /* users tablosu yoksa e-posta gösterilir */ }
  const group = (field) => {
    const map = new Map();
    for (const r of rows) {
      const k = r[field];
      const g = map.get(k) || { key: k, anlik: 0, zamanli: 0, other: 0, requests: 0, lastAt: 0 };
      g[r.kind === 'anlik' ? 'anlik' : r.kind === 'zamanli' ? 'zamanli' : 'other'] += r.n;
      g.requests += r.n;
      g.lastAt = Math.max(g.lastAt, new Date(r.last).getTime());
      map.set(k, g);
    }
    return [...map.values()].sort((a, b) => b.requests - a.requests);
  };
  const logged = rows.reduce((a, r) => a + r.n, 0);
  const current = month === nowMonth;
  // Bu ayın toplamı sayaçtan gelir (döküm eklenmeden önceki istekleri de içerir); eski aylarda yalnızca döküm vardır.
  const total = current ? Math.max(await monthUsed(s), logged) : logged;
  return {
    month, current, months: [...new Set([nowMonth, ...months])].sort().reverse(),
    total, logged, untracked: total - logged, cap: TRIAL.monthCap,
    bySite: group('site_id'), byUser: group('user_email').map((g) => ({ ...g, name: names[g.key] || '' })),
    billing: await billing(s),
  };
}
export async function monthUsed(s) {
  const r = await s`SELECT data FROM config WHERE key = 'tomtom_month'`;
  return r[0]?.data?.month === new Date(_deps.now()).toISOString().slice(0, 7) ? Number(r[0].data.n) || 0 : 0;
}

// ---- Veritabanı dışındaki not: aktif plan yokken zamanlayıcı Neon'u hiç uyandırmaz ----
async function readNote() {
  try {
    const r = await _deps.get(NOTE_PATH, { access: 'private', useCache: false });
    if (!r?.stream) return null;
    const d = await new Response(r.stream).json();
    return Number.isFinite(d?.from) && Number.isFinite(d?.until) ? d : null;
  } catch { return null; }   // okunamazsa güvenli yol: veritabanına bakılır
}
export async function writeNote(s) {
  const rows = await s`SELECT data FROM za_plans WHERE status = 'active'`;
  const first = rows.map((r) => r.data.slots[0]), last = rows.map((r) => r.data.slots[r.data.slots.length - 1]);
  const note = rows.length ? { from: Math.min(...first), until: Math.max(...last) } : { from: 0, until: 0 };
  try { await _deps.put(NOTE_PATH, JSON.stringify(note), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' }); }
  catch { /* not yazılamazsa zamanlayıcı eski nota ya da veritabanına bakar */ }
  return note;
}

// ---- Ölçüm saatleri: seçilen günlerde ve saat aralığında; geçmiş saatler atlanır, deneme sınırı kadar alınır ----
export function buildSlots({ from, to, h1, h2, every }, now) {
  const day = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v)); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  const a = day(from), b = day(to), out = [];
  if (!(a <= b) || (b - a) / 86400e3 > 30 || !(h1 >= 0 && h2 <= 24 && h2 > h1) || !(every > 0)) return out;
  for (let d = a; d <= b && out.length < TRIAL.maxSlots; d += 86400e3) {
    for (let min = h1 * 60; min < h2 * 60 && out.length < TRIAL.maxSlots; min += every) {
      const at = d + min * 60e3 - TR_OFFSET;
      if (at + every * 60e3 > now) out.push(at);   // içinde bulunulan aralık dahil
    }
  }
  return out;
}

const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const fail = (status, message) => Object.assign(new Error(message), { http: status });
const tomtomMessage = (e) => (e?.status === 401 || e?.status === 403 ? 'TomTom anahtarı geçersiz veya yetkisiz' : e?.status === 429 ? 'TomTom kotası doldu' : 'TomTom verisi alınamadı');

async function findStations(s, key, area, who) {
  let found;
  try { found = await searchStations({ ...area, key, f: _deps.fetch }); }
  catch (e) { await addUsage(s, 1, who); throw fail(502, tomtomMessage(e)); }
  await addUsage(s, 1, who);
  return found;
}
async function prepare(s, body) {
  const area = validArea(body || {});
  if (!area) throw fail(400, 'Geçersiz konum veya yarıçap (500–5000 m)');
  const { key } = await tomtomKey(s);
  if (!key) throw fail(503, 'TomTom anahtarı tanımlı değil; sahip hesap Rakip Analizi sekmesinden girebilir');
  return { area, key };
}
function checkTimes(body, now) {
  const every = Number(body?.every), h1 = Number(body?.h1), h2 = Number(body?.h2);
  if (!TRIAL.intervals.includes(every)) throw fail(400, 'Deneme aşamasında ölçüm sıklığı 30 ya da 60 dakika olabilir');
  const slots = buildSlots({ from: body.from, to: body.to, h1, h2, every }, now);
  if (!slots.length) throw fail(400, 'Seçilen tarih ve saatlerde yapılacak ölçüm yok');
  return { every, h1, h2, from: String(body.from), to: String(body.to), slots };
}
async function guard(s, requests) {
  const active = await s`SELECT count(*)::int AS n FROM za_plans WHERE status = 'active'`;
  if (active[0].n) throw fail(409, 'Deneme aşamasında aynı anda tek zamanlı analiz çalışabilir. Önce süren analizi durdurun.');
  const used = await monthUsed(s);
  if (used + requests > TRIAL.monthCap) throw fail(429, 'Bu ayın TomTom istek sınırı bu plan için yetmiyor');
}

// Başlatmadan önce: bölgede kaç istasyon var, kaçında canlı doluluk verisi var (1 TomTom isteği)
export async function previewPlan(s, body, user) {
  await settle(s);
  checkTimes(body, _deps.now());
  const { area, key } = await prepare(s, body);
  await guard(s, 1);
  const f = await findStations(s, key, area, { kind: 'zamanli', user: user?.email, siteId: clip(body.siteId, 80) });
  return { found: f.total, listed: f.stations.length, live: f.live.length, tracked: Math.min(f.live.length, TRIAL.maxStations) };
}

export async function createPlan(s, user, body) {
  await settle(s);
  const times = checkTimes(body, _deps.now());
  const { area, key } = await prepare(s, body);
  await guard(s, 1 + times.slots.length);
  const f = await findStations(s, key, area, { kind: 'zamanli', user: user.email, siteId: clip(body.siteId, 80) });
  const stations = f.live.slice(0, TRIAL.maxStations);
  if (!stations.length) throw fail(422, 'Bu bölgede canlı doluluk verisi olan istasyon bulunamadı');
  const cap = times.slots.length * stations.length;
  await guard(s, cap);
  const data = {
    label: clip(body.label, 120) || `${area.lat.toFixed(5)}, ${area.lon.toFixed(5)}`, siteId: clip(body.siteId, 80),
    ...area, ...times, found: f.total, live: f.live.length, cap,
  };
  const r = await s`INSERT INTO za_plans (created_by, data, stations) VALUES (${user.email}, ${JSON.stringify(data)}::jsonb, ${JSON.stringify(stations)}::jsonb) RETURNING id`;
  await writeNote(s);
  await runDue({ source: 'baslangic', skipNote: true });   // saati gelmişse ilk ölçüm hemen alınır
  return { id: String(r[0].id) };
}

// Süresi biten planları kapatır
async function settle(s) {
  await ensureMonitor(s);
  const now = _deps.now();
  const rows = await s`SELECT id, data FROM za_plans WHERE status = 'active'`;
  let changed = false;
  for (const r of rows) {
    const last = r.data.slots[r.data.slots.length - 1];
    const taken = await s`SELECT 1 FROM za_samples WHERE plan_id = ${r.id} AND slot = ${new Date(last).toISOString()}`;
    if (taken.length || now >= last + r.data.every * 60e3) { await s`UPDATE za_plans SET status = 'done' WHERE id = ${r.id} AND status = 'active'`; changed = true; }
  }
  if (changed) await writeNote(s);
}

async function stopPlanWith(s, id, reason) {
  await s`UPDATE za_plans SET status = 'stopped', reason = ${reason}, stopped_at = now() WHERE id = ${id} AND status = 'active'`;
}

// Bir planın saati gelen ölçümünü alır. Aynı saat iki kez ölçülmez (önce satır ayrılır).
async function takeSample(s, plan, slot, key, source) {
  const n = plan.stations.length, iso = new Date(slot).toISOString();
  const spent = await s`SELECT coalesce(sum(requests), 0)::int AS n FROM za_samples WHERE plan_id = ${plan.id}`;
  if (spent[0].n + n > plan.data.cap) { await stopPlanWith(s, plan.id, 'Planın istek tavanına ulaşıldı'); return 'cap'; }
  if (await monthUsed(s) + n > TRIAL.monthCap) { await stopPlanWith(s, plan.id, 'Aylık TomTom istek sınırına ulaşıldı'); return 'month'; }
  const claim = await s`INSERT INTO za_samples (plan_id, slot, source, requests) VALUES (${plan.id}, ${iso}, ${source}, ${n}) ON CONFLICT DO NOTHING RETURNING slot`;
  if (!claim.length) return 'taken';
  await addUsage(s, n, { kind: 'zamanli', user: plan.created_by, siteId: plan.data.siteId });
  const errors = [];
  const vals = await Promise.all(plan.stations.map(async (st) => {
    try {
      const a = await stationAvailability(st.availabilityId, key, _deps.fetch);
      return [a.available, a.occupied, a.reserved, a.outOfService, a.unknown, a.total];
    } catch (e) { errors.push(e); return null; }
  }));
  const ok = vals.some(Boolean);
  await s`UPDATE za_samples SET ok = ${ok}, vals = ${JSON.stringify(vals)}::jsonb, error = ${errors.length ? tomtomMessage(errors[0]) : ''}, taken_at = ${new Date(_deps.now()).toISOString()} WHERE plan_id = ${plan.id} AND slot = ${iso}`;
  // Anahtar ya da kota hatasında boşuna istek harcanmaz; art arda 3 başarısız ölçümde de durur.
  const hard = errors.find((e) => [401, 403, 429].includes(e?.status));
  if (!ok && hard) { await stopPlanWith(s, plan.id, tomtomMessage(hard)); return 'error'; }
  const lastThree = await s`SELECT ok FROM za_samples WHERE plan_id = ${plan.id} ORDER BY slot DESC LIMIT 3`;
  if (lastThree.length === 3 && lastThree.every((x) => !x.ok)) await stopPlanWith(s, plan.id, 'Art arda 3 ölçüm başarısız oldu');
  return ok ? 'ok' : 'error';
}

// Zamanlayıcının işi. Aktif plan yoksa veritabanına hiç bağlanmadan döner.
export async function runDue({ source = 'zamanlayici', skipNote = false } = {}) {
  const now = _deps.now();
  if (!skipNote) {
    const note = await readNote();
    if (note && (!note.until || now > note.until + 2 * 3600e3 || now < note.from - EARLY)) return { skipped: true };
  }
  await _deps.ensureSchema();
  const s = _deps.sql();
  await ensureMonitor(s);
  if (source === 'zamanlayici') await s`INSERT INTO config (key, data) VALUES ('za_tick', ${JSON.stringify({ at: new Date(now).toISOString() })}::jsonb) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data`;
  const plans = await s`SELECT id, created_by, data, stations FROM za_plans WHERE status = 'active'`;
  const results = [];
  for (const plan of plans) {
    // Yalnızca içinde bulunulan aralığın ölçümü alınır; kaçan ölçüm sonradan doldurulmaz (raporda "kaçan" görünür).
    const slot = plan.data.slots.filter((t) => t <= now + EARLY && now < t + plan.data.every * 60e3).pop();
    if (slot === undefined) continue;
    const { key } = await tomtomKey(s);
    if (!key) { await stopPlanWith(s, plan.id, 'TomTom anahtarı tanımlı değil'); continue; }
    results.push(await takeSample(s, plan, slot, key, source));
  }
  await settle(s);
  if (plans.length === 0) await writeNote(s);
  return { plans: plans.length, results };
}

const shapePlan = (r, rows, now) => {
  const d = r.data, end = r.stopped_at ? new Date(r.stopped_at).getTime() : now;
  const have = new Set(rows.map((x) => new Date(x.slot).getTime()));
  return {
    id: String(r.id), createdAt: r.created_at, status: r.status, reason: r.reason,
    label: d.label, siteId: d.siteId, lat: d.lat, lon: d.lon, radius: d.radius, every: d.every, from: d.from, to: d.to, h1: d.h1, h2: d.h2,
    found: d.found, live: d.live, count: r.stations.length, cap: d.cap,
    total: d.slots.length, done: rows.length, ok: rows.filter((x) => x.ok).length,
    scheduled: rows.filter((x) => x.source === 'zamanlayici').length,
    missed: d.slots.filter((t) => t + d.every * 60e3 <= end && !have.has(t)).length,
    requests: rows.reduce((a, x) => a + x.requests, 0),
    firstAt: d.slots[0], lastAt: d.slots[d.slots.length - 1],
    nextAt: r.status === 'active' ? d.slots.find((t) => t > now && !have.has(t)) || null : null,
  };
};

export async function listPlans(s) {
  await settle(s);
  const now = _deps.now();
  const plans = await s`SELECT * FROM za_plans ORDER BY id DESC LIMIT 50`;
  const ids = plans.map((p) => String(p.id));
  const rows = ids.length ? await s`SELECT plan_id, slot, ok, source, requests FROM za_samples WHERE plan_id = ANY(${ids}::bigint[])` : [];
  const tick = await s`SELECT data FROM config WHERE key = 'za_tick'`;
  return {
    plans: plans.map((p) => shapePlan(p, rows.filter((x) => String(x.plan_id) === String(p.id)), now)),
    monthUsed: await monthUsed(s), trial: TRIAL, tickAt: tick[0]?.data?.at || null,
  };
}

export async function planReport(s, id) {
  await settle(s);
  const p = await s`SELECT * FROM za_plans WHERE id = ${id}::bigint`;
  if (!p.length) throw fail(404, 'Analiz bulunamadı');
  const rows = await s`SELECT slot, taken_at, ok, source, requests, error, vals FROM za_samples WHERE plan_id = ${id}::bigint ORDER BY slot`;
  return {
    plan: shapePlan(p[0], rows, _deps.now()),
    stations: p[0].stations.map(({ availabilityId, ...x }) => x),
    samples: rows.map((r) => ({ at: new Date(r.taken_at).getTime(), ok: r.ok, error: r.error, v: r.vals || [] })),
  };
}

export async function stopPlan(s, id) {
  await settle(s);
  await stopPlanWith(s, id, 'Elle durduruldu');
  await writeNote(s);
}
// Plan ve toplanan ölçümler kalıcı silinir (TomTom saklamaya izin vermezse veri tamamen kaldırılabilsin diye Çöp Kutusu'na kopyalanmaz).
export async function deletePlan(s, id) {
  await ensureMonitor(s);
  await s`DELETE FROM za_samples WHERE plan_id = ${id}::bigint`;
  await s`DELETE FROM za_plans WHERE id = ${id}::bigint`;
  await writeNote(s);
}

// api/sites.js yönlendirmesi: ?za=list|report|usage (GET) · preview|create|stop|delete|billing (POST). Yalnızca sahip hesap.
export async function handleMonitor(req, res, user, s, readJson) {
  res.setHeader('cache-control', 'no-store');
  if (!user.owner) return res.status(403).json({ error: 'Bu işlem yalnızca sahip hesaba açık' });
  const what = String(req.query?.za || ''), pid = String(req.query?.pid || '');
  const needId = () => { if (!/^\d{1,15}$/.test(pid)) throw fail(400, 'Geçersiz istek'); return pid; };
  try {
    if (req.method === 'GET' && what === 'list') return res.status(200).json(await listPlans(s));
    if (req.method === 'GET' && what === 'report') return res.status(200).json(await planReport(s, needId()));
    if (req.method === 'GET' && what === 'usage') return res.status(200).json(await usageReport(s, req.query?.month));
    if (req.method === 'POST' && what === 'billing') return res.status(200).json(await saveBilling(s, await readJson(req)));
    if (req.method === 'POST' && what === 'preview') return res.status(200).json(await previewPlan(s, await readJson(req), user));
    if (req.method === 'POST' && what === 'create') return res.status(200).json(await createPlan(s, user, await readJson(req)));
    if (req.method === 'POST' && what === 'stop') { await stopPlan(s, needId()); return res.status(200).json({ ok: true }); }
    if (req.method === 'POST' && what === 'delete') { await deletePlan(s, needId()); return res.status(200).json({ ok: true }); }
    return res.status(405).json({ error: 'Yöntem desteklenmiyor' });
  } catch (e) {
    if (e.http) return res.status(e.http).json({ error: e.message });
    throw e;
  }
}
