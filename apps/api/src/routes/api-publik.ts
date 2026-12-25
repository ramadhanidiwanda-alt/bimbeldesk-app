import * as kunci from '../../../../packages/modules/src/kunci-api.js';
import * as webhook from '../../../../packages/modules/src/webhook.js';
import { pengirimHttps } from '../../../../packages/modules/src/https-aman.js';
import { PembatasMasuk } from '../../../../packages/modules/src/auth.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

/** Settings, "API & webhooks": the owner's keys and webhooks. Session only; the API itself cannot reach these. */
export function registerApiPublikRoutes(api:Api) {
  const {app,opts}=api;
  const opsi={berbayar:opts.berbayar===true,brankas:opts.brankas??null};
  const deps={...opsi,kirim:opts.kirimWebhook??pengirimHttps()};
  // Test and resend make our server call another one: 30 per institution per 15 minutes.
  const pembatas=new PembatasMasuk(30);

  app.get('/api/kunci-api',async request=>kunci.daftarKunci(api.ctx(request),opsi));
  app.post('/api/kunci-api',async(request,reply)=>{reply.header('cache-control','no-store');return kunci.buatKunci(api.ctx(request),kunci.kunciInput.parse(request.body),opsi);});
  app.post<IdParams>('/api/kunci-api/:id/cabut',async request=>kunci.cabutKunci(api.ctx(request),uuid(request.params.id)));

  app.get('/api/webhook',async request=>webhook.daftarWebhook(api.ctx(request),opsi));
  app.post('/api/webhook',async(request,reply)=>{reply.header('cache-control','no-store');return webhook.buatWebhook(api.ctx(request),webhook.webhookInput.parse(request.body),opsi);});
  app.patch<IdParams>('/api/webhook/:id',async request=>webhook.ubahWebhook(api.ctx(request),uuid(request.params.id),webhook.ubahWebhookInput.parse(request.body),opsi));
  app.delete<IdParams>('/api/webhook/:id',async request=>webhook.hapusWebhook(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/webhook/:id/rahasia',async(request,reply)=>{reply.header('cache-control','no-store');return webhook.gantiRahasiaWebhook(api.ctx(request),uuid(request.params.id),opsi);});
  app.get<IdParams>('/api/webhook/:id/kiriman',async request=>webhook.kirimanWebhook(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/webhook/:id/uji',async request=>{const ctx=api.ctx(request),id=uuid(request.params.id);pembatas.pakai(ctx.lembagaId);return webhook.ujiWebhook(ctx,id,deps);});
  app.post<IdParams>('/api/kiriman-webhook/:id/ulang',async request=>{const ctx=api.ctx(request),id=uuid(request.params.id);pembatas.pakai(ctx.lembagaId);return webhook.ulangKiriman(ctx,id,deps);});
}
