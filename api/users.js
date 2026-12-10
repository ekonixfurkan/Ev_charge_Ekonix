// /api/users — yalnızca sahip hesap (requireAdmin). GET liste · POST yeni hesap · PATCH güncelle/şifre · DELETE ?email=
import { readJson } from '../lib/db.js';
import { requireAdmin } from '../lib/auth.js';
import { logActivity, lastActions } from '../lib/activity.js';
import { ROLES, isOwner, dbOn, listUsers, createUser, updateUser, deleteUser, findUser, activeAdminCount } from '../lib/users.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASS = 8;
const ROLE_TR = { admin: 'Yönetici', user: 'Kullanıcı', restricted: 'Kısıtlı Kullanıcı', partner: 'Referans Ortağı' };
const cleanRef = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 120) : '');
const NEED_REF = 'Referans Ortağı için göreceği referansı seçin';
const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

function checkPassword(p) {
  return typeof p === 'string' && p.length >= MIN_PASS && p.length <= 200;
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  try {
    const me = await requireAdmin(req, res);
    if (!me) return;
    if (!dbOn()) return bad(res, 'Kullanıcı yönetimi için veritabanı (DATABASE_URL) gerekli', 503);

    if (req.method === 'GET') {
      // Şifre değişim bilgisi yalnızca sahibe gösterilir.
      // Son işlem (ne yaptığı) İşlem Geçmişi gibi yalnızca sahibe gösterilir.
      let acts = null;
      if (me.owner) { try { acts = await lastActions(); } catch { acts = null; } }
      const users = (await listUsers()).map((u) => (me.owner ? { ...u, lastAction: (acts && acts.get(u.email)) || null } : { ...u, passChangedAt: undefined }));
      return res.status(200).json({ users, me: me.email, owner: Boolean(me.owner) });
    }

    if (req.method === 'POST') {
      const b = (await readJson(req)) || {};
      const email = norm(b.email);
      const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : '';
      const role = ROLES.includes(b.role) ? b.role : 'user';
      if (name.length < 2) return bad(res, 'Ad soyad girin');
      if (!EMAIL_RE.test(email) || email.length > 254) return bad(res, 'Geçerli bir e-posta girin');
      if (!checkPassword(b.password)) return bad(res, `Şifre en az ${MIN_PASS} karakter olmalı`);
      const ref = role === 'partner' ? cleanRef(b.ref) : '';
      if (role === 'partner' && ref.length < 2) return bad(res, NEED_REF);
      if (!(await createUser({ email, name, role, password: b.password, ref }, me.email))) return bad(res, 'Bu e-posta zaten kayıtlı', 409);
      await logActivity({ actor: me.email, action: 'olustur', entity: 'kullanici', entityId: email, entityName: email, summary: `Kullanıcı eklendi (${ROLE_TR[role]}${ref ? ' · referans: ' + ref : ''})` });
      return res.status(201).json({ ok: true });
    }

    if (req.method === 'PATCH') {
      const b = (await readJson(req)) || {};
      const email = norm(b.email);
      const target = email && (await findUser(email));
      if (!target) return bad(res, 'Kullanıcı bulunamadı', 404);
      if (isOwner(email) && !me.owner) return bad(res, 'Sahip hesabı yalnızca sahibi tarafından değiştirilebilir', 403);
      const patch = {};
      if (b.name !== undefined) patch.name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : '';
      if (b.role !== undefined) {
        if (!ROLES.includes(b.role)) return bad(res, 'Geçersiz rol');
        patch.role = b.role;
      }
      if (b.ref !== undefined) patch.ref = cleanRef(b.ref);
      const nextRole = patch.role ?? target.role;
      if (nextRole === 'partner' && (patch.ref ?? target.ref ?? '').length < 2) return bad(res, NEED_REF);
      if (b.active !== undefined) patch.active = Boolean(b.active);
      if (b.noNotes !== undefined) {
        if (isOwner(email)) return bad(res, 'Sahip hesabında notlar kapatılamaz', 409);
        patch.noNotes = Boolean(b.noNotes);
      }
      if (b.password !== undefined) {
        if (!checkPassword(b.password)) return bad(res, `Şifre en az ${MIN_PASS} karakter olmalı`);
        patch.password = b.password;
      }
      const losesAdmin = target.role === 'admin' && target.active && (patch.role === 'user' || patch.role === 'restricted' || patch.role === 'partner' || patch.active === false);
      if (losesAdmin) {
        if (email === me.email) return bad(res, 'Kendi yönetici yetkinizi veya hesabınızı kapatamazsınız', 409);
        if ((await activeAdminCount(email)) < 1) return bad(res, 'Son yönetici kapatılamaz', 409);
      }
      await updateUser(email, patch);
      const parts = [];
      if (patch.password !== undefined) parts.push('şifre sıfırlandı');
      if (patch.role !== undefined && patch.role !== target.role) parts.push(`rol: ${ROLE_TR[target.role] || target.role} → ${ROLE_TR[patch.role]}`);
      if (patch.active !== undefined && patch.active !== target.active) parts.push(patch.active ? 'hesap aktifleştirildi' : 'hesap pasifleştirildi');
      if (patch.ref !== undefined && patch.ref !== (target.ref || '')) parts.push(`referans: ${target.ref || '—'} → ${patch.ref || '—'}`);
      if (patch.name !== undefined && patch.name !== target.name) parts.push('ad güncellendi');
      if (patch.noNotes !== undefined && patch.noNotes !== Boolean(target.no_notes)) parts.push(patch.noNotes ? 'şirket içi notlar kapatıldı' : 'şirket içi notlar açıldı');
      if (parts.length) await logActivity({ actor: me.email, action: 'guncelle', entity: 'kullanici', entityId: email, entityName: email, summary: parts.join('; ') });
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      const email = norm(req.query?.email);
      const target = email && (await findUser(email));
      if (!target) return bad(res, 'Kullanıcı bulunamadı', 404);
      if (isOwner(email) && !me.owner) return bad(res, 'Sahip hesabı silinemez', 403);
      if (email === me.email) return bad(res, 'Kendi hesabınızı silemezsiniz', 409);
      if (target.role === 'admin' && target.active && (await activeAdminCount(email)) < 1) return bad(res, 'Son yönetici silinemez', 409);
      await deleteUser(email);
      await logActivity({ actor: me.email, action: 'sil', entity: 'kullanici', entityId: email, entityName: email, summary: 'Kullanıcı silindi' });
      return res.status(200).json({ ok: true });
    }

    res.setHeader('allow', 'GET, POST, PATCH, DELETE');
    return bad(res, 'Yöntem desteklenmiyor', 405);
  } catch (e) {
    return bad(res, 'İşlem tamamlanamadı', 500);
  }
}
