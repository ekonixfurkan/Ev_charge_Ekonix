// /api/sites — GET (tüm projeler + ekip), PUT (proje upsert), DELETE (?id=)
// Ek uç noktalar (Hobby planda 12 işlev sınırı nedeniyle burada): GET ?kur=usd (TCMB dolar kuru), GET ?ev=1&lat&lon&radius (TomTom çevre şarj istasyonları, anlık),
// ?evkey=1: TomTom anahtarı (yalnızca sahip hesap) GET durum · POST {key} kaydet · DELETE sil,
// ?evh=…: Rakip Analizi geçmişi (bkz. lib/evhistory.js), ?za=…: Zamanlı Analiz (bkz. lib/monitor.js)
import { sql, ensureSchema, readJson } from '../lib/db.js';
import { requireAuth } from '../lib/auth.js';
import { partnerProjects, partnerDetail, partnerPhoto } from '../lib/partner.js';
import { signedGetUrl, _deps as blob } from '../lib/files.js';
import { logActivity, diffSite, summarize } from '../lib/activity.js';
import { seedOnce } from '../lib/seed.js';
import { nextCode, backfillCodes } from '../lib/codes.js';
import { undoSubcodesOnce } from '../lib/undo-subcodes.js';
import { reorderOnce, swapCodesOnce } from '../lib/reorder.js';
import { trashPut, rowsOf } from '../lib/trash.js';
import { analyze, validArea, maxRequests, sealKey, keyLooksValid, testKey } from '../lib/tomtom.js';
import { tomtomKey, addUsage, handleMonitor } from '../lib/monitor.js';
import { saveAnalysis, handleHistory } from '../lib/evhistory.js';
import { resolveMapsLink } from '../lib/geo.js';

// TCMB günlük kurlar: USD döviz satış kuru, 3 saat önbellekte tutulur.
let usdCache = null;
const evCache = new Map();  // TomTom analiz önbelleği (3 dk; sıcak işlev örneğinde)
async function usdSelling() {
  if (usdCache && Date.now() - usdCache.at < 3 * 3600e3) return usdCache;
  const r = await fetch('https://www.tcmb.gov.tr/kurlar/today.xml', { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('TCMB ' + r.status);
  const xml = await r.text();
  const blk = xml.match(/<Currency[^>]*Kod="USD"[\s\S]*?<\/Currency>/)?.[0] || '';
  const rate = parseFloat(blk.match(/<ForexSelling>([\d.]+)<\/ForexSelling>/)?.[1]);
  if (!(rate > 0)) throw new Error('Kur okunamadı');
  const date = xml.match(/<Tarih_Date[^>]*\sTarih="([^"]+)"/)?.[1] || '';
  usdCache = { rate, date, at: Date.now() };
  return usdCache;
}

export default async function handler(req, res) {
  try {
    const wantsPartner = req.method === 'GET' && req.query?.partner === '1';
    const user = await requireAuth(req, res, { partner: wantsPartner });
    if (!user) return;

    // Referans Ortağı görünümü. Ortak hesap BAŞKA HİÇBİR koda ulaşmadan burada biter; referans adı hesaptan gelir, istekten alınmaz.
    // Sahip hesabı ?ref=AD ile ortağın ne göreceğini önizleyebilir.
    if (wantsPartner) {
      res.setHeader('cache-control', 'no-store');
      const ref = user.role === 'partner' ? user.ref : user.owner ? String(req.query?.ref || '').slice(0, 120) : null;
      if (ref === null) return res.status(403).json({ error: 'Bu hesabın bu bölüme erişimi yok' });
      await ensureSchema();
      // ?photo=ID: saha fotoğrafı · ?p=KİMLİK: proje detayı · parametresiz: proje listesi. Sahiplik her istekte yeniden denetlenir.
      if (req.query?.photo !== undefined) {
        const file = await partnerPhoto(sql(), ref, String(req.query.photo));
        if (!file) return res.status(404).json({ error: 'Dosya bulunamadı' });
        try {
          res.setHeader('location', await signedGetUrl(file.pathname, { download: false }));
          return res.status(302).end();
        } catch {
          const got = await blob.get(file.pathname, { access: 'private' });
          if (!got?.stream) return res.status(404).json({ error: 'Dosya bulunamadı' });
          res.setHeader('content-type', file.mime || 'application/octet-stream');
          res.setHeader('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`);
          res.status(200);
          for await (const chunk of got.stream) res.write(Buffer.from(chunk));
          return res.end();
        }
      }
      if (req.query?.p !== undefined) {
        const detail = await partnerDetail(sql(), ref, String(req.query.p), { noNotes: Boolean(user.noNotes) });
        return detail ? res.status(200).json(detail) : res.status(404).json({ error: 'Proje bulunamadı' });
      }
      return res.status(200).json({ ref, preview: user.role !== 'partner', name: user.name, projects: await partnerProjects(sql(), ref) });
    }

    if (req.method === 'GET' && req.query?.kur === 'usd') {
      try {
        const k = await usdSelling();
        res.setHeader('cache-control', 'no-store');
        return res.status(200).json({ rate: k.rate, date: k.date, source: 'TCMB' });
      } catch {
        return res.status(502).json({ error: 'Kur alınamadı' });
      }
    }
    // GET ?geo=<harita bağlantısı>: kısa Google Haritalar bağlantısından koordinat (Rakip Analizi'nde enlem/boylam otomatik dolsun diye)
    if (req.method === 'GET' && req.query?.geo) {
      res.setHeader('cache-control', 'no-store');
      const g = await resolveMapsLink(String(req.query.geo).slice(0, 600));
      return res.status(g.error ? 422 : 200).json(g);
    }
    await ensureSchema();
    const s = sql();

    // TomTom anahtarı yönetimi: yalnızca sahip hesap. Anahtar şifreli saklanır ve tarayıcıya hiçbir zaman geri gönderilmez (yalnızca son 4 hane).
    if (req.query?.evkey === '1') {
      res.setHeader('cache-control', 'no-store');
      if (!user.owner) return res.status(403).json({ error: 'Bu işlem yalnızca sahip hesaba açık' });
      if (req.method === 'GET') {
        const k = await tomtomKey(s);
        return res.status(200).json({ set: Boolean(k.key), source: k.source, last4: k.key ? k.key.slice(-4) : '' });
      }
      if (req.method === 'POST') {
        const b = await readJson(req);
        const key = String(b?.key || '').trim();
        if (!keyLooksValid(key)) return res.status(400).json({ error: 'Anahtar biçimi geçersiz (harf ve rakamlardan oluşan 16-80 karakter)' });
        const chk = await testKey(key).catch(() => 'error');
        if (chk !== 'error') await addUsage(s, 1, { kind: 'anahtar', user: user.email }).catch(() => {});
        if (chk === 'invalid') return res.status(400).json({ error: 'TomTom bu anahtarı kabul etmedi' });
        if (chk !== 'ok') return res.status(502).json({ error: 'TomTom şu an doğrulanamadı; biraz sonra tekrar deneyin' });
        await s`INSERT INTO config (key, data) VALUES ('tomtom_key', ${JSON.stringify(sealKey(key))}::jsonb) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data`;
        evCache.clear();
        return res.status(200).json({ set: true, source: 'db', last4: key.slice(-4) });
      }
      if (req.method === 'DELETE') {
        await s`DELETE FROM config WHERE key = 'tomtom_key'`;
        evCache.clear();
        const k = await tomtomKey(s);
        return res.status(200).json({ set: Boolean(k.key), source: k.source, last4: k.key ? k.key.slice(-4) : '' });
      }
      return res.status(405).json({ error: 'Yöntem desteklenmiyor' });
    }

    // Zamanlı Analiz (Aktif Analizler): yalnızca sahip hesap, bkz. lib/monitor.js
    if (req.query?.za) return await handleMonitor(req, res, user, s, readJson);

    // Rakip Analizi geçmişi: liste, yeniden açma, adlandırma, silme
    if (req.query?.evh) { res.setHeader('cache-control', 'no-store'); return await handleHistory(req, res, user, s); }

    // TomTom çevre şarj istasyonu analizi (her yeni analiz geçmişe kaydedilir). Ücretsiz katman günde 2.500 istek: günlük sayaç ve 3 dk önbellek ile korunur.
    if (req.method === 'GET' && req.query?.ev === '1') {
      const area = validArea(req.query);
      if (!area) return res.status(400).json({ error: 'Geçersiz konum veya yarıçap (500–5000 m)' });
      const key = (await tomtomKey(s)).key;
      if (!key) return res.status(503).json({ error: 'TomTom anahtarı tanımlı değil; sahip hesap Rakip Analizi sekmesinden girebilir' });
      res.setHeader('cache-control', 'no-store');
      const ck = `${area.lat.toFixed(4)},${area.lon.toFixed(4)},${area.radius}`;
      const hit = evCache.get(ck);
      if (hit && Date.now() - hit.at < 3 * 60e3) return res.status(200).json({ ...hit.data, cached: true });   // önbellekten gelen yeniden kaydedilmez
      const day = new Date().toISOString().slice(0, 10);
      const limit = Number(process.env.TOMTOM_DAILY_LIMIT) || 2000;
      const u = await s`SELECT data FROM config WHERE key = 'tomtom_usage'`;
      const used = u[0]?.data?.day === day ? Number(u[0].data.n) || 0 : 0;
      if (used + maxRequests() > limit) return res.status(429).json({ error: 'Günlük TomTom kotası doldu; yarın yeniden deneyin', used, limit });
      let data;
      try {
        data = await analyze({ ...area, key });
      } catch (e) {
        return res.status(e.status === 503 ? 503 : 502).json({ error: e.status === 403 || e.status === 401 ? 'TomTom anahtarı geçersiz veya yetkisiz' : e.status === 429 ? 'TomTom kotası doldu' : 'TomTom verisi alınamadı' });
      }
      await addUsage(s, data.requests, { kind: 'anlik', user: user.email, siteId: String(req.query?.site || '') });
      data.usage = { used: used + data.requests, limit };
      try { data.analysisId = await saveAnalysis(s, user, data, { label: String(req.query?.label || ''), siteId: String(req.query?.site || '') }); } catch { /* geçmiş kaydedilemese de sonuç gösterilir */ }
      evCache.set(ck, { at: Date.now(), data });
      if (evCache.size > 200) evCache.delete(evCache.keys().next().value);
      return res.status(200).json(data);
    }

    if (req.method === 'GET') {
      // ?v=<sürüm>: uygulama 4 saniyede bir sorar. Veri değişmediyse liste gönderilmez (Neon veri trafiği koruması).
      const seen = typeof req.query?.v === 'string' ? req.query.v : '';
      if (!seen) {   // tek seferlik düzeltmeler yalnızca tam yüklemede denenir
        try { await seedOnce(s); } catch { /* başlangıç listesi eklenemezse okuma bozulmasın */ }
        try { await backfillCodes(s); } catch { /* kod verilemezse okuma bozulmasın */ }
        try { await reorderOnce(s); } catch { /* sıra değişmezse okuma bozulmasın */ }
        try { await swapCodesOnce(s); } catch { /* kodlar değişmezse okuma bozulmasın */ }
        try { await undoSubcodesOnce(s); } catch { /* geri alma olmazsa okuma bozulmasın */ }
      }
      const cfg = await s`SELECT data FROM config WHERE key = 'team'`;
      const names = cfg[0]?.data?.names;
      const team = Array.isArray(names) ? names : [];
      // Parmak izi veritabanında hesaplanır (yalnızca 32 karakter taşınır); hangi yoldan değişirse değişsin yakalanır.
      // Liste okunmadan önce alınır: arada bir kayıt olursa sonraki sorguda liste yeniden gönderilir.
      const sig = await s`SELECT md5(coalesce(string_agg(md5(data::text), ',' ORDER BY updated_at, id), '') || ${JSON.stringify(team)}) AS v FROM sites`;
      const v = sig[0].v;
      res.setHeader('cache-control', 'no-store');
      if (seen === v) return res.status(200).json({ same: true, v });
      const rows = await s`SELECT data FROM sites ORDER BY updated_at`;
      return res.status(200).json({ sites: rows.map((r) => r.data), team, v });
    }

    if (req.method === 'PUT') {
      const site = await readJson(req);
      if (!site || typeof site.id !== 'string' || !site.id) {
        return res.status(400).json({ error: 'Geçersiz proje' });
      }
      const prev = await s`SELECT data FROM sites WHERE id = ${site.id}`;
      // Proje kodu yalnızca sunucudan gelir: varsa korunur, yoksa sıradaki numara verilir (istemcinin gönderdiği değer yok sayılır).
      site.code = prev[0]?.data?.code || (await nextCode(s, site));
      await s`INSERT INTO sites (id, data, updated_at)
              VALUES (${site.id}, ${JSON.stringify(site)}::jsonb, now())
              ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
      const old = prev[0]?.data;
      if (!old) {
        await logActivity({ actor: user.email, action: 'olustur', entity: 'lokasyon', entityId: site.id, entityName: site.name, summary: 'Proje oluşturuldu' });
      } else {
        const changes = diffSite(old, site);
        if (changes.length) await logActivity({ actor: user.email, action: 'guncelle', entity: 'lokasyon', entityId: site.id, entityName: site.name, summary: summarize(changes), changes });
      }
      return res.status(200).json({ ok: true, code: site.code });
    }

    if (req.method === 'DELETE') {
      // Excel'deki kural: kayıt silinmez, Durum ile kapatılır. Silme yalnızca yönetici.
      if (!user.owner) return res.status(403).json({ error: 'Silme yetkisi yalnızca sahip hesaptadır' });
      const id = req.query?.id;
      if (!id) return res.status(400).json({ error: 'id gerekli' });
      const prev = await s`SELECT data FROM sites WHERE id = ${id}`;
      // Proje; notları, dosya kayıtları ve klasörleriyle birlikte Çöp Kutusu'na taşınır (dosyalar depoda 30 gün kalır).
      if (prev.length) {
        const tables = { sites: rowsOf(await s`SELECT to_jsonb(t) AS r FROM sites t WHERE id = ${id}`) };
        // Yan tablolar henüz oluşmamış olabilir (hiç not/dosya eklenmemiş kurulum).
        const have = new Set((await s`SELECT table_name FROM information_schema.tables WHERE table_name IN ('site_notes', 'site_files', 'site_folders')`).map((r) => r.table_name));
        if (have.has('site_notes')) tables.site_notes = rowsOf(await s`SELECT to_jsonb(t) AS r FROM site_notes t WHERE site_id = ${id}`);
        if (have.has('site_files')) tables.site_files = rowsOf(await s`SELECT to_jsonb(t) AS r FROM site_files t WHERE site_id = ${id}`);
        if (have.has('site_folders')) tables.site_folders = rowsOf(await s`SELECT to_jsonb(t) AS r FROM site_folders t WHERE site_id = ${id}`);
        const nf = (tables.site_files || []).length, nn = (tables.site_notes || []).length;
        await trashPut(s, { kind: 'site', title: [prev[0].data?.code, prev[0].data?.name].filter(Boolean).join(' · ') || id, context: `${nf} dosya, ${nn} not`, tables, by: user.email });
        if (have.has('site_notes')) await s`DELETE FROM site_notes WHERE site_id = ${id}`;
        if (have.has('site_files')) await s`DELETE FROM site_files WHERE site_id = ${id}`;
        if (have.has('site_folders')) await s`DELETE FROM site_folders WHERE site_id = ${id}`;
      }
      await s`DELETE FROM sites WHERE id = ${id}`;
      await logActivity({ actor: user.email, action: 'sil', entity: 'lokasyon', entityId: id, entityName: prev[0]?.data?.name || id, summary: 'Proje silindi' });
      return res.status(204).end();
    }

    res.setHeader('allow', 'GET, PUT, DELETE');
    return res.status(405).json({ error: 'Yöntem desteklenmiyor' });
  } catch (e) {
    return res.status(500).json({ error: String(e?.message || e) });
  }
}
