import { useId, useState } from 'react';
import { CalendarRange, CalendarSync, MoreVertical, Package, Pencil, Plus, Users } from 'lucide-react';
import { Data, Galat, Isian, Kosong, Layar, Tombol, useAksi, useData, useToast } from '../../ui';
import { patch, post, rupiah } from '../../api';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { IsianRupiah } from '@/components/pola/IsianAngka';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

interface Program { id: string; nama: string; tipe: 'paket' | 'spp'; jumlahPertemuan: number | null; masaBerlakuHari: number | null; harga: number; aktif: boolean }

type MuridPaket = { aktif: boolean; paket: { programId: string; status: string }[] };
const BERJALAN = ['aktif', 'dibekukan', 'belum_mulai'];

const angka = (s: string) => (s.trim() === '' ? NaN : Number(s));

function FormBaru({ onSelesai, onBatal }: { onSelesai: () => void; onBatal: () => void }) {
  const t = useT();
  const tp = t.jadwal.program;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();
  const [tipe, setTipe] = useState<'paket' | 'spp'>('paket');
  const [nama, setNama] = useState('');
  const [jumlah, setJumlah] = useState('8');
  const [masa, setMasa] = useState('60');
  const [harga, setHarga] = useState<number | null>(null);
  const fid = useId();
  const [salah, setSalah] = useState<Record<string, string>>({});

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    const s: Record<string, string> = {};
    const j = angka(jumlah), m = angka(masa), h = harga ?? NaN;
    if (!nama.trim()) s.nama = tp.galat.nama;
    if (tipe === 'paket') {
      if (!Number.isInteger(j) || j < 1 || j > 365) s.jumlah = tp.galat.jumlah;
      if (!Number.isInteger(m) || m < 1 || m > 730) s.masa = tp.galat.masa;
    }
    if (!Number.isInteger(h) || h < 0) s.harga = tp.galat.harga;
    setSalah(s);
    if (Object.keys(s).length) return;
    const badan = tipe === 'paket' ? { tipe, nama: nama.trim(), jumlahPertemuan: j, masaBerlakuHari: m, harga: h } : { tipe, nama: nama.trim(), harga: h };
    const hasil = await jalankan(() => post('/api/program', badan));
    if (hasil !== undefined) { tampil(tp.dibuat); onSelesai(); }
  }

  const pilihan = [
    { nilai: 'paket' as const, judul: tp.jenisPaket.judul, ket: tp.jenisPaket.ket, ikon: Package },
    { nilai: 'spp' as const, judul: tp.jenisSpp.judul, ket: tp.jenisSpp.ket, ikon: CalendarSync },
  ];
  return <DialogResponsif buka setBuka={b => { if (!b) onBatal(); }} judul={tp.baru} ket={tp.formBaru.ket}
    kaki={<><Tombol onClick={onBatal}>{t.umum.batal}</Tombol><Tombol varian="utama" type="submit" form={fid} sibuk={sibuk}>{tp.formBaru.simpan}</Tombol></>}>
  <form id={fid} className="grid gap-4" onSubmit={kirim} noValidate aria-label={tp.baru}>
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">{tp.formBaru.jenis}</span>
      <ToggleGroup type="single" variant="outline" spacing={2} value={tipe} onValueChange={v => { if (v) setTipe(v as 'paket' | 'spp'); }} aria-label={tp.formBaru.jenis} className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
        {pilihan.map(p => <ToggleGroupItem key={p.nilai} value={p.nilai}
          className="h-auto md:h-auto min-h-16 w-full flex-col items-start justify-start gap-0.5 rounded-lg! border px-3 py-2.5 text-left data-[state=on]:border-primary data-[state=on]:bg-secondary data-[state=on]:text-foreground">
          <span className="flex items-center gap-2 font-semibold"><p.ikon className="size-4 text-primary" />{p.judul}</span>
          <span className="text-xs font-normal text-muted-foreground">{p.ket}</span>
        </ToggleGroupItem>)}
      </ToggleGroup>
    </div>
    <Isian label={tp.formBaru.nama} value={nama} onChange={e => setNama(e.target.value)} galat={salah.nama} maxLength={120} petunjuk={tp.formBaru.petunjuk} />
    {tipe === 'paket' && <div className="grid gap-4 sm:grid-cols-2">
      <Isian label={tp.formBaru.jumlah} inputMode="numeric" value={jumlah} onChange={e => setJumlah(e.target.value)} galat={salah.jumlah} />
      <Isian label={tp.formBaru.masa} inputMode="numeric" value={masa} onChange={e => setMasa(e.target.value)} galat={salah.masa} />
    </div>}
    <IsianRupiah label={tipe === 'paket' ? tp.formBaru.hargaPaket : tp.formBaru.hargaBulan} nilai={harga} onUbah={setHarga} galat={salah.harga} />
    <p className="text-sm text-muted-foreground">{tp.formBaru.catatan}</p>
    <Galat teks={galat} />
  </form>
  </DialogResponsif>;
}

function FormUbah({ p, onSelesai, onBatal }: { p: Program; onSelesai: () => void; onBatal: () => void }) {
  const t = useT();
  const tp = t.jadwal.program;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();
  const [nama, setNama] = useState(p.nama);
  const [harga, setHarga] = useState<number | null>(p.harga);
  const fid = useId();
  const [salah, setSalah] = useState<Record<string, string>>({});

  async function simpan(e: React.FormEvent) {
    e.preventDefault();
    const s: Record<string, string> = {};
    const h = harga ?? NaN;
    if (!nama.trim()) s.nama = tp.galat.nama;
    if (!Number.isInteger(h) || h < 0) s.harga = tp.galat.harga;
    setSalah(s);
    if (Object.keys(s).length) return;
    const hasil = await jalankan(() => patch(`/api/program/${p.id}`, { nama: nama.trim(), harga: h }));
    if (hasil !== undefined) { tampil(tp.diperbarui); onSelesai(); }
  }
  return <DialogResponsif buka setBuka={b => { if (!b) onBatal(); }} judul={tp.formUbah.judul} ket={tp.formUbah.ket}
    kaki={<><Tombol onClick={onBatal}>{t.umum.batal}</Tombol><Tombol varian="utama" type="submit" form={fid} sibuk={sibuk}>{t.umum.simpan}</Tombol></>}>
  <form id={fid} className="grid gap-4" onSubmit={simpan} noValidate aria-label={tp.formUbah.aria(p.nama)}>
    <Isian label={tp.formBaru.nama} value={nama} onChange={e => setNama(e.target.value)} galat={salah.nama} maxLength={120} />
    <IsianRupiah label={tp.formUbah.harga} nilai={harga} onUbah={setHarga} galat={salah.harga} />
    <Galat teks={galat} />
  </form>
  </DialogResponsif>;
}

function KartuProgram({ p, pemakai, onUbah, onSelesai }: { p: Program; pemakai: number | null; onUbah: () => void; onSelesai: () => void }) {
  const tp = useT().jadwal.program;
  const k = tp.kartu;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();

  async function aturAktif(aktif: boolean) {
    const hasil = await jalankan(() => patch(`/api/program/${p.id}`, { aktif }));
    if (hasil === undefined) return;
    onSelesai();
    tampil(aktif ? tp.diaktifkan(p.nama) : tp.dinonaktifkan(p.nama), { urungkan: async () => { await patch(`/api/program/${p.id}`, { aktif: !aktif }); onSelesai(); } });
  }

  return <li className={cn('grid content-between gap-4 rounded-xl border bg-card p-4 shadow-xs transition-opacity', !p.aktif && 'bg-muted/50 opacity-75')}>
    <div className="grid gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0 gap-1.5">
          <Badge variant="outline" className={cn('w-fit font-medium', p.tipe === 'paket' ? 'border-primary/15 bg-secondary text-secondary-foreground' : 'border-success/20 bg-success-soft text-success')}>{p.tipe === 'paket' ? k.paket : k.spp}</Badge>
          <h2 className="text-base font-semibold leading-snug">{p.nama}</h2>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" className="-mr-1 -mt-1 shrink-0" aria-label={k.menu(p.nama)}><MoreVertical /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end"><DropdownMenuItem onSelect={onUbah}><Pencil />{k.ubah}</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
      </div>
      <p className="text-2xl font-semibold tracking-tight tabular">{rupiah(p.harga)}{p.tipe === 'spp' && <span className="text-sm font-normal text-muted-foreground">{k.perBulan}</span>}</p>
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <CalendarRange className="size-4 shrink-0" />
        {p.tipe === 'paket'
          ? <span className="tabular">{k.pertemuan(p.jumlahPertemuan, p.masaBerlakuHari)}</span>
          : <span>{k.ditagihBulanan}</span>}
      </p>
      {pemakai !== null && <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Users className="size-4 shrink-0" /><span className="tabular">{k.dipakai(pemakai)}</span></p>}
    </div>
    <div className="grid gap-2">
      <Galat teks={galat} />
      <label className="flex min-h-11 items-center justify-between gap-3 border-t pt-3 text-sm font-medium">
        <span>{p.aktif ? k.aktifDijual : k.nonaktif}</span>
        <Switch checked={p.aktif} disabled={sibuk} onCheckedChange={v => void aturAktif(v)} aria-label={k.aktifLabel(p.nama)} />
      </label>
    </div>
  </li>;
}

export default function ProgramHalaman() {
  const t = useT();
  const tp = t.jadwal.program;
  const hasil = useData<Program[]>('/api/program');
  const murid = useData<MuridPaket[]>('/api/murid');
  const pemakai = (id: string) => murid.data ? murid.data.filter(m => m.aktif && m.paket.some(x => x.programId === id && BERJALAN.includes(x.status))).length : null;
  const [mode, setMode] = useState<null | 'baru' | Program>(null);
  const selesai = () => { setMode(null); void hasil.muat(); };
  const tutup = () => setMode(null);
  const baru = () => setMode('baru');

  return <Layar judul={tp.judul} ket={tp.ket} kembali="/lainnya" kembaliTeks={t.shell.menu.lainnya}
    aksi={<Tombol varian="utama" onClick={baru}><Plus />{tp.baru}</Tombol>}>
    <Data hasil={hasil} kosong={d => d.length === 0}
      kosongTampil={<Kosong ikon={Package} judul={tp.kosongJudul} ket={tp.kosongKet} aksi={<Tombol varian="utama" onClick={baru}><Plus />{tp.baru}</Tombol>} />}>
      {d => <ul aria-label={tp.daftarAria} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {d.map(p => <KartuProgram key={p.id} p={p} pemakai={pemakai(p.id)} onUbah={() => setMode(p)} onSelesai={() => void hasil.muat()} />)}
      </ul>}
    </Data>

    {mode === 'baru' && <FormBaru onSelesai={selesai} onBatal={tutup} />}
    {mode !== null && mode !== 'baru' && <FormUbah key={mode.id} p={mode} onSelesai={selesai} onBatal={tutup} />}
  </Layar>;
}
