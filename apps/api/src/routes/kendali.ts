import * as ekspor from '../../../../packages/modules/src/ekspor.js';
import * as tren from '../../../../packages/modules/src/tren.js';
import * as libur from '../../../../packages/modules/src/libur.js';
import * as tunggu from '../../../../packages/modules/src/tunggu.js';
import { wajibOwner } from '../../../../packages/modules/src/context.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

/** The owner in control: data export, trends, national holidays, class waiting lists (migration 0029). */
export function registerKendaliRoutes(api:Api) {
  const {app,opts}=api;
  const opsi={berbayar:opts.berbayar===true};

  // POST, not GET: every download is audited, and a link must not trigger one by itself.
  app.get('/api/ekspor',async request=>{const ctx=api.ctx(request);wajibOwner(ctx);return {boleh:await ekspor.bolehEkspor(ctx,opsi)};});
  app.post('/api/ekspor',async(request,reply)=>{
    const ctx=api.ctx(request);
    // Owner check first: otherwise anyone else could use up the owner's export allowance.
    wajibOwner(ctx);
    api.pembatas.pakai(`ekspor:${ctx.lembagaId}`);
    const f=await ekspor.eksporData(ctx,opsi);
    reply.header('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition',`attachment; filename="${f.nama}"`)
      .header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
    return reply.send(f.isi);
  });

  app.get('/api/tren',async request=>tren.tren(api.ctx(request),tren.trenQuery.parse(request.query)));

  app.get('/api/libur-nasional',async request=>libur.daftarLibur(api.ctx(request)));
  app.post('/api/libur-nasional/batalkan',async request=>libur.batalkanSesiLibur(api.ctx(request),libur.batalkanLiburInput.parse(request.body)));

  app.get('/api/daftar-tunggu',async request=>tunggu.tungguSiap(api.ctx(request)));
  app.get<IdParams>('/api/jadwal/:id/tunggu',async request=>tunggu.tungguJadwal(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/jadwal/:id/tunggu',async request=>tunggu.tambahTunggu(api.ctx(request),uuid(request.params.id),tunggu.muridTungguInput.parse(request.body)));
  app.post<IdParams>('/api/jadwal/:id/tunggu-masuk',async request=>tunggu.masukDariTunggu(api.ctx(request),uuid(request.params.id),tunggu.muridTungguInput.parse(request.body)));
  app.post<IdParams>('/api/jadwal/:id/tunggu-batal',async request=>tunggu.batalTunggu(api.ctx(request),uuid(request.params.id),tunggu.muridTungguInput.parse(request.body)));
}
