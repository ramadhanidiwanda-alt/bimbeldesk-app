import * as r from '../../../../packages/modules/src/ringkasan.js';
import * as keuangan from '../../../../packages/modules/src/keuangan.js';
import * as wa from '../../../../packages/modules/src/whatsapp.js';
import { wajibPengelola } from '../../../../packages/modules/src/context.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

export function registerRingkasanRoutes(api:Api) {
  const {app}=api;
  // Permissions are checked before input validation, so a tutor always gets 403 (not a 400 that leaks the query shape).
  const pengelola=(request:Parameters<Api['ctx']>[0])=>{const ctx=api.ctx(request);wajibPengelola(ctx);return ctx;};
  app.get('/api/ringkasan',async request=>{const ctx=pengelola(request);return r.ringkasan(ctx,r.ringkasanQuery.parse(request.query));});
  app.get('/api/keuangan',async request=>{const ctx=pengelola(request);return keuangan.keuangan(ctx,keuangan.keuanganQuery.parse(request.query));});
  app.get('/api/pembayaran',async request=>{const ctx=pengelola(request);return r.daftarPembayaran(ctx,r.pembayaranQuery.parse(request.query));});
  app.get<IdParams>('/api/murid/:id/aktivitas',async request=>{const ctx=pengelola(request);return r.aktivitasMurid(ctx,uuid(request.params.id));});
  app.post('/api/tagihan/ingatkan',async request=>{const ctx=pengelola(request);
    return wa.ingatkanTagihan(ctx,wa.ingatkanInput.parse(request.body),!!api.gateway(ctx),api.opts.publicAppUrl);});
  app.get('/api/notifikasi',async request=>r.notifikasi(pengelola(request)));
  app.get('/api/wa-statistik',async request=>{const ctx=pengelola(request);return r.waStatistik(ctx,r.waStatistikQuery.parse(request.query));});
}
