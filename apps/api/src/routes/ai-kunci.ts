import * as ai from '../../../../packages/modules/src/ai.js';
import type { Api } from '../server.js';

/** The institution's own AI key (BYOK, decision 0008). Owner only, except /api/ai-status for managers. */
export function registerAiKunciRoutes(api:Api,akses:ai.AksesKunci,laporanAi:boolean) {
  const {app}=api;
  app.get('/api/ai-status',async request=>ai.statusSumber(api.ctx(request),laporanAi,api.opts.berbayar===true));
  app.get('/api/ai-kunci',async request=>ai.infoKunciAi(api.ctx(request),akses));
  app.put('/api/ai-kunci',async request=>ai.simpanKunciAi(api.ctx(request),akses,ai.kunciAiInput.parse(request.body)));
  app.delete('/api/ai-kunci',async request=>ai.hapusKunciAi(api.ctx(request)));
  // Both call the provider: limited per institution, so the form cannot be used to try out stolen keys.
  app.post('/api/ai-kunci/uji',async request=>{
    const ctx=api.ctx(request),input=ai.ujiAiInput.parse(request.body??{});
    api.pembatas.pakai(`ai-uji:${ctx.lembagaId}`);
    return ai.ujiKunciAi(ctx,akses,input);
  });
  app.post('/api/ai-kunci/model',async request=>{
    const ctx=api.ctx(request),input=ai.modelAiInput.parse(request.body);
    api.pembatas.pakai(`ai-model:${ctx.lembagaId}`);
    return ai.modelKunciAi(ctx,akses,input);
  });
}
