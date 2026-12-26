import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Building2, CalendarOff, Code, Coins, CreditCard, Database, Gem, FileText, Info, KeyRound, Link2, MessageCircle, Pencil, SlidersHorizontal, Sparkles, UserPlus, Users, type LucideIcon } from 'lucide-react';
import { patch, pesanGalat, post, rupiah, tampilNomor, tgl, tglJam } from '../../api';
import { BarSisa, Data, Galat, InisialAvatar, Isian, Konfirmasi, Kosong, Layar, Statistik, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { IsianNomorWa, IsianRupiah, nomorWaSah } from '@/components/pola/IsianAngka';
import { BilahAksi, KerangkaTabel } from '@/components/pola/Ringan';
import { KepalaUrut, TabelData, type ColumnDef, type Saring } from '@/components/pola/TabelData';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Field, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { BAHASA, useBahasa, useT, type Bahasa } from '@/i18n';
import { DialogTautan, pesanTautan, type HasilTautan } from './TautanMasuk';
import { Sakelar, tautanBantuan } from './umum';
import { GalatPaket } from '../langganan/NaikPaket';
import { teksPaket, type InfoLangganan } from '../langganan/bersama';
import { BayarOnlineSetelan } from './BayarOnlineSetelan';
import { LogoSetelan } from './LogoSetelan';
import { BagianData, BagianLibur } from './Kendali';
import { BagianKunciAi, type InfoKunciAi } from './KunciAi';
import { BagianApi } from './ApiWebhook';

const ZONA = [{ v: 'Asia/Jakarta', l: 'WIB (Asia/Jakarta)' }, { v: 'Asia/Makassar', l: 'WITA (Asia/Makassar)' }, { v: 'Asia/Jayapura', l: 'WIT (Asia/Jayapura)' }];
type KunciKuota = 'hadir' | 'alpa' | 'izin' | 'izin_mendadak' | 'sakit';
const KUNCI_KUOTA: KunciKuota[] = ['hadir', 'alpa', 'izin', 'izin_mendadak', 'sakit'];
const KUOTA_BAWAAN: Record<KunciKuota, number> = { hadir: 1, alpa: 1, izin: 0, izin_mendadak: 1, sakit: 0 };

interface Anggota { id: string; nama: string; email: string; msisdn: string | null; peran: 'owner' | 'admin' | 'tutor'; tarifSesi: number | string; aktif: boolean; }

const digit = (t: string) => t.replace(/\D/g, '');

type IdBagian = 'profil' | 'kuota' | 'laporan' | 'tim' | 'kredit' | 'ai' | 'paket' | 'bayar' | 'libur' | 'data' | 'api';
const SEMUA_BAGIAN: { id: IdBagian; ikon: LucideIcon }[] = [
  { id: 'profil', ikon: Building2 }, { id: 'kuota', ikon: SlidersHorizontal }, { id: 'laporan', ikon: FileText }, { id: 'tim', ikon: Users }, { id: 'kredit', ikon: Sparkles }, { id: 'ai', ikon: KeyRound }, { id: 'paket', ikon: Gem },
  { id: 'bayar', ikon: CreditCard }, { id: 'libur', ikon: CalendarOff }, { id: 'data', ikon: Database }, { id: 'api', ikon: Code },
];
/** Section label and note: the holiday and data sections keep their copy in the kendali dictionary. */
const useLabelBagian = () => { const t = useT(); return (id: string): { label: string; ket: string } => id === 'ai' ? t.kunciAi.bagian : (t.lainnya.pengaturan.bagian as Record<string, { label: string; ket: string }>)[id] ?? ({ ...t.kendali.bagian, ...t.apiPublik.bagian } as Record<string, { label: string; ket: string }>)[id]!; };

export default function Halaman() {
  const x = useT().lainnya.pengaturan;
  const { pengelola } = useSaya();
  return <Layar judul={x.judul} ket={x.ket} kembali="/lainnya" kembaliTeks={x.kembali} lebar="sedang">
    {!pengelola ? <Kosong judul={x.hanyaPengelola} ket={x.hanyaPengelolaKet} /> : <Isi />}
  </Layar>;
}

/** One section: stays mounted when not selected so unsaved input is not lost. */
function Seksi({ id, aktif, children }: { id: string; aktif: boolean; children: ReactNode }) {
  const b = useLabelBagian()(id);
  return <section id={`bagian-${id}`} hidden={!aktif} aria-labelledby={`judul-${id}`} className="grid min-w-0 content-start gap-4">
    <div className="grid gap-1"><h2 id={`judul-${id}`} className="text-base font-semibold">{b.label}</h2><p className="text-sm text-muted-foreground">{b.ket}</p></div>
    {children}
  </section>;
}

/** Form for one section. The sticky save bar only appears when there are changes; "saved" is shown only via toast. */
function KartuForm({ children, kotor, sibuk, galat, bisaUbah, onKirim, onBatal }: {
  children: ReactNode; kotor: boolean; sibuk: boolean; galat: string | null; bisaUbah: boolean; onKirim: (e: FormEvent) => void; onBatal: () => void;
}) {
  const x = useT().lainnya.pengaturan;
  return <form onSubmit={onKirim} className="grid gap-3">
    <div className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5">{children}<Galat teks={galat} /></div>
    {bisaUbah && kotor && <BilahAksi className="justify-between">
      <p className="text-sm text-muted-foreground">{x.adaPerubahan}</p>
      <div className="flex gap-2">
        <Tombol varian="hantu" onClick={onBatal} disabled={sibuk}>{x.batal}</Tombol>
        <Tombol type="submit" varian="utama" sibuk={sibuk}>{x.simpanPerubahan}</Tombol>
      </div>
    </BilahAksi>}
  </form>;
}

const PILIHAN_BAHASA = BAHASA.map(b => ({ v: b.kode as string, l: b.nama }));

function PilihIsian({ label, value, onChange, pilihan, disabled, petunjuk }: { label: string; value: string; onChange: (v: string) => void; pilihan: { v: string; l: string }[]; disabled?: boolean; petunjuk?: string }) {
  return <Field className="gap-1.5">
    <FieldLabel>{label}</FieldLabel>
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className="h-11 w-full bg-card md:h-9"><SelectValue /></SelectTrigger>
      <SelectContent>{pilihan.map(o => <SelectItem key={o.v} value={o.v}>{o.l}</SelectItem>)}</SelectContent>
    </Select>
    {petunjuk && <p className="text-xs text-muted-foreground">{petunjuk}</p>}
  </Field>;
}

function Isi() {
  const x = useT().lainnya.pengaturan;
  const { saya } = useSaya();
  const owner = saya.peran === 'owner';
  const [sp, setSp] = useSearchParams();
  // Own AI key: the server answers aktif:false while the vault is off.
  const kunciAi = useData<InfoKunciAi>(owner && !saya.demo ? '/api/ai-kunci' : null);
  // AI credit is only shown when billing is on; the plan only to the owner who pays for it.
  const BAGIAN = SEMUA_BAGIAN.filter(b => (b.id !== 'kredit' || saya.berbayar) && (b.id !== 'ai' || kunciAi.data?.aktif) && (b.id !== 'paket' || (saya.berbayar && owner && !saya.demo)) && ((b.id !== 'data' && b.id !== 'api') || owner) && (b.id !== 'bayar' || (owner && !!saya.bayarOnline)));
  const labelBagian = useLabelBagian();
  const p = sp.get('bagian');
  const aktif = BAGIAN.some(b => b.id === p) ? p! : 'profil';
  const pilih = (id: string) => setSp(id === 'profil' ? {} : { bagian: id }, { replace: true });

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:gap-6">
    {!owner && <Alert><Info /><AlertDescription>{x.hanyaPemilik}</AlertDescription></Alert>}
    <Tabs value={aktif} onValueChange={pilih} className="lg:hidden">
      <TabsList className="h-auto w-full justify-start overflow-x-auto" aria-label={x.bagianLabel}>
        {BAGIAN.map(b => <TabsTrigger key={b.id} value={b.id} className="min-h-9 flex-none px-3">{labelBagian(b.id).label}</TabsTrigger>)}
      </TabsList>
    </Tabs>
    <div className="grid items-start gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
      <nav aria-label={x.bagianLabel} className="hidden gap-1 lg:sticky lg:top-20 lg:grid">
        {BAGIAN.map(b => <button key={b.id} type="button" onClick={() => pilih(b.id)} aria-current={aktif === b.id ? 'page' : undefined}
          className={cn('flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring', aktif === b.id ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground')}>
          <b.ikon aria-hidden className="size-4" />{labelBagian(b.id).label}
        </button>)}
      </nav>
      <div className="min-w-0">
        <Seksi id="profil" aktif={aktif === 'profil'}><Profil owner={owner} /><LogoSetelan />{owner && !saya.demo && <IzinMarketing />}</Seksi>
        <Seksi id="kuota" aktif={aktif === 'kuota'}><Kuota owner={owner} /></Seksi>
        <Seksi id="laporan" aktif={aktif === 'laporan'}><Laporan owner={owner} /></Seksi>
        <Seksi id="tim" aktif={aktif === 'tim'}><Tim owner={owner} mode={saya.mode} /></Seksi>
        {saya.berbayar && <Seksi id="kredit" aktif={aktif === 'kredit'}><Kredit /></Seksi>}
        {kunciAi.data?.aktif && <Seksi id="ai" aktif={aktif === 'ai'}><BagianKunciAi info={kunciAi.data} setInfo={kunciAi.setData} muat={kunciAi.muat} /></Seksi>}
        {saya.berbayar && owner && !saya.demo && <Seksi id="paket" aktif={aktif === 'paket'}><PaketSaya /></Seksi>}
        {owner && saya.bayarOnline && <Seksi id="bayar" aktif={aktif === 'bayar'}><BayarOnlineSetelan /></Seksi>}
        <Seksi id="libur" aktif={aktif === 'libur'}><BagianLibur owner={owner} /></Seksi>
        {owner && <Seksi id="data" aktif={aktif === 'data'}><BagianData /></Seksi>}
        {owner && <Seksi id="api" aktif={aktif === 'api'}>{aktif === 'api' && <BagianApi />}</Seksi>}
      </div>
    </div>
  </div>;
}

interface MutasiKredit { id: number; jumlah: number; jenis: string; jenisAi: string | null; referensi: string | null; catatan: string | null; pada: string; }
interface InfoKredit { berbayar: boolean; saldo: number; gratis: { batas: number; terpakai: number; sisa: number }; biaya: Record<string, number>; bisaIsiUlang: boolean; riwayat: MutasiKredit[]; }

/** AI credit: balance, free uses this month, prices, how to top up (manual transfer via WhatsApp), history. */
function Kredit() {
  const x = useT().lainnya.kredit;
  const xl = useT().langganan;
  const { saya } = useSaya();
  const bantuan = tautanBantuan(saya.bantuanWa, x.isiPesan(saya.nama));
  const info = useData<InfoKredit>('/api/kredit');
  return <Data hasil={info}>{k => <div className="grid gap-4">
    <div className="grid gap-3 sm:grid-cols-2">
      <Statistik ikon={Coins} label={x.saldo} nilai={x.saldoKet(k.saldo)} nada={k.saldo > 0 ? 'ok' : ''} redup={k.saldo <= 0} />
      {k.gratis.batas > 0 && <div className="grid content-start gap-2 rounded-xl border bg-card p-3 shadow-xs md:p-4">
        <span className="text-xs font-medium text-muted-foreground md:text-sm">{x.gratis}</span>
        <span className="text-xl font-semibold tracking-tight tabular md:text-2xl">{x.gratisKet(k.gratis.sisa, k.gratis.batas)}</span>
        <BarSisa sisa={k.gratis.sisa} total={k.gratis.batas} />
        <span className="text-xs text-muted-foreground">{x.gratisReset}</span>
      </div>}
    </div>

    <section className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs md:p-5" aria-labelledby="kredit-isi">
      <h3 id="kredit-isi" className="text-sm font-semibold">{x.isiJudul}</h3>
      {k.bisaIsiUlang ? <>
        <p className="text-sm text-muted-foreground">{x.isiKet}</p>
        {x.infoTransfer && <p className="whitespace-pre-line text-sm">{x.infoTransfer}</p>}
        <div className="flex flex-wrap gap-2">
          {saya.peran === 'owner' && <Tombol varian="utama" ke="/harga#kredit"><Coins />{xl.beliKredit}</Tombol>}
          {bantuan && <Tombol className="w-fit" onClick={() => window.open(bantuan, '_blank', 'noopener,noreferrer')}><MessageCircle />{x.isiTombol}</Tombol>}
        </div>
      </> : <p className="text-sm text-muted-foreground">{x.demo}</p>}
    </section>

    <section className="grid gap-2 rounded-xl border bg-card p-4 shadow-xs md:p-5" aria-labelledby="kredit-biaya">
      <h3 id="kredit-biaya" className="text-sm font-semibold">{x.biaya}</h3>
      <dl className="grid gap-1.5 text-sm">
        {Object.entries(k.biaya).map(([j, n]) => <div key={j} className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{x.jenis[j] ?? j}</dt><dd className="tabular font-medium">{x.saldoKet(n)}</dd>
        </div>)}
      </dl>
      <p className="text-xs text-muted-foreground">{x.biayaKet}</p>
    </section>

    <section className="grid gap-2" aria-labelledby="kredit-riwayat">
      <h3 id="kredit-riwayat" className="px-1 text-sm font-semibold">{x.riwayat}</h3>
      {k.riwayat.length === 0 ? <Kosong judul={x.riwayatKosong} ikon={Coins} /> :
        <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
          {k.riwayat.map(m => <li key={m.id} className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="grid min-w-0 gap-0.5">
              <span className="text-sm font-medium">{x.mutasi[m.jenis] ?? m.jenis}{m.jenisAi ? `: ${x.jenis[m.jenisAi] ?? m.jenisAi}` : ''}</span>
              {m.catatan && <span className="truncate text-xs text-muted-foreground">{m.catatan}</span>}
              <span className="text-xs text-muted-foreground">{tglJam(m.pada)}</span>
            </div>
            <span className={cn('shrink-0 text-sm font-semibold tabular', m.jumlah > 0 ? 'text-success' : 'text-foreground')}>{m.jumlah > 0 ? `+${m.jumlah}` : m.jumlah}</span>
          </li>)}
        </ul>}
    </section>
  </div>}</Data>;
}

/**
 * The owner's plan (free, Pro until a date, lifetime): what it allows, what this institution uses of
 * it, how to buy, and manual orders still waiting for a transfer. Decision 0006.
 */
function PaketSaya() {
  const x = useT().langganan;
  const { saya } = useSaya();
  const info = useData<InfoLangganan>('/api/langganan');
  const efektif = saya.paket;
  const pakai = saya.pemakaian;
  return <Data hasil={info}>{d => {
    const b = efektif?.batas ?? d.batasPaket[d.paket.jenis];
    const cara = d.pembayaran.mode === 'whatsapp' ? x.bagian.caraBeliWa : d.pembayaran.mode === 'email' ? x.bagian.caraBeliEmail(d.pembayaran.email) : x.bagian.caraBeliMidtrans;
    return <div className="grid gap-4">
      <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs md:p-5">
        <div className="grid gap-1">
          <span className="text-sm text-muted-foreground">{x.paketAnda}</span>
          <span className="text-xl font-semibold tracking-tight">{efektif ? x.namaPaket[efektif.jenis] : teksPaket(d.paket, x)}</span>
          {efektif?.jenis === 'pro' && efektif.sampai && <span className="text-sm">{efektif.dalamTenggang && efektif.tenggangSampai
            ? x.bagian.tenggang(tgl(efektif.tenggangSampai)) : x.bagian.sampai(tgl(efektif.sampai))}</span>}
          <span className="text-sm text-muted-foreground">{x.bagian.ket}</span>
        </div>
        <Tombol varian={d.paket.jenis === 'gratis' ? 'utama' : 'biasa'} className="w-fit" ke="/harga"><Gem />{x.lihatPaket}</Tombol>
      </div>

      <section aria-labelledby="paket-pakai" className="grid gap-2 rounded-xl border bg-card p-4 shadow-xs md:p-5">
        <h3 id="paket-pakai" className="text-sm font-semibold">{x.bagian.pemakaian}</h3>
        <dl className="grid gap-3">
          {pakai && <Pakai label={x.bagian.muridAktif} n={pakai.muridAktif} batas={b.muridAktif} />}
          {pakai && <Pakai label={x.bagian.tim} n={pakai.tim} batas={b.tim} />}
          <Pakai label={x.bagian.lembaga} n={d.lembaga.dimiliki} batas={b.lembaga} />
          <Pakai label={x.bagian.penyimpanan} n={d.penyimpananTerpakai} batas={b.penyimpanan} format={x.nilai.ukuran} />
          <div className="flex justify-between gap-3 text-sm"><dt className="text-muted-foreground">{x.bagian.waOtomatis}</dt>
            <dd className="font-medium">{b.waOtomatis ? x.nilai.termasuk : x.nilai.tidakTermasuk}</dd></div>
        </dl>
      </section>

      <section aria-labelledby="paket-beli" className="grid gap-2 rounded-xl border bg-card p-4 shadow-xs md:p-5">
        <h3 id="paket-beli" className="text-sm font-semibold">{x.bagian.caraBeli}</h3>
        <p className="text-sm text-muted-foreground">{cara}</p>
        {d.menunggu.length > 0 && <div className="grid gap-1.5 pt-1">
          <h4 className="text-sm font-medium">{x.bagian.menunggu}</h4>
          <ul className="divide-y rounded-lg border">
            {d.menunggu.map(o => <li key={o.id}>
              <Link to={`/checkout/selesai?pesanan=${o.id}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2.5 text-sm transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                <span className="min-w-0">{x.checkout.namaProduk[o.produk] ?? o.produk} <span className="text-muted-foreground tabular">{rupiah(o.jumlah)}</span></span>
                <span className="font-mono font-medium">{o.referensi}</span>
              </Link>
            </li>)}
          </ul>
        </div>}
      </section>
    </div>;
  }}</Data>;
}

/** "12 of 15" with a bar when the plan caps it; the bare count when it does not. */
function Pakai({ label, n, batas, format }: { label: string; n: number; batas: number | null; /** e.g. bytes as MB or GB */ format?: (n: number) => string }) {
  const x = useT().langganan;
  return <div className="grid gap-1.5">
    <div className="flex justify-between gap-3 text-sm"><dt className="text-muted-foreground">{label}</dt>
      <dd className="shrink-0 font-medium tabular">{format && batas !== null ? x.bagian.dari(format(n), format(batas)) : x.bagian.dariBatas(n, batas)}{batas === null && <span className="font-normal text-muted-foreground"> ({x.bagian.tanpaBatas})</span>}</dd></div>
    {batas !== null && <BarSisa sisa={Math.max(0, batas - n)} total={batas} />}
  </div>;
}

function Profil({ owner }: { owner: boolean }) {
  const x = useT().lainnya.pengaturan;
  const { bahasa, ubah: ubahBahasa } = useBahasa();
  const { saya, muat: muatSaya } = useSaya();
  const { tampil } = useToast();
  const awal = useMemo(() => ({ nama: saya.nama, kota: saya.kota ?? '', zonaWaktu: saya.zonaWaktu, kontak: saya.kontakMsisdn ? digit(tampilNomor(saya.kontakMsisdn)) : '', bahasaWali: (saya.bahasaWali ?? 'id') as Bahasa }), [saya]);
  const kunci = JSON.stringify(awal);
  const [f, setF] = useState(awal);
  useEffect(() => { setF(awal); }, [kunci]); // eslint-disable-line react-hooks/exhaustive-deps
  const simpan = useAksi();
  const [salah, setSalah] = useState<{ nama?: string; kontak?: string }>({});

  const ubah: Record<string, unknown> = {};
  if (f.nama.trim() !== awal.nama) ubah.nama = f.nama.trim();
  if (f.kota.trim() !== awal.kota) ubah.kota = f.kota.trim() || null;
  if (f.zonaWaktu !== awal.zonaWaktu) ubah.zonaWaktu = f.zonaWaktu;
  if (f.kontak !== awal.kontak) ubah.kontakMsisdn = f.kontak || null;
  if (f.bahasaWali !== awal.bahasaWali) ubah.bahasaWali = f.bahasaWali;
  const kotor = Object.keys(ubah).length > 0;

  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    const s: { nama?: string; kontak?: string } = {};
    if (f.nama.trim().length < 2) s.nama = x.namaMin;
    if (f.kontak && !nomorWaSah(f.kontak)) s.kontak = x.nomorSalah;
    setSalah(s);
    if (s.nama || s.kontak) return;
    const ok = await simpan.jalankan(() => patch('/api/lembaga', ubah));
    if (ok) { await muatSaya(); tampil(x.profilTersimpan); }
  };

  return <KartuForm kotor={kotor} sibuk={simpan.sibuk} galat={simpan.galat} bisaUbah={owner} onKirim={e => void kirim(e)} onBatal={() => { setF(awal); setSalah({}); }}>
    <Isian label={x.namaLembaga} value={f.nama} disabled={!owner} galat={salah.nama} onChange={e => setF({ ...f, nama: e.target.value })} />
    <div className="grid gap-4 sm:grid-cols-2">
      <Isian label={x.kota} value={f.kota} disabled={!owner} onChange={e => setF({ ...f, kota: e.target.value })} />
      <PilihIsian label={x.zonaWaktu} value={f.zonaWaktu} disabled={!owner} onChange={v => setF({ ...f, zonaWaktu: v })} pilihan={ZONA} />
    </div>
    <IsianNomorWa label={x.nomorWaAnda} petunjuk={x.nomorWaAndaKet} nilai={f.kontak} galat={salah.kontak} onUbah={v => owner && setF({ ...f, kontak: v })} />
    <div className="grid gap-4 sm:grid-cols-2">
      <PilihIsian label={x.bahasaAplikasi} value={bahasa} onChange={v => ubahBahasa(v as Bahasa)} pilihan={PILIHAN_BAHASA} petunjuk={x.bahasaAplikasiKet} />
      <PilihIsian label={x.bahasaWali} value={f.bahasaWali} disabled={!owner} onChange={v => setF({ ...f, bahasaWali: v as Bahasa })} pilihan={PILIHAN_BAHASA} petunjuk={x.bahasaWaliKet} />
    </div>
  </KartuForm>;
}

function Kuota({ owner }: { owner: boolean }) {
  const x = useT().lainnya.pengaturan;
  const { saya, muat: muatSaya } = useSaya();
  const { tampil } = useToast();
  const awal = useMemo(() => Object.fromEntries(KUNCI_KUOTA.map(k => [k, (saya.aturanKuota?.[k] ?? KUOTA_BAWAAN[k]) === 1])) as Record<KunciKuota, boolean>, [saya]);
  const kunci = JSON.stringify(awal);
  const [f, setF] = useState(awal);
  useEffect(() => { setF(awal); }, [kunci]); // eslint-disable-line react-hooks/exhaustive-deps
  const simpan = useAksi();
  const kuota: Record<string, number> = {};
  for (const k of KUNCI_KUOTA) if (f[k] !== awal[k]) kuota[k] = f[k] ? 1 : 0;
  const kotor = Object.keys(kuota).length > 0;

  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await simpan.jalankan(() => patch('/api/lembaga', { aturanKuota: kuota }));
    if (ok) { await muatSaya(); tampil(x.kuotaTersimpan); }
  };

  return <KartuForm kotor={kotor} sibuk={simpan.sibuk} galat={simpan.galat} bisaUbah={owner} onKirim={e => void kirim(e)} onBatal={() => setF(awal)}>
    <div className="-my-3 divide-y">{x.kuota.map(({ k, l, ket }) => <Sakelar key={k} label={l} ket={ket} checked={f[k]} disabled={!owner} onChange={v => setF({ ...f, [k]: v })} />)}</div>
  </KartuForm>;
}

function Laporan({ owner }: { owner: boolean }) {
  const x = useT().lainnya.pengaturan;
  const { saya, muat: muatSaya } = useSaya();
  const { tampil } = useToast();
  const [v, setV] = useState(saya.laporanOtomatis);
  useEffect(() => { setV(saya.laporanOtomatis); }, [saya.laporanOtomatis]);
  const simpan = useAksi();
  const kotor = v !== saya.laporanOtomatis;
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await simpan.jalankan(() => patch('/api/lembaga', { laporanOtomatis: v }));
    if (ok) { await muatSaya(); tampil(x.laporanTersimpan); }
  };
  return <KartuForm kotor={kotor} sibuk={simpan.sibuk} galat={simpan.galat} bisaUbah={owner} onKirim={e => void kirim(e)} onBatal={() => setV(saya.laporanOtomatis)}>
    <Sakelar className="-my-3" label={x.laporanOtomatis} ket={x.laporanOtomatisKet} checked={v} disabled={!owner} onChange={setV} />
  </KartuForm>;
}

// Marketing consent given in the onboarding wizard; withdrawable here at any time (UU PDP).
function IzinMarketing() {
  const x = useT().lainnya.pengaturan;
  const { tampil } = useToast();
  const hasil = useData<{ profil: { izinMarketing: boolean } | null }>('/api/profil-lembaga');
  const awal = hasil.data?.profil?.izinMarketing ?? false;
  const [v, setV] = useState(awal);
  useEffect(() => { setV(awal); }, [awal]);
  const simpan = useAksi();
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await simpan.jalankan(() => patch('/api/profil-lembaga/izin', { izinMarketing: v }));
    if (ok) { await hasil.muat(); tampil(x.izinMarketingTersimpan); }
  };
  if (hasil.memuat) return null;
  return <KartuForm kotor={v !== awal} sibuk={simpan.sibuk} galat={simpan.galat} bisaUbah onKirim={e => void kirim(e)} onBatal={() => setV(awal)}>
    <Sakelar className="-my-3" label={x.izinMarketing} ket={x.izinMarketingKet} checked={v} onChange={setV} />
  </KartuForm>;
}

// ---------- Team ----------
function Tim({ owner, mode }: { owner: boolean; mode: 'privat' | 'bimbel' }) {
  const t = useT();
  const x = t.lainnya.pengaturan;
  const { saya } = useSaya();
  const hasil = useData<Anggota[]>(mode === 'bimbel' ? '/api/tim' : null);
  const [tambah, setTambah] = useState(false);
  const [ubah, setUbah] = useState<Anggota | null>(null);
  const [tautan, setTautan] = useState<{ a: Anggota; hasil: HasilTautan } | null>(null);
  const { tampil } = useToast();
  const kirimTautan = (a: Anggota) => async () => {
    try {
      const hasil = await post<HasilTautan>(`/api/tim/${a.id}/tautan-masuk`);
      const p = pesanTautan(a.nama, hasil.wa);
      tampil(p.teks, p.info ? { jenis: 'info' } : {});
      setTautan({ a, hasil });
    } catch (e) { tampil(pesanGalat(e), { jenis: 'galat' }); }
  };

  const kolom = useMemo<ColumnDef<Anggota>[]>(() => [
    { accessorKey: 'nama', header: ({ column }) => <KepalaUrut column={column} judul={x.kolomAnggota} />,
      cell: ({ row: { original: a } }) => <span className={cn('flex items-center gap-2.5', !a.aktif && 'text-muted-foreground')}><InisialAvatar nama={a.nama} ukuran="sm" /><span className="grid"><span className="font-medium text-foreground">{a.nama}</span><span className="text-xs text-muted-foreground">{a.email}</span></span></span> },
    { id: 'kontak', accessorFn: a => a.msisdn ?? '', meta: { judul: x.kolomKontak }, header: x.kolomKontak, enableSorting: false, cell: ({ row: { original: a } }) => <span className="tabular">{a.msisdn ? tampilNomor(a.msisdn) : '-'}</span> },
    { id: 'tarif', accessorFn: a => Number(a.tarifSesi), meta: { judul: x.kolomTarif }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomTarif} kanan />,
      cell: ({ row: { original: a } }) => <span className="block text-right tabular">{a.peran === 'owner' ? '-' : rupiah(Number(a.tarifSesi))}</span> },
    { id: 'peran', accessorFn: a => a.peran, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomPeran} />, cell: ({ row: { original: a } }) => <PeranBadge a={a} /> },
    ...(owner ? [{ id: 'ubah', enableSorting: false, header: () => <span className="sr-only">{x.kolomUbah}</span>,
      cell: ({ row: { original: a } }) => <div className="flex justify-end gap-1">
        {a.peran !== 'owner' && a.aktif && <TombolTautan a={a} kirim={kirimTautan(a)} />}
        <Tombol kecil varian="hantu" onClick={() => setUbah(a)} aria-label={x.ubahLabel(a.nama)}><Pencil /></Tombol></div> } as ColumnDef<Anggota>] : []),
  ], [owner, t]);
  const saringTim = useMemo<Saring<Anggota>[]>(() => [
    { id: 'peran', judul: x.kolomPeran, nilai: a => a.peran, label: v => t.lainnya.umum.peran[v] ?? v },
    { id: 'akun', judul: x.saringAkun, nilai: a => (a.aktif ? 'aktif' : 'nonaktif'), opsi: [{ nilai: 'aktif', label: x.akunAktifLabel }, { nilai: 'nonaktif', label: x.akunNonaktifLabel }] },
  ], [t, x]);

  const bantuan = tautanBantuan(saya.bantuanWa, t.lainnya.umum.bantuanModeBimbel);
  if (mode === 'privat') {
    return <div className="rounded-xl border bg-card p-4 shadow-xs md:p-5">
      <p className="text-sm text-muted-foreground">{x.timPrivat}</p>
      {bantuan && <p className="mt-2 text-sm text-muted-foreground">{x.timPindah}<a className="font-medium text-primary underline underline-offset-4" href={bantuan} target="_blank" rel="noopener noreferrer">{x.timPindahLink}</a>.</p>}
    </div>;
  }
  return <div className="grid gap-3">
    <div className="flex items-center justify-between gap-3">
      {owner ? <Tombol varian="utama" onClick={() => setTambah(true)} className="max-sm:w-full"><UserPlus />{x.tambahAnggota}</Tombol> : <p className="text-sm text-muted-foreground">{x.timHanyaPemilik}</p>}
    </div>
    {hasil.data === null && !hasil.galat ? <KerangkaTabel baris={4} /> : <Data hasil={hasil} kosong={d => d.length === 0} kosongTampil={<Kosong judul={x.timKosong} />}>
      {d => <TabelData data={d} kolom={kolom} idBaris={a => a.id} onBaris={owner ? setUbah : undefined} saring={d.length > 6 ? saringTim : undefined} cari={d.length > 6 ? { placeholder: x.cariAnggota, kolom: ['nama', 'email'] } : undefined}
        kartu={a => <div className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-xs">
          <InisialAvatar nama={a.nama} />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className="flex flex-wrap items-center gap-2"><span className="truncate text-sm font-semibold">{a.nama}</span><PeranBadge a={a} /></span>
            <span className="truncate text-xs text-muted-foreground">{a.email}</span>
            <span className="text-xs text-muted-foreground">{a.msisdn && <><span className="tabular">{tampilNomor(a.msisdn)}</span>{a.peran !== 'owner' && ', '}</>}{a.peran !== 'owner' && <><span className="tabular">{rupiah(Number(a.tarifSesi))}</span> {x.perSesi}</>}</span>
          </div>
          {owner && <div className="flex flex-col gap-1.5">
            {a.peran !== 'owner' && a.aktif && <TombolTautan a={a} kirim={kirimTautan(a)} />}
            <Tombol kecil onClick={() => setUbah(a)}>{x.ubah}</Tombol>
          </div>}
        </div>} />}
    </Data>}
    {tambah && <TambahTim tutup={() => setTambah(false)} muat={hasil.muat} />}
    {ubah && <UbahTim a={ubah} tutup={() => setUbah(null)} muat={hasil.muat} />}
    {tautan && <DialogTautan nama={tautan.a.nama} msisdn={tautan.a.msisdn} hasil={tautan.hasil} tutup={() => setTautan(null)} />}
  </div>;
}

/** Send a sign-in link (invite or password reset) to a member, with confirmation. The wrapper stops clicks from the dialog so they do not open the row. */
function TombolTautan({ a, kirim }: { a: Anggota; kirim: () => Promise<void> }) {
  const x = useT().lainnya.pengaturan;
  return <span onClick={e => e.stopPropagation()}>
    <Konfirmasi judul={x.kirimTautanJudul} pesan={x.kirimTautanPesan(a.nama, !!a.msisdn)} yaLabel={x.kirimTautanYa} onYa={kirim}>
      {minta => <Tombol kecil varian="hantu" onClick={minta} aria-label={x.kirimTautanLabel(a.nama)}><Link2 />{x.kirimTautan}</Tombol>}
    </Konfirmasi>
  </span>;
}

function PeranBadge({ a }: { a: Anggota }) {
  const t = useT();
  const peran = t.lainnya.umum.peran[a.peran] ?? a.peran;
  return <Badge variant="outline" className={cn('font-medium', a.aktif ? 'border-primary/15 bg-secondary text-secondary-foreground' : 'bg-muted text-muted-foreground')}>{a.aktif ? peran : t.lainnya.pengaturan.nonaktif(peran)}</Badge>;
}

function UbahTim({ a, tutup, muat }: { a: Anggota; tutup: () => void; muat: () => Promise<void> }) {
  const x = useT().lainnya.pengaturan;
  const { tampil } = useToast();
  const aksi = useAksi();
  const tarifAwal = Number(a.tarifSesi);
  const nomorAwal = a.msisdn ? digit(tampilNomor(a.msisdn)) : '';
  const [tarif, setTarif] = useState<number | null>(tarifAwal);
  const [nomor, setNomor] = useState(nomorAwal);
  const [aktif, setAktif] = useState(a.aktif);
  const [salahNomor, setSalahNomor] = useState<string | null>(null);
  const pemilik = a.peran === 'owner';

  const ubah: Record<string, unknown> = {};
  if ((tarif ?? 0) !== tarifAwal) ubah.tarifSesi = tarif ?? 0;
  if (nomor !== nomorAwal) ubah.nomorWa = nomor || null;
  if (aktif !== a.aktif) ubah.aktif = aktif;
  const kotor = Object.keys(ubah).length > 0;
  const menonaktifkan = a.aktif && !aktif;

  const simpan = async () => {
    if (nomor && !nomorWaSah(nomor)) { setSalahNomor(x.nomorSalah); return; }
    setSalahNomor(null);
    const ok = await aksi.jalankan(() => patch(`/api/tim/${a.id}`, ubah));
    if (ok) { tampil(x.diperbarui(a.nama)); tutup(); await muat(); }
  };

  return <DialogResponsif buka setBuka={b => { if (!b && !aksi.sibuk) tutup(); }} judul={x.ubahJudul(a.nama)} ket={a.email} lebar="sm"
    kaki={<>
      <Tombol onClick={tutup} disabled={aksi.sibuk}>{x.batal}</Tombol>
      {menonaktifkan
        ? <Konfirmasi bahaya sibuk={aksi.sibuk} pesan={x.nonaktifkanTanya(a.nama)} yaLabel={x.nonaktifkanYa} onYa={simpan}>
          {minta => <Tombol varian="bahaya" onClick={minta}>{x.simpan}</Tombol>}
        </Konfirmasi>
        : <Tombol varian="utama" sibuk={aksi.sibuk} disabled={!kotor} onClick={() => void simpan()}>{x.simpan}</Tombol>}
    </>}>
    <IsianRupiah label={x.tarifPerSesi} nilai={tarif} onUbah={setTarif} />
    <IsianNomorWa label={x.nomorWa} nilai={nomor} onUbah={setNomor} galat={salahNomor} />
    {!pemilik && <Sakelar className="rounded-lg border px-3 py-2.5" label={x.akunAktif} ket={x.akunAktifKet} checked={aktif} onChange={setAktif} />}
    <GalatPaket teks={aksi.galat} kode={aksi.kode} detail={aksi.detail} />
  </DialogResponsif>;
}

function TambahTim({ tutup, muat }: { tutup: () => void; muat: () => Promise<void> }) {
  const t = useT();
  const x = t.lainnya.pengaturan;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [f, setF] = useState<{ nama: string; email: string; sandi: string; peran: string; tarif: number | null; nomor: string }>({ nama: '', email: '', sandi: '', peran: 'tutor', tarif: null, nomor: '' });
  const [salah, setSalah] = useState<Record<string, string>>({});
  const [cara, setCara] = useState<'undangan' | 'sandi'>('undangan');
  const [hasil, setHasil] = useState<(HasilTautan & { id: string }) | null>(null);

  const kirim = async (e?: FormEvent) => {
    e?.preventDefault();
    const s: Record<string, string> = {};
    if (!f.nama.trim()) s.nama = x.namaKosong;
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) s.email = x.emailSalah;
    if (cara === 'sandi' && f.sandi.length < 8) s.sandi = x.sandiMin;
    if (f.nomor && !nomorWaSah(f.nomor)) s.nomor = x.nomorSalah;
    setSalah(s);
    if (Object.keys(s).length) return;
    const body: Record<string, unknown> = { nama: f.nama.trim(), email: f.email.trim(), peran: f.peran, tarifSesi: f.tarif ?? 0, ...(cara === 'sandi' ? { sandi: f.sandi } : {}) };
    if (f.nomor) body.nomorWa = f.nomor;
    const ok = await aksi.jalankan(() => post<{ id: string; dariCabang?: boolean } & Partial<HasilTautan>>('/api/tim', body));
    if (!ok) return;
    if (ok.dariCabang) { tampil(x.ditambahkanCabang(f.nama.trim())); tutup(); await muat(); return; }
    if (cara === 'undangan' && ok.tautan && ok.berlakuSampai && ok.wa) {
      const p = pesanTautan(f.nama.trim(), ok.wa);
      tampil(`${x.ditambahkan(f.nama.trim())} ${p.teks}`, p.info ? { jenis: 'info' } : {});
      setHasil({ id: ok.id, tautan: ok.tautan, berlakuSampai: ok.berlakuSampai, tujuan: 'undangan', wa: ok.wa });
      await muat();
      return;
    }
    tampil(x.ditambahkanSandi(f.nama.trim())); tutup(); await muat();
  };

  if (hasil) return <DialogTautan nama={f.nama.trim()} msisdn={f.nomor ? `62${digit(f.nomor).replace(/^62/, '').replace(/^0/, '')}` : null} hasil={hasil} tutup={tutup} />;

  return <DialogResponsif buka setBuka={b => { if (!b && !aksi.sibuk) tutup(); }} judul={x.tambahJudul} ket={cara === 'undangan' ? x.tambahKetUndangan : x.tambahKetSandi} lebar="md"
    kaki={<>
      <Tombol onClick={tutup} disabled={aksi.sibuk}>{x.batal}</Tombol>
      <Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => void kirim()}>{cara === 'undangan' ? x.tambahDanKirim : x.tambah}</Tombol>
    </>}>
    <form onSubmit={e => void kirim(e)} className="grid gap-4">
      <Isian label={x.nama} value={f.nama} galat={salah.nama} onChange={e => setF({ ...f, nama: e.target.value })} />
      <Isian label={x.email} type="email" autoComplete="off" value={f.email} galat={salah.email} onChange={e => setF({ ...f, email: e.target.value })} />
      <div className="grid gap-1.5">
        <span id="cara-masuk" className="text-sm font-medium">{x.caraMasuk}</span>
        <ToggleGroup type="single" variant="outline" spacing={2} value={cara} onValueChange={v => { if (v) setCara(v as 'undangan' | 'sandi'); }} aria-labelledby="cara-masuk" className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
          {[{ v: 'undangan', l: x.caraUndangan, k: x.caraUndanganKet }, { v: 'sandi', l: x.caraSandi, k: x.caraSandiKet }].map(p =>
            <ToggleGroupItem key={p.v} value={p.v} className="h-auto md:h-auto md:h-auto min-h-14 w-full flex-col items-start justify-start gap-0.5 rounded-lg! border px-3 py-2 text-left whitespace-normal data-[state=on]:border-primary data-[state=on]:bg-secondary data-[state=on]:text-foreground">
              <span className="font-semibold">{p.l}</span><span className="text-xs font-normal text-muted-foreground">{p.k}</span>
            </ToggleGroupItem>)}
        </ToggleGroup>
      </div>
      {cara === 'sandi' && <Isian label={x.sandiAwal} type="password" autoComplete="new-password" petunjuk={x.sandiAwalKet} value={f.sandi} galat={salah.sandi} onChange={e => setF({ ...f, sandi: e.target.value })} />}
      <PilihIsian label={x.peran} value={f.peran} onChange={v => setF({ ...f, peran: v })} pilihan={[{ v: 'tutor', l: t.lainnya.umum.peran.tutor! }, { v: 'admin', l: t.lainnya.umum.peran.admin! }]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <IsianRupiah label={x.tarifPerSesi} nilai={f.tarif} onUbah={v => setF({ ...f, tarif: v })} />
        <IsianNomorWa label={x.nomorWa} nilai={f.nomor} galat={salah.nomor} onUbah={v => setF({ ...f, nomor: v })} petunjuk={cara === 'undangan' ? x.nomorUndanganKet : undefined} />
      </div>
      <GalatPaket teks={aksi.galat} kode={aksi.kode} detail={aksi.detail} />
      <button type="submit" hidden disabled={aksi.sibuk} />
    </form>
  </DialogResponsif>;
}
