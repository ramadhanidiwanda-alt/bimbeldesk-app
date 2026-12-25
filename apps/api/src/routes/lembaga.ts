import { ubahLembaga,ubahLembagaSchema,daftarTim,tambahAnggota,tambahAnggotaSchema,ubahAnggota,ubahAnggotaSchema } from '../../../../packages/modules/src/lembaga.js';
import { kirimTautanMasuk } from '../../../../packages/modules/src/tautan-masuk.js';
import { buatCabang,buatCabangSchema,ringkasanCabang } from '../../../../packages/modules/src/cabang.js';
import { wajibOwner } from '../../../../packages/modules/src/context.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

export function registerLembagaRoutes(api:Api) {
  const {app,opts}=api;
  app.patch('/api/lembaga',async request=>ubahLembaga(api.ctx(request),ubahLembagaSchema.parse(request.body)));
  app.get('/api/tim',async request=>daftarTim(api.ctx(request)));
  app.post('/api/tim',async request=>{
    const ctx=api.ctx(request);
    return tambahAnggota(ctx,tambahAnggotaSchema.parse(request.body),{gatewayTersedia:api.gateway(ctx)!==null,publicAppUrl:opts.publicAppUrl},{berbayar:opts.berbayar===true});
  });
  app.post<IdParams>('/api/tim/:id/tautan-masuk',async request=>{
    const ctx=api.ctx(request);
    return kirimTautanMasuk(ctx,uuid(request.params.id),api.gateway(ctx)!==null,opts.publicAppUrl);
  });
  app.get('/api/cabang/ringkasan',async request=>ringkasanCabang(api.ctx(request)));
  app.post('/api/cabang',async request=>{
    const ctx=api.ctx(request);
    wajibOwner(ctx);
    api.pembatas.pakai(`cabang:${ctx.penggunaId}`);
    return buatCabang(ctx,buatCabangSchema.parse(request.body),{berbayar:opts.berbayar===true});
  });
  app.patch<IdParams>('/api/tim/:id',async request=>ubahAnggota(api.ctx(request),uuid(request.params.id),ubahAnggotaSchema.parse(request.body),{berbayar:opts.berbayar===true}));
}
