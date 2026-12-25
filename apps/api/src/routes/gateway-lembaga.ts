import { AppError } from '../../../../packages/modules/src/errors.js';
import { MidtransClient,MidtransError } from '../../../../packages/midtrans/src/client.js';
import * as g from '../../../../packages/modules/src/gateway-lembaga.js';
import { waliDariToken } from '../../../../packages/modules/src/portal.js';
import type { Api,ApiOptions } from '../server.js';
import { uuid,type IdParams } from './params.js';

export const opsiGateway=(opts:ApiOptions):g.OpsiGateway=>({brankas:opts.brankas??null,berbayar:opts.berbayar===true,publicAppUrl:opts.publicAppUrl,
  gateway:opts.gatewayLembaga??(c=>new MidtransClient(c))});

/** The institution's own payment gateway (decision 0009): settings, the needs-review list, and the parent's side. */
export function registerGatewayLembagaRoutes(api:Api) {
  const {app,opts}=api;
  const opsi=opsiGateway(opts);
  app.get('/api/gateway',async request=>{const ctx=api.ctx(request);return ctx.peran==='owner'?g.infoGateway(ctx,opsi):{tersedia:false};});
  app.put('/api/gateway',async request=>{
    const ctx=api.ctx(request);
    api.pembatas.pakai(`gateway:${ctx.lembagaId}`);
    return g.simpanKunci(ctx,g.simpanKunciSchema.parse(request.body),opsi);
  });
  app.patch('/api/gateway',async request=>g.ubahGateway(api.ctx(request),g.ubahGatewaySchema.parse(request.body),opsi));
  app.delete('/api/gateway',async request=>g.hapusKunci(api.ctx(request),opsi));
  app.post('/api/gateway/uji',async request=>{
    const ctx=api.ctx(request);
    api.pembatas.pakai(`gateway:${ctx.lembagaId}`);
    return g.ujiSambungan(ctx,opsi);
  });
  app.get('/api/gateway/uji-bayar',async request=>g.lihatUji(api.ctx(request),opsi));
  app.post('/api/gateway/uji-bayar',async request=>{
    const ctx=api.ctx(request);
    api.pembatas.pakai(`gateway-uji:${ctx.lembagaId}`);
    return g.mulaiUji(ctx,opsi);
  });

  app.get('/api/pembayaran-tinjau',async request=>g.daftarTinjau(api.ctx(request)));
  app.post<IdParams>('/api/pembayaran-tinjau/:id/selesai',async request=>g.selesaiTinjau(api.ctx(request),uuid(request.params.id),g.selesaiTinjauSchema.parse(request.body??{})));
  app.post<IdParams>('/api/pembayaran-tinjau/:id/catat',async request=>g.catatTinjau(api.ctx(request),uuid(request.params.id),opsi));

  // The parent's side. Wrong tokens and ids count towards the per-IP limit in publik.ts, like every 404 there.
  const batas=(ip:string)=>{api.pembatasPublik.pakai(`publik:${ip}`);api.pembatasIp.cek(`token-salah:${ip}`);};
  app.post<{Params:{token:string;id:string}}>('/api/publik/wali/:token/tagihan/:id/bayar',async request=>{
    batas(request.ip);
    const id=uuid(request.params.id);
    const wali=await waliDariToken(opts.db,request.params.token);
    api.pembatasIp.pakai(`mulai-bayar:${wali.id}`);
    return g.mulaiBayar(opts.db,opsi,wali,id,g.mulaiBayarSchema.parse(request.body),api.now());
  });
  app.get<IdParams>('/api/publik/bayar/:id',async request=>{batas(request.ip);return g.lihatBayar(opts.db,opsi,uuid(request.params.id),api.now());});
  app.post<IdParams>('/api/publik/bayar/:id/simulasi',async request=>{
    batas(request.ip);
    return g.jawabSimulasi(opts.db,opsi,uuid(request.params.id),g.simulasiSchema.parse(request.body),api.now());
  });

  // Midtrans' notification for one institution. The URL holds a random token; trust comes from the signature.
  app.post<{Params:{token:string}}>('/api/publik/bayar-notifikasi/:token',async request=>{
    api.pembatasPublik.pakai(`bayar-notifikasi:${request.ip}`);
    try{return await g.terimaNotifikasiLembaga(opts.db,opsi,request.params.token,request.body,api.now());}
    catch(error){
      // 4xx for an unknown address, a bad body or a wrong signature. Whatever fails after that answers
      // 503, so Midtrans sends it again later.
      if(error instanceof MidtransError)throw new AppError(error.status,error.code);
      if(error instanceof AppError&&error.status===404)throw error;
      if(!(error instanceof AppError))console.error('bayar-notifikasi',error);
      throw new AppError(503,'GAGAL_DIPROSES');
    }
  });
}
