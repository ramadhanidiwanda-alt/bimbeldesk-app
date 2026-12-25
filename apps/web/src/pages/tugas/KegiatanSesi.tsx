/* Class activity on the attendance screen: a short note and up to three photos, shown to parents of students marked present. */
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { hapus, post, put } from '../../api';
import { Bagian, Data, Galat, Isian, Konfirmasi, Tombol, useAksi, useData, useToast } from '../../ui';
import { useT } from '../../i18n';
import { GalatGambar, kecilkanGambar } from '@/components/soal/gambar';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';

interface Kegiatan { catatan: string | null; foto: { id: string }[]; maksFoto: number }

function Isi({ sesiId, k, onUbah }: { sesiId: string; k: Kegiatan; onUbah: () => Promise<void> }) {
  const t = useT().kegiatan.absen;
  const { tampil } = useToast();
  const simpan = useAksi();
  const unggah = useAksi();
  const buang = useAksi();
  const [catatan, setCatatan] = useState(k.catatan ?? '');
  const berkas = useRef<HTMLInputElement>(null);
  const [mengecilkan, setMengecilkan] = useState(false);
  const sibukFoto = mengecilkan || unggah.sibuk;
  useEffect(() => { setCatatan(k.catatan ?? ''); }, [k.catatan]);
  const penuh = k.foto.length >= k.maksFoto;

  async function simpanCatatan() {
    const h = await simpan.jalankan(() => put(`/api/sesi/${sesiId}/kegiatan`, { catatan: catatan.trim() || null }));
    if (h !== undefined) { tampil(t.tersimpan); await onUbah(); }
  }

  async function pilih(file: File | undefined) {
    if (!file) return;
    setMengecilkan(true);
    let dataUrl: string;
    try { dataUrl = await kecilkanGambar(file); }
    catch (e) { unggah.setGalat(e instanceof GalatGambar ? t.galatGambar[e.kode] : t.galatGambar.gagalBaca); return; }
    finally { setMengecilkan(false); }
    const h = await unggah.jalankan(() => post(`/api/sesi/${sesiId}/foto`, { dataUrl }));
    if (h !== undefined) { tampil(t.fotoDitambah); await onUbah(); }
  }

  async function hapusFoto(id: string) {
    const h = await buang.jalankan(() => hapus(`/api/foto-kegiatan/${id}`));
    if (h !== undefined) { tampil(t.fotoDihapus); await onUbah(); }
  }

  return <div className="grid gap-4">
    <Isian jenis="teks-panjang" label={t.catatan} petunjuk={t.catatanPetunjuk} value={catatan} maxLength={1000} rows={3}
      onChange={e => setCatatan(e.target.value)} />
    <Galat teks={simpan.galat} />
    <Tombol sibuk={simpan.sibuk} onClick={() => void simpanCatatan()} disabled={(k.catatan ?? '') === catatan.trim()} className="justify-self-start">{t.simpan}</Tombol>

    <div className="grid gap-2 border-t pt-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{t.foto}</span>
        <Badge variant="secondary" className="tabular">{t.fotoN(k.foto.length, k.maksFoto)}</Badge>
      </div>
      <ul className="grid grid-cols-3 gap-2">
        {k.foto.map((f, i) => <li key={f.id} className="relative overflow-hidden rounded-lg border bg-muted">
          <img src={`/api/foto-kegiatan/${f.id}`} alt={t.fotoKe(i + 1)} loading="lazy" className="aspect-square w-full object-cover" />
          <Konfirmasi judul={t.hapusJudul} pesan={t.hapusPesan} yaLabel={t.yaHapus} bahaya sibuk={buang.sibuk} onYa={() => hapusFoto(f.id)}>
            {minta => <button type="button" onClick={minta} aria-label={t.hapusFoto}
              className="absolute right-1 top-1 grid size-11 place-items-center rounded-full bg-card/90 text-destructive shadow-xs hover:bg-card focus-visible:outline-2 focus-visible:outline-ring">
              <Trash2 className="size-4" />
            </button>}
          </Konfirmasi>
        </li>)}
        {!penuh && <li>
          <button type="button" disabled={sibukFoto} aria-busy={sibukFoto} onClick={() => berkas.current?.click()}
            className="grid aspect-square w-full place-items-center content-center gap-1.5 rounded-lg border-2 border-dashed bg-muted/30 text-sm font-medium text-primary hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60">
            {sibukFoto ? <Spinner className="size-6" /> : <ImagePlus className="size-6" />}{t.tambahFoto}
          </button>
        </li>}
      </ul>
      <input ref={berkas} type="file" accept="image/*" className="sr-only" tabIndex={-1}
        onChange={e => { void pilih(e.target.files?.[0]); e.target.value = ''; }} />
      <Galat teks={unggah.galat ?? buang.galat} />
    </div>
  </div>;
}

export function KegiatanSesi({ sesiId, bisa }: { sesiId: string; bisa: boolean }) {
  const t = useT().kegiatan.absen;
  const hasil = useData<Kegiatan>(bisa ? `/api/sesi/${sesiId}/kegiatan` : null);
  return <Bagian judul={t.judul} ket={t.ket}>
    {!bisa ? <p className="text-sm text-muted-foreground">{t.belumBisa}</p>
      : <Data hasil={hasil}>{k => <Isi sesiId={sesiId} k={k} onUbah={() => hasil.muat()} />}</Data>}
  </Bagian>;
}
