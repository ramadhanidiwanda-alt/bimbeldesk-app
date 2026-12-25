// Prospective students: sign-ups from the public page and public tryouts, plus prospects staff add by hand.
// Contact is by WhatsApp link only (wa.me, opened by the user); nothing is sent automatically.
import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { ClipboardCheck, Globe, MessageCircle, MoreVertical, Pencil, Plus, Trash2, UserCheck, UserPlus, Users } from 'lucide-react';
import { hapus, patch, post, tampilNomor, tgl } from '../../api';
import { Data, Galat, Isian, InisialAvatar, Kosong, Konfirmasi, Layar, NADA, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { IsianNomorWa, nomorWaSah } from '@/components/pola/IsianAngka';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

export type StatusCalon = 'baru' | 'dihubungi' | 'uji_coba' | 'bergabung' | 'tidak_lanjut';
export interface Calon {
  id: string; namaAnak: string; jenjang: string | null; namaWali: string | null; msisdn: string; catatan: string | null;
  sumber: 'halaman' | 'tryout' | 'manual'; status: StatusCalon; programId: string | null; programNama: string | null;
  tryoutId: string | null; tryoutJudul: string | null; muridId: string | null; dibuatPada: string; diubahPada: string;
}
interface Program { id: string; nama: string; aktif: boolean }

const STATUS: StatusCalon[] = ['baru', 'dihubungi', 'uji_coba', 'bergabung', 'tidak_lanjut'];
const NADA_STATUS: Record<StatusCalon, keyof typeof NADA> = { baru: 'info', dihubungi: 'warn', uji_coba: 'warn', bergabung: 'ok', tidak_lanjut: '' };
type Saring = 'aktif' | 'semua' | StatusCalon;
const BERJALAN: StatusCalon[] = ['baru', 'dihubungi', 'uji_coba'];

/** wa.me link with a ready greeting; the user sends it from their own WhatsApp. */
export const tautanWa = (msisdn: string, teks: string) => `https://wa.me/${msisdn}?text=${encodeURIComponent(teks)}`;

export function StatusCalonBadge({ s }: { s: StatusCalon }) {
  const t = useT().calon;
  return <Badge variant="outline" className={cn('font-medium', NADA[NADA_STATUS[s]])}>{t.status[s] ?? s}</Badge>;
}

function FormCalon({ awal, onSelesai, onBatal }: { awal: Calon | null; onSelesai: () => void; onBatal: () => void }) {
  const t = useT();
  const f = t.calon.form;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();
  const program = useData<Program[]>('/api/program');
  const [namaAnak, setNamaAnak] = useState(awal?.namaAnak ?? '');
  const [jenjang, setJenjang] = useState(awal?.jenjang ?? '');
  const [namaWali, setNamaWali] = useState(awal?.namaWali ?? '');
  const [wa, setWa] = useState(awal ? tampilNomor(awal.msisdn).replace(/-/g, '') : '');
  const [programId, setProgramId] = useState(awal?.programId ?? '');
  const [catatan, setCatatan] = useState(awal?.catatan ?? '');
  const [cek, setCek] = useState(false);
  const fid = useId();

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    setCek(true);
    if (!namaAnak.trim() || !nomorWaSah(wa)) return;
    const body = { namaAnak: namaAnak.trim(), jenjang: jenjang.trim() || null, namaWali: namaWali.trim() || null, msisdn: wa, programId: programId || null, catatan: catatan.trim() || null };
    const r = await jalankan(() => awal ? patch(`/api/calon-murid/${awal.id}`, body) : post('/api/calon-murid', body));
    if (r !== undefined) { tampil(awal ? f.tersimpan : f.ditambah); onSelesai(); }
  }

  const opsiProgram = (program.data ?? []).filter(p => p.aktif || p.id === programId);
  return <DialogResponsif buka setBuka={b => { if (!b) onBatal(); }} judul={awal ? f.judulUbah : f.judulBaru} ket={f.ket}
    kaki={<><Tombol onClick={onBatal}>{t.umum.batal}</Tombol><Tombol varian="utama" type="submit" form={fid} sibuk={sibuk}>{f.simpan}</Tombol></>}>
    <form id={fid} className="grid gap-4" onSubmit={kirim} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Isian label={f.namaAnak} value={namaAnak} maxLength={120} onChange={e => setNamaAnak(e.target.value)} galat={cek && !namaAnak.trim() ? f.galatNama : null} />
        <Isian label={f.jenjang} placeholder={f.jenjangContoh} value={jenjang} maxLength={40} onChange={e => setJenjang(e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Isian label={f.namaWali} value={namaWali} maxLength={120} onChange={e => setNamaWali(e.target.value)} />
        <IsianNomorWa label={f.wa} nilai={wa} onUbah={setWa} galat={cek && !nomorWaSah(wa) ? f.galatWa : null} wajib />
      </div>
      <Isian jenis="pilih" label={f.program} value={programId} onChange={e => setProgramId(e.target.value)}>
        <option value="">{f.tanpaProgram}</option>
        {opsiProgram.map(p => <option key={p.id} value={p.id}>{p.nama}</option>)}
      </Isian>
      <Isian jenis="teks-panjang" label={f.catatan} value={catatan} maxLength={1000} rows={3} onChange={e => setCatatan(e.target.value)} />
      <Galat teks={galat} />
    </form>
  </DialogResponsif>;
}

function FormJadikan({ c, onSelesai, onBatal }: { c: Calon; onSelesai: (muridId: string) => void; onBatal: () => void }) {
  const t = useT();
  const j = t.calon.jadikan;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();
  const [nama, setNama] = useState(c.namaAnak);
  const [jenjang, setJenjang] = useState(c.jenjang ?? '');
  const [namaWali, setNamaWali] = useState(c.namaWali ?? '');
  const [wa, setWa] = useState(tampilNomor(c.msisdn).replace(/-/g, ''));
  const [cek, setCek] = useState(false);
  const fid = useId();

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    setCek(true);
    if (!nama.trim() || !namaWali.trim() || !nomorWaSah(wa)) return;
    const r = await jalankan(() => post<{ muridId: string }>(`/api/calon-murid/${c.id}/jadikan-murid`, { nama: nama.trim(), jenjang: jenjang.trim() || undefined, namaWali: namaWali.trim(), msisdn: wa }));
    if (r) { tampil(j.selesai(nama.trim())); onSelesai(r.muridId); }
  }
  return <DialogResponsif buka setBuka={b => { if (!b) onBatal(); }} judul={j.judul} ket={j.ket}
    kaki={<><Tombol onClick={onBatal}>{t.umum.batal}</Tombol><Tombol varian="utama" type="submit" form={fid} sibuk={sibuk}><UserCheck />{j.simpan}</Tombol></>}>
    <form id={fid} className="grid gap-4" onSubmit={kirim} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Isian label={j.nama} value={nama} maxLength={120} onChange={e => setNama(e.target.value)} galat={cek && !nama.trim() ? t.calon.form.galatNama : null} />
        <Isian label={j.jenjang} value={jenjang} maxLength={40} onChange={e => setJenjang(e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Isian label={j.namaWali} value={namaWali} maxLength={120} onChange={e => setNamaWali(e.target.value)} galat={cek && !namaWali.trim() ? j.galatWali : null} />
        <IsianNomorWa label={j.wa} nilai={wa} onUbah={setWa} galat={cek && !nomorWaSah(wa) ? t.calon.form.galatWa : null} wajib />
      </div>
      <Galat teks={galat} />
    </form>
  </DialogResponsif>;
}

function KartuCalon({ c, onUbah, onJadikan, onSelesai }: { c: Calon; onUbah: () => void; onJadikan: () => void; onSelesai: () => void }) {
  const t = useT();
  const k = t.calon;
  const { saya } = useSaya();
  const navigasi = useNavigate();
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();

  async function aturStatus(s: string) {
    const lama = c.status;
    if (s === lama) return;
    const r = await jalankan(() => patch(`/api/calon-murid/${c.id}`, { status: s }));
    if (r === undefined) return;
    onSelesai();
    tampil(k.aksi.statusDiubah(k.status[s] ?? s), { urungkan: async () => { await patch(`/api/calon-murid/${c.id}`, { status: lama }); onSelesai(); } });
  }
  async function buang() {
    const r = await jalankan(() => hapus(`/api/calon-murid/${c.id}`));
    if (r !== undefined) { tampil(k.aksi.dihapus); onSelesai(); }
  }

  const IkonSumber = c.sumber === 'tryout' ? ClipboardCheck : c.sumber === 'halaman' ? Globe : UserPlus;
  return <li className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs">
    <div className="flex items-start gap-3">
      <InisialAvatar nama={c.namaAnak} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="truncate text-base font-semibold">{c.namaAnak}</h2>
          <StatusCalonBadge s={c.status} />
        </div>
        <p className="text-sm text-muted-foreground">{[c.jenjang, c.namaWali ? k.daftar.wali(c.namaWali) : null].filter(Boolean).join(', ')}</p>
        <p className="text-sm tabular">{tampilNomor(c.msisdn)}</p>
      </div>
      <Konfirmasi bahaya pesan={k.aksi.hapusPesan(c.namaAnak)} yaLabel={k.aksi.hapus} onYa={buang}>
        {minta => <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="-mr-2 -mt-2 shrink-0" aria-label={k.daftar.menuAria(c.namaAnak)}><MoreVertical /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuLabel>{k.aksi.statusLabel}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={c.status} onValueChange={v => void aturStatus(v)}>
              {STATUS.filter(s => s !== 'bergabung' || c.muridId).map(s => <DropdownMenuRadioItem key={s} value={s}>{k.status[s]}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onUbah}><Pencil />{k.aksi.ubah}</DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={minta}><Trash2 />{k.aksi.hapus}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </Konfirmasi>
    </div>
    <ul className="grid gap-1 text-sm text-muted-foreground">
      <li className="flex items-center gap-1.5"><IkonSumber aria-hidden className="size-4 shrink-0" /><span>{c.sumber === 'tryout' && c.tryoutJudul ? k.daftar.dariTryout(c.tryoutJudul) : k.sumber[c.sumber]}</span></li>
      {c.programNama && <li>{k.daftar.minat(c.programNama)}</li>}
      <li className="tabular">{k.daftar.masuk(tgl(c.dibuatPada))}</li>
    </ul>
    {c.catatan && <p className="rounded-lg bg-muted px-3 py-2 text-sm [overflow-wrap:anywhere]">{c.catatan}</p>}
    <Galat teks={galat} />
    <div className="mt-auto grid grid-cols-2 gap-2 border-t pt-3">
      <Button asChild variant="outline" disabled={sibuk}>
        <a href={tautanWa(c.msisdn, k.aksi.waPesan(saya.nama, c.namaAnak))} target="_blank" rel="noopener noreferrer" aria-label={k.aksi.waAria(c.namaAnak)}><MessageCircle />{k.aksi.wa}</a>
      </Button>
      {c.muridId
        ? <Tombol onClick={() => navigasi(`/murid/${c.muridId}`)}><UserCheck />{k.aksi.lihatMurid}</Tombol>
        : <Tombol varian="utama" onClick={onJadikan} disabled={sibuk}><UserCheck />{k.aksi.jadikan}</Tombol>}
    </div>
  </li>;
}

export default function CalonMurid() {
  const t = useT();
  const k = t.calon;
  const hasil = useData<Calon[]>('/api/calon-murid');
  const navigasi = useNavigate();
  const [saring, setSaring] = useState<Saring>('aktif');
  const [mode, setMode] = useState<null | 'baru' | { ubah: Calon } | { jadikan: Calon }>(null);
  const muat = () => void hasil.muat();
  const tutup = () => setMode(null);

  const hitung = (s: Saring) => (hasil.data ?? []).filter(c => s === 'semua' || (s === 'aktif' ? BERJALAN.includes(c.status) : c.status === s)).length;
  const tampilan = useMemo(() => (hasil.data ?? []).filter(c => saring === 'semua' || (saring === 'aktif' ? BERJALAN.includes(c.status) : c.status === saring)), [hasil.data, saring]);
  const pilihan: Saring[] = ['aktif', ...STATUS, 'semua'];
  const label = (s: Saring) => s === 'aktif' ? k.daftar.aktif : s === 'semua' ? k.daftar.semua : k.status[s] ?? s;

  return <Layar judul={k.daftar.judul} ket={k.daftar.ket} kembali="/lainnya" kembaliTeks={t.shell.menu.lainnya}
    aksi={<Tombol varian="utama" onClick={() => setMode('baru')}><Plus />{k.daftar.tambah}</Tombol>}>
    <Data hasil={hasil} kosong={d => d.length === 0}
      kosongTampil={<Kosong ikon={Users} judul={k.daftar.kosongJudul} ket={k.daftar.kosongKet}
        aksi={<div className="flex flex-wrap justify-center gap-2"><Tombol varian="utama" ke="/halaman-lembaga"><Globe />{k.daftar.keHalaman}</Tombol><Tombol onClick={() => setMode('baru')}><Plus />{k.daftar.tambah}</Tombol></div>} />}>
      {() => <div className="grid gap-4">
        <Tabs value={saring} onValueChange={v => setSaring(v as Saring)} className="min-w-0">
          <div className="-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:px-0">
            <TabsList aria-label={k.daftar.saringLabel} className="w-max justify-start group-data-horizontal/tabs:h-11 md:group-data-horizontal/tabs:h-9">
              {pilihan.map(s => <TabsTrigger key={s} value={s} className="flex-none gap-2 px-3">
                {label(s)}<Badge variant="secondary" className="h-5 min-w-5 px-1.5 text-xs tabular">{hitung(s)}</Badge>
              </TabsTrigger>)}
            </TabsList>
          </div>
        </Tabs>
        {tampilan.length === 0
          ? <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">{k.daftar.kosongSaring}</p>
          : <ul aria-label={k.daftar.daftarAria} className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
            {tampilan.map(c => <KartuCalon key={c.id} c={c} onUbah={() => setMode({ ubah: c })} onJadikan={() => setMode({ jadikan: c })} onSelesai={muat} />)}
          </ul>}
      </div>}
    </Data>

    {mode === 'baru' && <FormCalon awal={null} onSelesai={() => { tutup(); muat(); }} onBatal={tutup} />}
    {mode !== null && mode !== 'baru' && 'ubah' in mode && <FormCalon key={mode.ubah.id} awal={mode.ubah} onSelesai={() => { tutup(); muat(); }} onBatal={tutup} />}
    {mode !== null && mode !== 'baru' && 'jadikan' in mode && <FormJadikan key={mode.jadikan.id} c={mode.jadikan} onBatal={tutup}
      onSelesai={id => { tutup(); muat(); navigasi(`/murid/${id}`); }} />}
  </Layar>;
}
