import * as wa from '../../../../packages/modules/src/whatsapp.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

export function registerWhatsappRoutes(api:Api) {
  const {app}=api;
  app.get('/api/wa',async request=>{const ctx=api.ctx(request);return wa.statusWa(ctx,api.gateway(ctx));});
  app.post('/api/wa-sambung',async request=>{const ctx=api.ctx(request);return wa.sambungkan(ctx,api.gateway(ctx));});
  app.post('/api/wa-lepas',async request=>{const ctx=api.ctx(request);return wa.lepaskan(ctx,api.gateway(ctx));});
  app.post('/api/wa-uji',async request=>wa.kirimUji(api.ctx(request),wa.ujiInput.parse(request.body??{})));
  app.get('/api/wa-templat',async request=>wa.daftarTemplat(api.ctx(request)));
  app.put('/api/wa-templat',async request=>wa.ubahTemplat(api.ctx(request),wa.templatInput.parse(request.body)));
  app.get('/api/wa-kiriman',async request=>wa.kotakKeluar(api.ctx(request),wa.kotakKeluarQuery.parse(request.query)));
  app.get<IdParams>('/api/wa-kiriman/:id',async request=>wa.detailKiriman(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/wa-kiriman/:id/batal',async request=>wa.batalkanKiriman(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/wa-kiriman/:id/manual',async request=>wa.tandaiTerkirimManual(api.ctx(request),uuid(request.params.id)));
}
