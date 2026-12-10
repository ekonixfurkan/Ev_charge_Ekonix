// İş Takibi > Genel Konular: konu (kutu), görev (satır) ve görev gelişmeleri. /api/tasks?is=… üzerinden çalışır
// (Hobby planda işlev sayısı sınırlı). Okuma/yazma yetkisi requireAuth'tadır (Kısıtlı salt okunur, ortak kapalı); silme yalnızca sahip, Çöp Kutusu.
// GET ?is=1 · POST ?is=item · PATCH ?is=item&id · DELETE ?is=item&id (sahip) · POST ?is=note&id {text}
// PUT ?is=topics {topics:[{id?,name}], remove:[id], order:[id]} (silme ve sıralama sahip) · POST ?is=import (sahip; tarayıcıdaki deneme kayıtlarını bir kez taşır)
import { readJson } from './db.js';
import { logActivity } from './activity.js';
import { trashPut, rowsOf } from './trash.js';

export const WORK_COLS = { yap: 'Yapılacak', bekle: 'Dönüş Bekleniyor', sonra: 'Daha Sonra', bitti: 'Tamamlandı' };
export const WORK_DEFAULT_TOPICS = ['İş Geliştirme', 'Hukuk ve Sözleşme', 'Finans', 'Operasyon ve Teknik', 'İdari'];

let _ready = null;
export function ensureWork(s) {
  if (_ready) return _ready;
  _ready = (async () => {
    // Hazır konular yalnızca tablo ilk kez kurulurken yazılır; sonradan silinen konu geri gelmez.
    const had = await s`SELECT to_regclass('work_topics') IS NOT NULL AS ok`;
    await s`CREATE TABLE IF NOT EXISTS work_topics (id bigserial PRIMARY KEY, name text NOT NULL, created_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now())`;
    await s`ALTER TABLE work_topics ADD COLUMN IF NOT EXISTS sort int`; // sahibin verdiği sıra; yeni konu sona gelir
    await s`CREATE TABLE IF NOT EXISTS work_items (id bigserial PRIMARY KEY, topic_id bigint, title text NOT NULL, col text NOT NULL DEFAULT 'yap',
      owner text NOT NULL DEFAULT '', wait text NOT NULL DEFAULT '', due date, done_at timestamptz, src text NOT NULL DEFAULT '',
      created_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now())`;
    await s`CREATE TABLE IF NOT EXISTS work_notes (id bigserial PRIMARY KEY, item_id bigint NOT NULL, body text NOT NULL, author text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now())`;
    await s`CREATE INDEX IF NOT EXISTS work_notes_ix ON work_notes (item_id, id)`;
    // "Dönüş Beklenen" alanına yazılan isimler saklanır; sonraki görevlerde listeden seçilir.
    const hadPeople = await s`SELECT to_regclass('work_people') IS NOT NULL AS ok`;
    await s`CREATE TABLE IF NOT EXISTS work_people (id bigserial PRIMARY KEY, name text NOT NULL UNIQUE, created_by text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now())`;
    if (!hadPeople[0].ok) for (const r of await s`SELECT wait, created_by FROM work_items WHERE wait <> '' ORDER BY id`) await waitNames(s, r.wait, r.created_by);
    if (!had[0].ok) for (const n of WORK_DEFAULT_TOPICS) await s`INSERT INTO work_topics (name) VALUES (${n})`;
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}
export function _reset() { _ready = null; }

const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const body = (v, max) => (typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '');
const date = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v ? v : '');
const num = (v) => (/^\d{1,15}$/.test(String(v ?? '')) ? String(v) : '');

async function topicId(s, v) {
  const id = num(v);
  if (!id) return null;
  const r = await s`SELECT id FROM work_topics WHERE id = ${id}::bigint`;
  return r.length ? id : null;
}
// Sorumlu: bir ya da birden fazla kişi; virgülle ayrılmış e-posta listesi. Zaten kayıtlı olan, hesabı kapansa da korunur.
async function userEmail(s, v, keep = '') {
  const old = String(keep).split(','), ok = [];
  for (const e of [...new Set(String(typeof v === 'string' ? v : '').split(',').filter(Boolean))].slice(0, 20)) {
    if (old.includes(e) || (await s`SELECT 1 FROM users WHERE email = ${e} AND active AND role <> 'partner'`).length) ok.push(e);
  }
  return ok.join(',');
}

// Virgülle ayrılmış isimler: kayıtlı olanın yazımı korunur (büyük/küçük harf farkı yeni isim saymaz), yenisi saklanır.
const nameKey = (v) => v.toLocaleLowerCase('tr');
async function waitNames(s, v, by) {
  const typed = String(typeof v === 'string' ? v : '').split(',').map((x) => line(x, 80)).filter(Boolean).slice(0, 10);
  if (!typed.length) return '';
  const known = new Map((await s`SELECT name FROM work_people`).map((r) => [nameKey(r.name), r.name]));
  const out = new Map();
  for (const n of typed) {
    const k = nameKey(n);
    if (!known.has(k)) { await s`INSERT INTO work_people (name, created_by) VALUES (${n}, ${by}) ON CONFLICT (name) DO NOTHING`; known.set(k, n); }
    out.set(k, known.get(k));
  }
  return [...out.values()].join(', ');
}

async function list(s) {
  const names = await s`SELECT name FROM work_people ORDER BY name`;
  const topics = await s`SELECT id, name FROM work_topics ORDER BY sort NULLS LAST, id`;
  const items = await s`SELECT w.id, w.topic_id, w.title, w.col, w.owner, w.wait, to_char(w.due, 'YYYY-MM-DD') AS due, (SELECT string_agg(COALESCE(NULLIF(u.name, ''), u.email), ', ' ORDER BY 1) FROM users u WHERE u.email = ANY(string_to_array(w.owner, ','))) AS owner_name,
      to_char(w.updated_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS touched FROM work_items w ORDER BY w.id`;
  const notes = await s`SELECT n.item_id, n.body, n.author, NULLIF(u.name, '') AS author_name, to_char(n.created_at AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD') AS d
      FROM work_notes n LEFT JOIN users u ON u.email = n.author ORDER BY n.id`;
  const by = new Map();
  for (const n of notes) {
    const k = String(n.item_id);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push({ d: n.d, by: n.author, byName: n.author_name || n.author, t: n.body });
  }
  return {
    waitNames: names.map((r) => r.name),
    topics: topics.map((t) => ({ id: String(t.id), name: t.name })),
    items: items.map((w) => ({ id: String(w.id), topicId: w.topic_id == null ? '' : String(w.topic_id), title: w.title, col: w.col, owner: w.owner,
      ownerName: w.owner_name || w.owner, wait: w.wait, due: w.due || '', touched: w.touched, log: by.get(String(w.id)) || [] })),
  };
}

const log = (user, action, id, name, summary) => logActivity({ actor: user.email, action, entity: 'is', entityId: String(id), entityName: name, summary });

export async function handleWork(req, res, user, s) {
  await ensureWork(s);
  const what = String(req.query?.is || '');
  const bad = (m, code = 400) => res.status(code).json({ error: m });
  const done = async (code = 200) => res.status(code).json({ ...(await list(s)), me: user.email, owner: Boolean(user.owner) });

  if (req.method === 'GET') return done();
  const b = req.method === 'DELETE' ? {} : (await readJson(req)) || {};

  if (what === 'item' && req.method === 'POST') {
    const title = body(b.title, 2000);
    if (!title) return bad('Görev boş olamaz.');
    const topic = await topicId(s, b.topic);
    if (!topic) return bad('Konu seçin.');
    const col = WORK_COLS[b.col] ? b.col : 'yap';
    const r = await s`INSERT INTO work_items (topic_id, title, col, owner, wait, due, done_at, created_by, updated_by)
      VALUES (${topic}::bigint, ${title}, ${col}, ${await userEmail(s, b.owner)}, ${await waitNames(s, b.wait, user.email)}, ${date(b.due) || null}::date,
        ${col === 'bitti' ? new Date().toISOString() : null}::timestamptz, ${user.email}, ${user.email}) RETURNING id`;
    const note = body(b.note, 500);
    if (note) await s`INSERT INTO work_notes (item_id, body, author) VALUES (${r[0].id}, ${note}, ${user.email})`;
    await log(user, 'olustur', r[0].id, title, 'Görev eklendi');
    return res.status(201).json({ ...(await list(s)), me: user.email, owner: Boolean(user.owner), id: String(r[0].id) });
  }

  if (what === 'item' || what === 'note') {
    const id = num(req.query?.id);
    if (!id) return bad('id gerekli');
    const found = await s`SELECT * FROM work_items WHERE id = ${id}::bigint`;
    if (!found.length) return bad('Görev bulunamadı', 404);
    const o = found[0];

    if (what === 'note' && req.method === 'POST') {
      const text = body(b.text, 500);
      if (!text) return bad('Gelişme boş olamaz.');
      await s`INSERT INTO work_notes (item_id, body, author) VALUES (${id}::bigint, ${text}, ${user.email})`;
      await s`UPDATE work_items SET updated_by = ${user.email}, updated_at = now() WHERE id = ${id}::bigint`;
      await log(user, 'not-ekle', id, o.title, text.slice(0, 120));
      return done();
    }
    if (what === 'item' && req.method === 'PATCH') {
      const title = b.title === undefined ? o.title : body(b.title, 2000) || o.title;
      const col = WORK_COLS[b.col] ? b.col : o.col;
      const topic = b.topic === undefined ? o.topic_id : await topicId(s, b.topic);
      const owner = b.owner === undefined ? o.owner : await userEmail(s, b.owner, o.owner);
      const wait = b.wait === undefined ? o.wait : await waitNames(s, b.wait, user.email);
      const setDue = b.due !== undefined;
      await s`UPDATE work_items SET title = ${title}, col = ${col}, topic_id = ${topic}::bigint, owner = ${owner}, wait = ${wait},
          due = CASE WHEN ${setDue} THEN ${date(b.due) || null}::date ELSE due END,
          done_at = CASE WHEN ${col} <> 'bitti' THEN NULL WHEN col = 'bitti' THEN done_at ELSE now() END,
          updated_by = ${user.email}, updated_at = now() WHERE id = ${id}::bigint`;
      const changed = col !== o.col ? `Durum: ${WORK_COLS[o.col]} → ${WORK_COLS[col]}` : title !== o.title ? `Ad: ${o.title} → ${title}` : owner !== o.owner ? 'Sorumlu değişti' : 'Görev güncellendi';
      await log(user, 'guncelle', id, title, changed);
      return done();
    }
    if (what === 'item' && req.method === 'DELETE') {
      if (!user.owner) return bad('Silme yetkisi yalnızca sahip hesaptadır', 403);
      const items = await s`SELECT to_jsonb(t) AS r FROM work_items t WHERE id = ${id}::bigint`;
      const notes = await s`SELECT to_jsonb(t) AS r FROM work_notes t WHERE item_id = ${id}::bigint`;
      await trashPut(s, { kind: 'work', title: o.title, context: 'İş Takibi', tables: { work_items: rowsOf(items), work_notes: rowsOf(notes) }, by: user.email });
      await s`DELETE FROM work_notes WHERE item_id = ${id}::bigint`;
      await s`DELETE FROM work_items WHERE id = ${id}::bigint`;
      await log(user, 'sil', id, o.title, 'Görev silindi');
      return done();
    }
  }

  if (what === 'topics' && req.method === 'PUT') {
    const rows = Array.isArray(b.topics) ? b.topics.slice(0, 40) : [];
    const remove = (Array.isArray(b.remove) ? b.remove : []).map(num).filter(Boolean);
    if (remove.length && !user.owner) return bad('Silme yetkisi yalnızca sahip hesaptadır', 403);
    const order = (Array.isArray(b.order) ? b.order : []).map(num).filter(Boolean).slice(0, 200);
    if (order.length && !user.owner) return bad('Sıralama yetkisi yalnızca sahip hesaptadır', 403);
    const have = await s`SELECT id, name FROM work_topics`;
    const key = (n) => n.toLocaleLowerCase('tr');
    const names = new Map(have.filter((t) => !remove.includes(String(t.id))).map((t) => [String(t.id), t.name]));
    const plan = [];
    for (const r of rows) {
      const id = num(r?.id), name = line(r?.name, 40);
      if (!name || (id && (!names.has(id) || names.get(id) === name))) continue;
      if ([...names].some(([k, v]) => k !== id && key(v) === key(name))) return bad('Bu konu zaten var.', 409);
      names.set(id || `yeni-${plan.length}`, name);
      plan.push({ id, name });
    }
    for (const p of plan) {
      if (p.id) await s`UPDATE work_topics SET name = ${p.name} WHERE id = ${p.id}::bigint`;
      else await s`INSERT INTO work_topics (name, created_by) VALUES (${p.name}, ${user.email})`;
      await log(user, p.id ? 'guncelle' : 'olustur', p.id || 0, p.name, p.id ? 'Konu adı değişti' : 'Konu eklendi');
    }
    // Silinen konunun görevleri durur (konusuz görünür); konu Çöp Kutusu'ndan geri alınırsa yeniden bağlanır.
    for (const id of remove) {
      const row = await s`SELECT to_jsonb(t) AS r FROM work_topics t WHERE id = ${id}::bigint`;
      if (!row.length) continue;
      const name = rowsOf(row)[0].name;
      await trashPut(s, { kind: 'worktopic', title: name, context: 'İş Takibi', tables: { work_topics: rowsOf(row) }, by: user.email });
      await s`DELETE FROM work_topics WHERE id = ${id}::bigint`;
      await log(user, 'sil', id, name, 'Konu silindi');
    }
    for (let i = 0; i < order.length; i += 1) await s`UPDATE work_topics SET sort = ${i + 1} WHERE id = ${order[i]}::bigint`;
    if (order.length) await log(user, 'guncelle', 0, 'İş Takibi', 'Konu sırası değişti');
    return done();
  }

  if (what === 'import' && req.method === 'POST') {
    if (!user.owner) return bad('Yalnızca sahip hesap', 403);
    const people = await s`SELECT email, name FROM users WHERE active AND role <> 'partner'`;
    const topics = new Map((await s`SELECT id, name FROM work_topics`).map((t) => [t.name, String(t.id)]));
    const topic = async (name) => {
      const n = line(name, 40);
      if (!n) return null;
      if (!topics.has(n)) topics.set(n, String((await s`INSERT INTO work_topics (name, created_by) VALUES (${n}, ${user.email}) RETURNING id`)[0].id));
      return topics.get(n);
    };
    for (const t of (Array.isArray(b.topics) ? b.topics : []).slice(0, 40)) await topic(t);
    let added = 0;
    for (const c of (Array.isArray(b.cards) ? b.cards : []).slice(0, 500)) {
      const title = line(c?.title, 200), src = line(c?.id, 60);
      if (!title || !src) continue;
      if ((await s`SELECT 1 FROM work_items WHERE src = ${src}`).length) continue; // aynı kayıt ikinci kez taşınmaz
      const who = line(c.owner, 80);
      const person = who === 'BEN' ? { email: user.email } : people.find((p) => p.name === who || p.email === who);
      const col = WORK_COLS[c.col] ? c.col : 'yap';
      const r = await s`INSERT INTO work_items (topic_id, title, col, owner, wait, due, done_at, src, created_by, updated_by)
        VALUES (${await topic(c.topic)}::bigint, ${title}, ${col}, ${person ? person.email : ''}, ${await waitNames(s, c.wait, user.email)}, ${date(c.due) || null}::date,
          ${col === 'bitti' ? new Date().toISOString() : null}::timestamptz, ${src}, ${user.email}, ${user.email}) RETURNING id`;
      const notes = (Array.isArray(c.log) ? c.log : []).map((x) => body(x?.t, 500)).filter(Boolean);
      if (who && !person) notes.push(`Sorumlu: ${who}`);
      for (const n of notes) await s`INSERT INTO work_notes (item_id, body, author) VALUES (${r[0].id}, ${n}, ${user.email})`;
      added += 1;
    }
    if (added) await log(user, 'olustur', 0, 'İş Takibi', `${added} görev taşındı`);
    return done();
  }

  return bad('Yöntem desteklenmiyor', 405);
}
