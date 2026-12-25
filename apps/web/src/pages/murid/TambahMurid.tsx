import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Save } from 'lucide-react';
import { ApiError, hariIni, pesanGalat, post, rupiah } from '../../api';
import { Data, Isian, Layar, Tombol, useData, useToast } from '../../ui';
import { FieldDescription, FieldLegend, FieldSet } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { IsianNomorWa } from '@/components/pola/IsianAngka';
import { PilihBanyak, PilihSatu } from '@/components/pola/Pilih';
import { BilahAksi } from '@/components/pola/Ringan';
import { IsianTanggal } from '@/components/pola/Tanggal';
import { useT } from '@/i18n';
import { GalatPaket } from '../langganan/NaikPaket';
import { IsianTanggalLahir } from './TanggalLahir';
import { JENJANG, galatIsian, namaJenjang, type Program } from './bersama';

const TANPA = '_tanpa';

interface Kelas { id: string; judul: string; hari: number; jamMulai: string; tutorNama: string; aktif: boolean; berlakuSampai: string | null }

function Kelompok({ judul, ket, children }: { judul: string; ket?: string; children: React.ReactNode }) {
  return <section className="rounded-xl border bg-card p-4 shadow-xs md:p-5">
    <FieldSet className="gap-4">
      <div className="grid gap-1">
        <FieldLegend className="mb-0 text-base font-semibold">{judul}</FieldLegend>
        {ket && <FieldDescription>{ket}</FieldDescription>}
      </div>
      {children}
    </FieldSet>
  </section>;
}

export default function TambahMurid() {
  const t = useT();
  const m = t.murid.tambah;
  const PESAN_ISIAN: Record<string, string> = { NOMOR_TIDAK_VALID: t.murid.galat.nomorTidakValid, WALI_WAJIB_SATU: t.murid.galat.waliWajib };
  const nav = useNavigate();
  const { tampil } = useToast();
  const program = useData<Program[]>('/api/program');
  const jadwal = useData<Kelas[]>('/api/jadwal');
  const [f, setF] = useState({ nama: '', jenjang: '', sekolah: '', tanggalLahir: '', waliNama: '', nomor: '', hubungan: '', programId: '', mulai: hariIni() });
  const [jadwalIds, setJadwalIds] = useState<string[]>([]);
  const [salah, setSalah] = useState<Record<string, string>>({});
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  // A plan limit (BATAS_MURID) answers with an upgrade prompt instead of a bare error.
  const [kodeGalat, setKodeGalat] = useState<{ kode: string; detail?: Record<string, unknown> } | null>(null);
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }));
  const aktif = (program.data ?? []).filter(p => p.aktif);
  // Classes the student can still join: switched on and not ended.
  const kelas = (jadwal.data ?? []).filter(j => j.aktif && (!j.berlakuSampai || j.berlakuSampai >= hariIni()));

  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    const baru: Record<string, string> = {};
    if (!f.nama.trim()) baru.nama = m.wajibNama;
    if (!f.waliNama.trim()) baru['wali.nama'] = m.wajibNamaWali;
    if (!f.nomor.trim()) baru['wali.msisdn'] = m.wajibNomor;
    setSalah(baru); setGalat(null); setKodeGalat(null);
    if (Object.keys(baru).length) return;
    setSibuk(true);
    let muridId: string;
    try {
      const r = await post<{ id: string }>('/api/murid', {
        nama: f.nama, ...(f.jenjang && { jenjang: f.jenjang }), ...(f.sekolah.trim() && { sekolah: f.sekolah }), ...(f.tanggalLahir && { tanggalLahir: f.tanggalLahir }),
        wali: { nama: f.waliNama, msisdn: f.nomor, ...(f.hubungan.trim() && { hubungan: f.hubungan }) },
      });
      muridId = r.id;
    } catch (err) {
      const per = galatIsian(err);
      const peta: Record<string, string> = {};
      for (const [k, v] of Object.entries(per)) peta[k] = PESAN_ISIAN[v] ?? pesanGalat(err);
      setSalah(peta);
      if (!(err instanceof ApiError) || Object.keys(peta).length === 0) setGalat(pesanGalat(err));
      if (err instanceof ApiError) setKodeGalat({ kode: err.code, detail: err.detail });
      setSibuk(false);
      return;
    }
    // The student is saved. A package or class that fails is reported, and can be added from the student page.
    let paketGagal = false, jadwalGagal = false;
    if (f.programId) {
      try { await post('/api/paket', { muridId, programId: f.programId, mulai: f.mulai, buatTagihan: true }); }
      catch { paketGagal = true; }
    }
    for (const id of jadwalIds) {
      try { await post(`/api/jadwal/${id}/murid`, { muridId }); }
      catch { jadwalGagal = true; }
    }
    setSibuk(false);
    tampil(paketGagal && jadwalGagal ? m.toastSemuaGagal : paketGagal ? m.toastPaketGagal : jadwalGagal ? m.toastJadwalGagal : m.toastTambah);
    nav(`/murid/${muridId}`);
  };

  return <Layar judul={m.judul} ket={m.ket} kembali="/murid" kembaliTeks={t.murid.kembaliTeks} lebar="sempit">
    <form onSubmit={e => void kirim(e)} noValidate className="grid gap-5 md:gap-6">
      <Kelompok judul={m.kelompokMurid}>
        <Isian label={m.namaMurid} autoComplete="off" value={f.nama} onChange={e => set('nama', e.target.value)} galat={salah.nama} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Isian jenis="pilih" label={m.jenjang} value={f.jenjang} onChange={e => set('jenjang', e.target.value)}>
            <option value="">{m.jenjangKosong}</option>
            {JENJANG.map(j => <option key={j} value={j}>{namaJenjang(j)}</option>)}
          </Isian>
          <Isian label={m.sekolah} autoComplete="off" value={f.sekolah} onChange={e => set('sekolah', e.target.value)} />
        </div>
        <IsianTanggalLahir value={f.tanggalLahir} onChange={v => set('tanggalLahir', v)} galat={salah.tanggalLahir ? t.galat.TANGGAL_TIDAK_SAH : null} />
      </Kelompok>

      <Kelompok judul={m.kelompokWali} ket={m.kelompokWaliKet}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Isian label={m.namaWali} autoComplete="off" value={f.waliNama} onChange={e => set('waliNama', e.target.value)} galat={salah['wali.nama']} />
          <Isian label={m.hubungan} petunjuk={m.hubunganPetunjuk} value={f.hubungan} onChange={e => set('hubungan', e.target.value)} />
        </div>
        <IsianNomorWa label={m.nomor} nilai={f.nomor} onUbah={v => set('nomor', v)}
          petunjuk={m.nomorPetunjuk} galat={salah['wali.msisdn'] ?? salah.wali} />
      </Kelompok>

      <Kelompok judul={m.kelompokPaket}>
        {program.data === null && program.memuat ? <Skeleton className="h-11 w-full md:h-9" /> : <Data hasil={program}>{() => aktif.length === 0
          ? <p className="text-sm text-muted-foreground">{m.tanpaProgramAktif}</p>
          : <div className="grid gap-4 sm:grid-cols-2">
            <PilihSatu label={m.program} value={f.programId || TANPA} onChange={v => set('programId', v === TANPA ? '' : v)} placeholder={m.tanpaPaket} cari={m.cariProgram}
              opsi={[{ nilai: TANPA, label: m.tanpaPaket }, ...aktif.map(p => ({ nilai: p.id, label: p.nama, ket: t.murid.ketProgram(p.tipe === 'spp', p.jumlahPertemuan, rupiah(p.harga)) }))]} />
            {f.programId && <IsianTanggal label={m.mulai} value={f.mulai} onChange={v => set('mulai', v)} />}
          </div>}
        </Data>}
      </Kelompok>

      <Kelompok judul={m.kelompokJadwal} ket={m.kelompokJadwalKet}>
        {jadwal.data === null && jadwal.memuat ? <Skeleton className="h-11 w-full md:h-9" /> : <Data hasil={jadwal}>{() => kelas.length === 0
          ? <p className="text-sm text-muted-foreground">{m.tanpaJadwalAktif}</p>
          : <PilihBanyak label={m.jadwal} value={jadwalIds} onChange={setJadwalIds} placeholder={m.belumMasukJadwal} cari={m.cariJadwal}
            opsi={kelas.map(j => ({ nilai: j.id, label: m.labelJadwal(j.judul, t.umum.hari[j.hari - 1] ?? '', j.jamMulai), ket: j.tutorNama }))} />}
        </Data>}
      </Kelompok>

      <GalatPaket teks={galat} kode={kodeGalat?.kode} detail={kodeGalat?.detail} />
      <BilahAksi className="flex-nowrap md:justify-end [&>*]:flex-1 md:[&>*]:flex-none">
        <Tombol ke="/murid">{m.batal}</Tombol>
        <Tombol type="submit" varian="utama" sibuk={sibuk}><Save className="size-4" />{m.simpan}</Tombol>
      </BilahAksi>
    </form>
  </Layar>;
}
