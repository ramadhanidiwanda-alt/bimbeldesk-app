import { AppError,notFound } from '../../../../packages/modules/src/errors.js';
import { MidtransError } from '../../../../packages/midtrans/src/client.js';
import { buatPesanan,buatPesananSchema,EMAIL_PENJUALAN_BAWAAN,infoLangganan,lihatPesanan,terimaNotifikasi } from '../../../../packages/modules/src/langganan.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

/**
 * Plans, checkout and the Midtrans webhook (decision 0006). Without Midtrans, checkout records a manual
 * order with a reference code and the web sends the buyer to WhatsApp or email. With BILLING_ENABLED off the plan and
 * checkout routes answer 404 as if they did not exist; the webhook keeps working so a payment that
 * was started while billing was on still completes.
 */
export function registerLanggananRoutes(api:Api) {
  const {app,opts}=api;
  const opsi={midtrans:opts.midtrans??null,publicAppUrl:opts.publicAppUrl,
    kontak:opts.penjualan??{whatsapp:null,email:opts.email?.alamatBalas??EMAIL_PENJUALAN_BAWAAN}};
  const ctxBerbayar=(request:Parameters<Api['ctx']>[0])=>{if(!opts.berbayar)throw notFound();return api.ctx(request);};

  app.get('/api/langganan',async request=>infoLangganan(ctxBerbayar(request),opsi));
  app.post('/api/langganan/pesanan',async request=>{
    const ctx=ctxBerbayar(request);
    api.pembatas.pakai(`pesanan:${ctx.penggunaId}`);
    return buatPesanan(ctx,buatPesananSchema.parse(request.body),opsi);
  });
  app.get<IdParams>('/api/langganan/pesanan/:id',async request=>lihatPesanan(ctxBerbayar(request),uuid(request.params.id),opsi));

  // Midtrans' HTTP notification. Public (no session; /api/publik/ skips the session hook) and sent
  // without an Origin header, which the CSRF hook lets through. Trust comes from the signature only.
  app.post('/api/publik/midtrans/notifikasi',async request=>{
    api.pembatasPublik.pakai(`midtrans:${request.ip}`);
    if(!opts.midtrans)throw new AppError(503,'PEMBAYARAN_BELUM_AKTIF');
    try{return await terimaNotifikasi(opts.db,opts.midtrans,request.body,api.now());}
    catch(error){
      // 4xx only for a bad body or signature (Midtrans should not retry those). Anything that fails
      // after the signature checked out answers 503, so Midtrans tries again later.
      if(error instanceof MidtransError)throw new AppError(error.status,error.code);
      console.error('midtrans notifikasi',error);
      throw new AppError(503,'GAGAL_DIPROSES');
    }
  });
}
