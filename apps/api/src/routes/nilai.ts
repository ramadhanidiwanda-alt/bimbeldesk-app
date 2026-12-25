import * as nilai from '../../../../packages/modules/src/nilai.js';
import * as rapor from '../../../../packages/modules/src/rapor.js';
import { eksporKelas } from '../../../../packages/modules/src/nilai-ekspor.js';
import type { AksesKunci } from '../../../../packages/modules/src/ai.js';
import { PembatasMasuk } from '../../../../packages/modules/src/auth.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

/** Gradebooks and report cards (decision 0007). */
export function registerNilaiRoutes(api:Api,akses:AksesKunci) {
  const {app,opts,ctx}=api;
  const berbayar=opts.berbayar===true;
  const batas={berbayar};
  // Whole classes are described one subject at a time, so this allows a class with room to spare.
  const pembatasAi=new PembatasMasuk(400);

  app.get('/api/kelas-nilai',async r=>nilai.daftarKelas(ctx(r)));
  app.post('/api/kelas-nilai',async r=>nilai.buatKelas(ctx(r),nilai.kelasNilaiInput.parse(r.body),batas));
  app.get<IdParams>('/api/kelas-nilai/:id',async r=>nilai.detailKelas(ctx(r),uuid(r.params.id)));
  app.patch<IdParams>('/api/kelas-nilai/:id',async r=>nilai.ubahKelas(ctx(r),uuid(r.params.id),nilai.ubahKelasNilaiInput.parse(r.body),batas));
  app.delete<IdParams>('/api/kelas-nilai/:id',async r=>nilai.hapusKelas(ctx(r),uuid(r.params.id)));
  app.put<IdParams>('/api/kelas-nilai/:id/tutor',async r=>nilai.aturTutor(ctx(r),uuid(r.params.id),nilai.tutorKelasInput.parse(r.body)));
  app.post<IdParams>('/api/kelas-nilai/:id/siswa',async r=>nilai.tambahSiswa(ctx(r),uuid(r.params.id),nilai.siswaInput.parse(r.body)));
  app.put<IdParams>('/api/kelas-nilai/:id/urutan',async r=>nilai.urutkanSiswa(ctx(r),uuid(r.params.id),nilai.urutanSiswaInput.parse(r.body)));
  app.post<IdParams>('/api/kelas-nilai/:id/mapel',async r=>nilai.tambahMapel(ctx(r),uuid(r.params.id),nilai.mapelInput.parse(r.body)));
  app.get<IdParams>('/api/kelas-nilai/:id/ekspor',async(r,reply)=>{
    const f=await eksporKelas(ctx(r),uuid(r.params.id));
    reply.header('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition',`attachment; filename="${f.nama}"`)
      .header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
    return reply.send(f.isi);
  });

  app.patch<IdParams>('/api/siswa-nilai/:id',async r=>nilai.ubahSiswa(ctx(r),uuid(r.params.id),nilai.ubahSiswaInput.parse(r.body)));
  app.delete<IdParams>('/api/siswa-nilai/:id',async r=>nilai.hapusSiswa(ctx(r),uuid(r.params.id)));

  app.patch<IdParams>('/api/mapel-nilai/:id',async r=>nilai.ubahMapel(ctx(r),uuid(r.params.id),nilai.ubahMapelInput.parse(r.body)));
  app.delete<IdParams>('/api/mapel-nilai/:id',async r=>nilai.hapusMapel(ctx(r),uuid(r.params.id)));
  app.put<IdParams>('/api/mapel-nilai/:id/komponen',async r=>nilai.aturKomponen(ctx(r),uuid(r.params.id),nilai.komponenInput.parse(r.body)));
  app.get<IdParams>('/api/mapel-nilai/:id/lembar',async r=>nilai.lembarMapel(ctx(r),uuid(r.params.id)));
  app.put<IdParams>('/api/mapel-nilai/:id/nilai',async r=>nilai.simpanNilai(ctx(r),uuid(r.params.id),nilai.simpanNilaiInput.parse(r.body)));
  app.get<IdParams>('/api/mapel-nilai/:id/riwayat',async r=>nilai.riwayatMapel(ctx(r),uuid(r.params.id)));

  app.post<IdParams>('/api/komponen-nilai/:id/penilaian',async r=>nilai.tambahPenilaian(ctx(r),uuid(r.params.id),nilai.penilaianInput.parse(r.body)));
  app.post<IdParams>('/api/komponen-nilai/:id/tryout',async r=>nilai.ambilTryout(ctx(r),uuid(r.params.id),nilai.tryoutNilaiInput.parse(r.body)));
  app.patch<IdParams>('/api/penilaian/:id',async r=>nilai.ubahPenilaian(ctx(r),uuid(r.params.id),nilai.ubahPenilaianInput.parse(r.body)));
  app.delete<IdParams>('/api/penilaian/:id',async r=>nilai.hapusPenilaian(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/penilaian/:id/tryout',async r=>nilai.perbaruiTryout(ctx(r),uuid(r.params.id)));

  // Report cards
  app.get<IdParams>('/api/kelas-nilai/:id/catatan',async r=>rapor.daftarCatatan(ctx(r),uuid(r.params.id)));
  app.put<IdParams>('/api/kelas-nilai/:id/catatan',async r=>rapor.simpanCatatanRapor(ctx(r),uuid(r.params.id),rapor.catatanInput.parse(r.body)));
  app.get<IdParams>('/api/kelas-nilai/:id/rapor',async r=>rapor.drafRapor(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/kelas-nilai/:id/terbit',async r=>rapor.terbitkan(ctx(r),uuid(r.params.id),rapor.terbitInput.parse(r.body)));
  app.get<IdParams>('/api/kelas-nilai/:id/cetak',async r=>rapor.cetakKelas(ctx(r),uuid(r.params.id)));
  app.get<IdParams>('/api/siswa-nilai/:id/rapor',async r=>rapor.revisiSiswa(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/siswa-nilai/:id/tarik',async r=>rapor.tarikRapor(ctx(r),uuid(r.params.id)));
  app.put<IdParams>('/api/siswa-nilai/:id/deskripsi',async r=>rapor.simpanDeskripsi(ctx(r),uuid(r.params.id),rapor.deskripsiInput.parse(r.body)));
  app.post<IdParams>('/api/siswa-nilai/:id/deskripsi-ai',async r=>{
    const c=ctx(r);
    const input=rapor.deskripsiAiInput.parse(r.body);
    pembatasAi.pakai(`rapor-ai:${c.lembagaId}`);
    return rapor.deskripsiAi(c,opts.penulisSoal??null,uuid(r.params.id),input,berbayar,akses);
  });
  app.get<IdParams>('/api/rapor-nilai/:id',async r=>rapor.satuRapor(ctx(r),uuid(r.params.id)));
}
