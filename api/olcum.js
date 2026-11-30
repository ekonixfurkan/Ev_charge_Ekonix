// Zamanlı Analiz ölçümü. Vercel Schedules çağırır (vercel.json "schedules"); dışarıya açık adresi yoktur.
// Aktif plan yoksa veritabanına bağlanmadan biter.
import { handleSchedule } from '@vercel/schedules';
import { runDue } from '../lib/monitor.js';

export const POST = handleSchedule(async (meta) => {
  const result = await runDue();
  console.log('olcum', meta.scheduledAt?.toISOString?.() || '', JSON.stringify(result));
});
