import { z } from 'zod';
import { tanggalZ } from '../../../../packages/modules/src/validasi.js';
import { tanggalPattern } from '../../../../packages/shared/src/time.js';
import * as murid from '../../../../packages/modules/src/murid.js';
import * as paket from '../../../../packages/modules/src/paket.js';
import * as jadwal from '../../../../packages/modules/src/jadwal.js';
import * as impor from '../../../../packages/modules/src/impor.js';
import * as whatsapp from '../../../../packages/modules/src/whatsapp.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

const tanggalQuery=z.object({tanggal:tanggalZ.optional()}).strict();

export function registerIntiRoutes(api:Api) {
  const {app}=api;
  const url=api.opts.publicAppUrl;
  // Billing (BILLING_ENABLED): the plan's cap on active students (hak.ts).
  const batas={berbayar:api.opts.berbayar===true};

  app.get('/api/murid',async request=>murid.daftarMurid(api.ctx(request)));
  app.post('/api/murid',async request=>murid.buatMurid(api.ctx(request),murid.muridInput.parse(request.body),batas));
  app.get<IdParams>('/api/murid/:id',async request=>murid.detailMurid(api.ctx(request),uuid(request.params.id)));
  app.patch<IdParams>('/api/murid/:id',async request=>murid.ubahMurid(api.ctx(request),uuid(request.params.id),murid.ubahMuridInput.parse(request.body),batas));

  app.post('/api/impor-murid',async request=>impor.imporMurid(api.ctx(request),impor.imporInput.parse(request.body),batas));
  app.get('/api/wali',async request=>murid.daftarWali(api.ctx(request)));
  app.get<IdParams>('/api/wali/:id',async request=>murid.detailWali(api.ctx(request),uuid(request.params.id),url));
  app.patch<IdParams>('/api/wali/:id',async request=>murid.ubahWali(api.ctx(request),uuid(request.params.id),murid.ubahWaliInput.parse(request.body)));
  app.post<IdParams>('/api/wali/:id/putar-token',async request=>murid.putarTokenWali(api.ctx(request),uuid(request.params.id),url));

  app.get('/api/program',async request=>murid.daftarProgram(api.ctx(request)));
  app.post('/api/program',async request=>murid.buatProgram(api.ctx(request),murid.programInput.parse(request.body)));
  app.get<IdParams>('/api/program/:id',async request=>murid.detailProgram(api.ctx(request),uuid(request.params.id)));
  app.patch<IdParams>('/api/program/:id',async request=>murid.ubahProgram(api.ctx(request),uuid(request.params.id),murid.ubahProgramInput.parse(request.body)));

  app.post('/api/paket',async request=>paket.beliPaket(api.ctx(request),paket.beliPaketInput.parse(request.body)));
  app.get<IdParams>('/api/paket/:id',async request=>paket.detailPaket(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/paket/:id/perpanjang',async request=>{
    const ctx=api.ctx(request);
    const input=paket.perpanjangInput.parse(request.body??{});
    const baru=await paket.perpanjangPaket(ctx,uuid(request.params.id),input.buatTagihan,input.diskon);
    // One tap: the renewal invoice also goes to the guardian (queued through GoWA, or a wa.me link for staff to open).
    const wa=input.kirimWa&&baru.tagihanId?await whatsapp.kirimPerpanjangan(ctx,baru.tagihanId,!!api.gateway(ctx),url):null;
    return {...baru,wa};
  });
  app.post<IdParams>('/api/paket/:id/koreksi',async request=>paket.koreksiKuota(api.ctx(request),uuid(request.params.id),paket.koreksiInput.parse(request.body)));
  app.post<IdParams>('/api/paket/:id/beku',async request=>paket.bekukanPaket(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/paket/:id/lanjut',async request=>paket.lanjutkanPaket(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/paket/:id/batal',async request=>paket.batalkanPaket(api.ctx(request),uuid(request.params.id)));

  app.get('/api/jadwal',async request=>jadwal.daftarJadwal(api.ctx(request)));
  app.post('/api/jadwal',async request=>jadwal.buatJadwal(api.ctx(request),jadwal.jadwalInput.parse(request.body)));
  app.get<IdParams>('/api/jadwal/:id',async request=>jadwal.detailJadwal(api.ctx(request),uuid(request.params.id)));
  app.patch<IdParams>('/api/jadwal/:id',async request=>jadwal.ubahJadwal(api.ctx(request),uuid(request.params.id),jadwal.ubahJadwalInput.parse(request.body)));
  app.post<IdParams>('/api/jadwal/:id/murid',async request=>jadwal.tambahMuridKeJadwal(api.ctx(request),uuid(request.params.id),jadwal.tambahMuridJadwalInput.parse(request.body)));

  app.get('/api/hari-ini',async request=>{
    const ctx=api.ctx(request);
    const q=tanggalQuery.parse(request.query);
    return jadwal.sesiPadaTanggal(ctx,q.tanggal??paket.hariIniLembaga(ctx));
  });
  app.get('/api/kalender',async request=>jadwal.kalender(api.ctx(request),jadwal.kalenderQuery.parse(request.query)));
  app.get('/api/sesi-belum-dicatat',async request=>jadwal.sesiBelumDicatat(api.ctx(request)));
  app.post('/api/sesi',async request=>jadwal.buatSesiTambahan(api.ctx(request),jadwal.sesiTambahanInput.parse(request.body)));
  app.get<IdParams>('/api/sesi/:id',async request=>jadwal.detailSesi(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/sesi/:id/batal',async request=>jadwal.batalkanSesi(api.ctx(request),uuid(request.params.id)));
  app.post<IdParams>('/api/sesi/:id/kehadiran',async request=>jadwal.catatKehadiran(api.ctx(request),uuid(request.params.id),jadwal.kehadiranInput.parse(request.body)));
  app.put<IdParams>('/api/sesi/:id/catatan',async request=>jadwal.simpanCatatan(api.ctx(request),uuid(request.params.id),jadwal.catatanInput.parse(request.body)));
}
