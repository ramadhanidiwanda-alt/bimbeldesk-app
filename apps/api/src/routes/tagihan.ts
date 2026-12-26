import * as tagihan from '../../../../packages/modules/src/tagihan.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

export function registerTagihanRoutes(api:Api) {
  const {app,opts}=api;
  app.get('/api/tagihan',async request=>tagihan.daftarTagihan(api.ctx(request),tagihan.daftarTagihanQuery.parse(request.query)));
  app.post('/api/tagihan',async request=>tagihan.buatTagihan(api.ctx(request),tagihan.tagihanInput.parse(request.body)));
  app.get<IdParams>('/api/tagihan/:id',async request=>tagihan.detailTagihan(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/tagihan/:id/bayar',async request=>tagihan.catatPembayaran(api.ctx(request),uuid(request.params.id),tagihan.bayarInput.parse(request.body)));
  app.post<IdParams>('/api/tagihan/:id/batal',async request=>tagihan.batalkanTagihan(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/tagihan/:id/diskon',async request=>tagihan.beriDiskon(api.ctx(request),uuid(request.params.id),tagihan.beriDiskonInput.parse(request.body)));
  app.put<IdParams>('/api/tagihan/:id/cicilan',async request=>tagihan.aturCicilan(api.ctx(request),uuid(request.params.id),tagihan.cicilanInput.parse(request.body)));
  app.delete<IdParams>('/api/tagihan/:id/cicilan',async request=>tagihan.hapusCicilan(api.ctx(request),uuid(request.params.id)));
  app.post('/api/tagihan-spp',async request=>tagihan.terbitkanSpp(api.ctx(request),tagihan.terbitkanSppInput.parse(request.body)));
  app.get<IdParams>('/api/pembayaran/:id',async request=>tagihan.kuitansi(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/pembayaran/:id/batal',async request=>tagihan.batalkanPembayaran(api.ctx(request),uuid(request.params.id),tagihan.batalInput.parse(request.body)));
  // Transfer proof photo: a larger body limit for this route only.
  app.post<IdParams>('/api/pembayaran/:id/bukti',{bodyLimit:3*1024*1024},async request=>
    tagihan.unggahBukti(api.ctx(request),uuid(request.params.id),tagihan.buktiInput.parse(request.body),{berbayar:opts.berbayar===true}));
  app.get<IdParams>('/api/pembayaran/:id/bukti',async(request,reply)=>{
    const b=await tagihan.ambilBukti(api.ctx(request),uuid(request.params.id));
    reply.header('Content-Type',b.mime).header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff')
      .header('Content-Disposition','inline')
      .header('Content-Security-Policy',"default-src 'none'; img-src 'self' data:; sandbox");
    return reply.send(b.isi);
  });
  app.get('/api/piutang',async request=>tagihan.piutang(api.ctx(request)));
}
