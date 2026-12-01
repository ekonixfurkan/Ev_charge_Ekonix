// GET /api/auth/me — oturum varsa { email, name, role }, yoksa 401. ?seen=1: kullanıcı siteyi açtı/kullanıyor (son görülme güncellenir).
// ?people=1: aktif kullanıcıların ad listesi (Sorumlu seçimi için); parola/rol bilgisi dönmez. (Eski /api/people; 12 işlev sınırı nedeniyle burada.)
import { ConfigError, assertConfigured, sessionUser } from '../../lib/auth.js';
import { touchSeen, ensureUsers } from '../../lib/users.js';
import { sql } from '../../lib/db.js';

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  try {
    assertConfigured();
    const user = await sessionUser(req);
    if (!user) return res.status(401).json({ error: 'Oturum yok' });
    if (req.query?.people === '1') {
      if (user.role === 'partner') return res.status(403).json({ error: 'Bu hesabın bu bölüme erişimi yok' });
      if (req.method !== 'GET') return res.status(405).json({ error: 'Yöntem desteklenmiyor' });
      if (!process.env.DATABASE_URL) return res.status(503).json({ error: 'Veritabanı gerekli' });
      await ensureUsers();
      const rows = await sql()`SELECT email, name FROM users WHERE active AND role <> 'partner' ORDER BY COALESCE(NULLIF(name, ''), email)`;
      return res.status(200).json({ people: rows.map((r) => ({ email: r.email, name: r.name || '' })) });
    }
    if (req.query?.seen === '1') await touchSeen(user.email);
    return res.status(200).json(user);
  } catch (e) {
    if (e instanceof ConfigError) return res.status(503).json({ error: 'Kimlik doğrulama yapılandırılmamış' });
    return res.status(500).json({ error: 'Oturum doğrulanamadı' });
  }
}
