import { useRef, useState } from 'react';
import { Gem, ImageUp, Trash2 } from 'lucide-react';
import { hapus as apiHapus, post } from '../../api';
import { Galat, Konfirmasi, Tombol, useAksi, useSaya, useToast } from '../../ui';
import { useT } from '@/i18n';
import { LogoLembaga, urlLogoStaf } from '@/components/pola/LogoLembaga';

const JENIS = ['image/jpeg', 'image/png', 'image/webp'];
/** The server accepts 512 KB; a data URL is about 4/3 of the bytes. */
const BATAS_DATA_URL = 680_000;
const SISI = 512;

/** Shrinks the picture to at most 512 px on its longest side, PNG first, then WebP or JPEG if PNG is too big. */
async function kecilkan(f: File): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(f);
    const skala = Math.min(1, SISI / Math.max(bmp.width, bmp.height));
    const kanvas = document.createElement('canvas');
    kanvas.width = Math.max(1, Math.round(bmp.width * skala));
    kanvas.height = Math.max(1, Math.round(bmp.height * skala));
    kanvas.getContext('2d')!.drawImage(bmp, 0, 0, kanvas.width, kanvas.height);
    bmp.close();
    for (const [jenis, mutu] of [['image/png', undefined], ['image/webp', 0.9], ['image/jpeg', 0.85]] as const) {
      const d = kanvas.toDataURL(jenis, mutu);
      if (d.startsWith(`data:${jenis}`) && d.length <= BATAS_DATA_URL) return d;
    }
    return null;
  } catch { return null; }
}

/** Settings card for the institution's own logo (a Pro extra; open to everyone while billing is off). */
export function LogoSetelan() {
  const x = useT().orangtua.logo;
  const { saya, muat } = useSaya();
  const { tampil } = useToast();
  const unggah = useAksi();
  const hapus = useAksi();
  const ref = useRef<HTMLInputElement>(null);
  const [galatPilih, setGalatPilih] = useState<string | null>(null);
  const owner = saya.peran === 'owner';
  const info = saya.logo ?? { versi: null, tampil: false, boleh: true };
  const src = urlLogoStaf(info.versi);

  async function pilih(f: File | undefined) {
    setGalatPilih(null);
    if (ref.current) ref.current.value = '';
    if (!f) return;
    if (!JENIS.includes(f.type)) { setGalatPilih(x.jenis); return; }
    const dataUrl = await kecilkan(f);
    if (!dataUrl) { setGalatPilih(x.tidakTerbaca); return; }
    if (await unggah.jalankan(() => post('/api/logo', { dataUrl })) !== undefined) { await muat(); tampil(x.tersimpan); }
  }
  async function buang() {
    if (await hapus.jalankan(() => apiHapus('/api/logo')) !== undefined) { await muat(); tampil(x.dihapus); }
  }

  return <section aria-labelledby="judul-logo" className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5">
    <div className="grid gap-1">
      <h3 id="judul-logo" className="text-sm font-semibold">{x.judul}</h3>
      <p className="text-sm text-muted-foreground">{x.ket}</p>
    </div>
    <div className="flex flex-wrap items-center gap-4">
      {src ? <LogoLembaga nama={saya.nama} src={src} ukuran="xl" className="border" />
        : <LogoLembaga nama={saya.nama} src={null} ukuran="xl" />}
      <div className="grid min-w-0 flex-1 gap-2">
        {!src && <p className="text-sm text-muted-foreground">{x.belumAda}</p>}
        {info.versi && !info.tampil && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{x.proBerhenti}</p>}
        {!info.boleh && !info.versi && <div className="grid gap-2 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground">
          <p><span className="font-medium">{x.pro}</span> {x.proKet}</p>
          <Tombol kecil className="w-fit" ke="/harga"><Gem />{x.lihatPaket}</Tombol>
        </div>}
        {owner && info.boleh && <div className="flex flex-wrap gap-2">
          <input ref={ref} type="file" accept={JENIS.join(',')} className="sr-only" tabIndex={-1} aria-hidden onChange={e => void pilih(e.target.files?.[0])} />
          <Tombol sibuk={unggah.sibuk} onClick={() => ref.current?.click()}><ImageUp />{src ? x.ganti : x.pilih}</Tombol>
          {src && <Konfirmasi judul={x.hapusJudul} pesan={x.hapusPesan} yaLabel={x.hapusYa} bahaya sibuk={hapus.sibuk} onYa={buang}>
            {minta => <Tombol varian="hantu" onClick={minta}><Trash2 />{x.hapus}</Tombol>}
          </Konfirmasi>}
        </div>}
        {owner && info.boleh && <p className="text-xs text-muted-foreground">{x.petunjuk}</p>}
        {!owner && <p className="text-xs text-muted-foreground">{x.hanyaPemilik}</p>}
      </div>
    </div>
    <Galat teks={galatPilih ?? unggah.galat ?? hapus.galat} />
  </section>;
}
