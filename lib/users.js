// Kullanıcı hesapları: Neon'daki `users` tablosu. AUTH_USERS yalnızca ilk kurulum (tablo boşken yönetici olarak aktarılır).
import { sql } from './db.js';
import { hashPassword, verifyPassword } from './password.js';

// Test için sql() değiştirilebilir.
export const _deps = { sql };

// restricted: her şeyi görür, yalnızca "Kayıtlar" grubuna (Müşteri Bilgileri, Toplantı Notları, Lead Havuzu) erişemez.
// partner: dış kurum (Referans Ortağı). Yalnızca users.ref adlı referansla gelen projelerin sınırlı bilgisini görür (lib/partner.js).
export const ROLES = ['admin', 'user', 'restricted', 'partner'];
// Eski 'lead' rolü (kısa süre vardı) kısıtlı role denk sayılır.
const roleOf = (r) => (r === 'lead' ? 'restricted' : r);

// Sahip: sistemi kuran kişi. Her zaman yönetici sayılır, hesabı başka yöneticiler tarafından değiştirilemez
// ve şifre değişim bilgisini yalnızca o görür. OWNER_EMAILS ile (virgüllü) geçersiz kılınabilir.
const OWNERS = String(process.env.OWNER_EMAILS || 'furkan.kece@ekonix.com.tr').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
export const isOwner = (email) => OWNERS.includes(String(email || '').toLowerCase());
export const dbOn = () => Boolean(process.env.DATABASE_URL);

// AUTH_USERS = "ad@firma.com:scrypt:<salt>:<hash>;diger@firma.com:scrypt:..."
export function envUsers() {
  const users = new Map();
  for (const entry of String(process.env.AUTH_USERS || '').split(';')) {
    const e = entry.trim();
    const i = e.indexOf(':');
    if (i < 1) continue;
    users.set(e.slice(0, i).trim().toLowerCase(), e.slice(i + 1).trim());
  }
  return users;
}

let _ready = null;
export function ensureUsers() {
  if (_ready) return _ready;
  const s = _deps.sql();
  _ready = (async () => {
    await s`CREATE TABLE IF NOT EXISTS users (
      email text PRIMARY KEY,
      name text NOT NULL DEFAULT '',
      role text NOT NULL DEFAULT 'user',
      pass text NOT NULL,
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      created_by text,
      last_login timestamptz
    )`;
    await s`ALTER TABLE users ADD COLUMN IF NOT EXISTS pass_changed_at timestamptz`;
    await s`ALTER TABLE users ADD COLUMN IF NOT EXISTS ref text NOT NULL DEFAULT ''`; // Referans Ortağının göreceği referans adı
    await s`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen timestamptz`; // son görülme: site açıldığında ya da kullanıldığında (şifreyle giriş gerekmez)
    await s`ALTER TABLE users ADD COLUMN IF NOT EXISTS no_notes boolean NOT NULL DEFAULT false`; // Şirket İçi Bilgilendirme bu hesaba kapalı
    const c = await s`SELECT count(*)::int AS n FROM users`;
    if (!c[0].n) {
      for (const [email, pass] of envUsers()) {
        await s`INSERT INTO users (email, role, pass, created_by) VALUES (${email}, 'admin', ${pass}, 'env')
                ON CONFLICT (email) DO NOTHING`;
      }
    }
  })().catch((e) => { _ready = null; throw e; });
  return _ready;
}

export function _reset() { _ready = null; }

// { email, name, role, pass, active } ya da null. DB yoksa AUTH_USERS (hepsi yönetici).
export async function findUser(email) {
  if (!dbOn()) {
    const pass = envUsers().get(email);
    return pass ? { email, name: '', role: 'admin', pass, active: true } : null;
  }
  await ensureUsers();
  const r = await _deps.sql()`SELECT email, name, role, pass, active, ref, no_notes FROM users WHERE email = ${email}`;
  return r[0] ? { ...r[0], role: roleOf(r[0].role) } : null;
}

const pub = (r) => ({
  email: r.email, name: r.name, role: roleOf(r.role), active: r.active, ref: r.ref || '', noNotes: Boolean(r.no_notes),
  createdAt: r.created_at, createdBy: r.created_by, lastLogin: r.last_login, lastSeen: r.last_seen, passChangedAt: r.pass_changed_at, owner: isOwner(r.email),
});

export async function listUsers() {
  await ensureUsers();
  const r = await _deps.sql()`SELECT email, name, role, active, ref, no_notes, created_at, created_by, last_login, last_seen, pass_changed_at FROM users ORDER BY created_at, email`;
  return r.map(pub);
}

export async function createUser({ email, name, role, password, ref = '' }, by) {
  await ensureUsers();
  const pass = await hashPassword(password);
  const r = await _deps.sql()`INSERT INTO users (email, name, role, pass, ref, created_by, pass_changed_at)
    VALUES (${email}, ${name}, ${role}, ${pass}, ${ref}, ${by}, now()) ON CONFLICT (email) DO NOTHING RETURNING email`;
  return r.length > 0;
}

export async function activeAdminCount(exceptEmail) {
  const r = await _deps.sql()`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND active AND email <> ${exceptEmail}`;
  return r[0].n;
}

// Verilen alanlar güncellenir. Bulunamazsa false.
export async function updateUser(email, { name, role, active, password, ref, noNotes }) {
  await ensureUsers();
  const s = _deps.sql();
  const pass = password == null ? null : await hashPassword(password);
  const r = await s`UPDATE users SET
      name = COALESCE(${name ?? null}, name),
      role = COALESCE(${role ?? null}, role),
      ref = COALESCE(${ref ?? null}, ref),
      no_notes = COALESCE(${noNotes ?? null}::boolean, no_notes),
      active = COALESCE(${active ?? null}::boolean, active),
      pass = COALESCE(${pass}, pass),
      pass_changed_at = CASE WHEN ${pass}::text IS NULL THEN pass_changed_at ELSE now() END
    WHERE email = ${email} RETURNING email`;
  return r.length > 0;
}

export async function deleteUser(email) {
  await ensureUsers();
  const r = await _deps.sql()`DELETE FROM users WHERE email = ${email} RETURNING email`;
  return r.length > 0;
}

export async function touchLogin(email) {
  if (!dbOn()) return;
  try { await _deps.sql()`UPDATE users SET last_login = now() WHERE email = ${email}`; } catch { /* önemsiz */ }
}

// Oturum 12 saat açık kaldığı için "son giriş" kullanımı göstermez; son görülme ayrıca tutulur (dakikada en çok bir yazma).
export async function touchSeen(email) {
  if (!dbOn()) return;
  try {
    await ensureUsers();
    await _deps.sql()`UPDATE users SET last_seen = now() WHERE email = ${email} AND (last_seen IS NULL OR last_seen < now() - interval '1 minute')`;
  } catch { /* önemsiz */ }
}

export { verifyPassword, hashPassword };
