import type { FastifyRequest } from 'fastify';
import * as tryout from '../../../../packages/modules/src/tryout.js';
import { gambarPublik } from '../../../../packages/modules/src/gambar-soal.js';
import { PembatasMasuk } from '../../../../packages/modules/src/auth.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

export function registerTryoutRoutes(api:Api) {
  const {app}=api;
  const url=api.opts.publicAppUrl;
  const ctx=(r:FastifyRequest)=>api.ctx(r);

  app.get('/api/tryout',async r=>tryout.daftarTryout(ctx(r)));
  app.get('/api/tryout-pilihan',async r=>tryout.pilihanPeserta(ctx(r)));
  app.post('/api/tryout',async r=>tryout.buatTryout(ctx(r),tryout.tryoutInput.parse(r.body)));
  app.get<IdParams>('/api/tryout/:id',async r=>tryout.detailTryout(ctx(r),uuid(r.params.id),url));
  app.patch<IdParams>('/api/tryout/:id',async r=>tryout.ubahTryout(ctx(r),uuid(r.params.id),tryout.ubahTryoutInput.parse(r.body)));
  app.delete<IdParams>('/api/tryout/:id',async r=>tryout.hapusTryout(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/tryout/:id/buka',async r=>tryout.bukaTryout(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/tryout/:id/tutup',async r=>tryout.tutupTryout(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/tryout/:id/duplikat',async r=>tryout.duplikatTryout(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/tryout/:id/putar-tautan',async r=>tryout.putarTautan(ctx(r),uuid(r.params.id),url));
  app.post<IdParams>('/api/tryout/:id/bagikan-hasil',async r=>tryout.bagikanHasil(ctx(r),uuid(r.params.id)));
  app.get<IdParams>('/api/tryout/:id/hasil',async r=>tryout.hasilTryout(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/tryout/:id/soal',async r=>tryout.tambahSoal(ctx(r),uuid(r.params.id),tryout.tambahSoalInput.parse(r.body)));
  app.post<IdParams>('/api/tryout/:id/impor-soal',async r=>tryout.imporSoal(ctx(r),uuid(r.params.id),tryout.imporSoalInput.parse(r.body)));
  app.post<IdParams>('/api/tryout/:id/ambil-bank',async r=>tryout.ambilDariBank(ctx(r),uuid(r.params.id),tryout.ambilBankInput.parse(r.body)));

  app.patch<IdParams>('/api/tryout-soal/:id',async r=>tryout.ubahSoal(ctx(r),uuid(r.params.id),tryout.ubahSoalInput.parse(r.body)));
  app.delete<IdParams>('/api/tryout-soal/:id',async r=>tryout.hapusSoal(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/tryout-soal/:id/geser',async r=>tryout.geserSoal(ctx(r),uuid(r.params.id),tryout.geserInput.parse(r.body)));
  app.post<IdParams>('/api/tryout-peserta/:id/reset',async r=>tryout.resetPeserta(ctx(r),uuid(r.params.id),tryout.resetInput.parse(r.body??{})));

  app.get('/api/bank-soal',async r=>tryout.daftarBank(ctx(r),tryout.bankQuery.parse(r.query)));
  app.get('/api/bank-soal-mapel',async r=>tryout.mapelBank(ctx(r)));
  app.post('/api/bank-soal',async r=>tryout.buatBank(ctx(r),tryout.bankInput.parse(r.body)));
  app.patch<IdParams>('/api/bank-soal/:id',async r=>tryout.ubahBank(ctx(r),uuid(r.params.id),tryout.ubahBankInput.parse(r.body)));
  app.delete<IdParams>('/api/bank-soal/:id',async r=>tryout.arsipkanBank(ctx(r),uuid(r.params.id)));
}

type TokenParams={Params:{token:string}};
const HEADER_KUNCI='x-kunci-peserta';

/**
 * Student routes: no session, opened with the class link. A class usually shares one
 * school IP, so these get their own, looser per-IP limit; unknown tokens still count
 * toward the token-guessing limit (see publik.ts, which also sets the no-store headers).
 */
export function registerTryoutPublikRoutes(api:Api) {
  const {app,opts}=api;
  const pembatas=new PembatasMasuk(10_000);
  const batas=(r:FastifyRequest)=>{pembatas.pakai(`tryout:${r.ip}`);api.pembatasIp.cek(`token-salah:${r.ip}`);};
  const kunci=(r:FastifyRequest)=>{const v=r.headers[HEADER_KUNCI];return typeof v==='string'?v:undefined;};
  const base='/api/publik/tryout/:token';
  app.get<TokenParams>(base,async r=>{batas(r);return {...await tryout.tryoutPublik(opts.db,r.params.token,kunci(r),api.now()),turnstile:opts.turnstile?.siteKey??null};});
  // Public tryouts: a visitor registers (and becomes a prospective student). Tighter per IP, plus Turnstile.
  const pembatasDaftar=new PembatasMasuk(30);
  app.post<TokenParams>(`${base}/daftar`,async r=>{
    batas(r);pembatasDaftar.pakai(`tryout-daftar:${r.ip}`);
    const input=tryout.daftarUmumInput.parse(r.body);
    await api.cekTurnstile(r);
    return tryout.daftarPesertaUmum(opts.db,r.params.token,kunci(r),input,api.now());
  });
  app.post<TokenParams>(`${base}/masuk`,async r=>{batas(r);return tryout.masukPeserta(opts.db,r.params.token,kunci(r),tryout.masukInput.parse(r.body));});
  app.post<TokenParams>(`${base}/mulai`,async r=>{batas(r);return tryout.mulaiPeserta(opts.db,r.params.token,kunci(r),api.now());});
  app.get<TokenParams>(`${base}/soal`,async r=>{batas(r);return tryout.soalPeserta(opts.db,r.params.token,kunci(r),api.now());});
  app.put<TokenParams>(`${base}/jawaban`,async r=>{batas(r);return tryout.jawabPeserta(opts.db,r.params.token,kunci(r),tryout.jawabInput.parse(r.body),api.now());});
  app.post<TokenParams>(`${base}/lanjut`,async r=>{batas(r);return tryout.lanjutPeserta(opts.db,r.params.token,kunci(r),tryout.lanjutInput.parse(r.body??{}),api.now());});
  app.get<TokenParams>(`${base}/hasil`,async r=>{batas(r);return tryout.hasilPeserta(opts.db,r.params.token,kunci(r),api.now());});
  // Loaded as <img src>, so no key header: allowed only for images this tryout's questions use (see gambar-soal.ts).
  app.get<TokenParams&{Querystring:{id?:string}}>(`${base}/gambar`,async(r,reply)=>{
    batas(r);
    const g=await gambarPublik(opts.db,r.params.token,String(r.query.id??''),tryout.tokenTryoutPattern);
    // Overrides the no-store set for public routes: the same image appears on many questions and reloads.
    reply.header('Content-Type',g.mime).header('Cache-Control','private, max-age=3600').header('X-Content-Type-Options','nosniff')
      .header('Content-Disposition','inline').header('Content-Security-Policy',"default-src 'none'; img-src 'self' data:; sandbox");
    return reply.send(g.isi);
  });
}
