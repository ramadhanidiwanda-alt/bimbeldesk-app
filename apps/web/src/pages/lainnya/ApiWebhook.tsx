// Settings, "API & webhooks" (owner only): keys, webhooks and their delivery log.
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { BookOpen, Gem, History, KeyRound, Pencil, Plus, Power, RefreshCw, Send, ShieldAlert, Trash2, Webhook as IkonWebhook } from 'lucide-react';
import { hapus, patch, pesanGalat, post, tgl, tglJam } from '../../api';
import { Data, Galat, Isian, Konfirmasi, Kosong, NADA, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { TampilRahasia } from '@/components/pola/Kode';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';

interface Kunci { id: string; nama: string; awalan: string; cakupan: string[]; status: string; dibuatPada: string; kedaluwarsaPada: string | null; terakhirDipakaiPada: string | null }
interface DaftarKunci { boleh: boolean; cakupan: string[]; kunci: Kunci[] }
interface Hook { id: string; url: string; peristiwa: string[]; status: string; gagalBeruntun: number; dibuatPada: string }
interface DaftarHook { boleh: boolean; siap: boolean; peristiwa: string[]; webhook: Hook[] }
interface Kiriman { id: string; jenis: string; status: string; percobaan: number; kodeHttp: number | null; galat: string | null; ulang: boolean; dicobaPada: string | null; berikutnyaPada: string | null; dibuatPada: string }

const Lencana = ({ nada, children }: { nada: keyof typeof NADA; children: ReactNode }) => <Badge variant="outline" className={cn('font-medium', NADA[nada])}>{children}</Badge>;
const NADA_KUNCI: Record<string, keyof typeof NADA> = { aktif: 'ok', kedaluwarsa: 'warn', pemilik_berganti: 'warn' };
const NADA_HOOK: Record<string, keyof typeof NADA> = { aktif: 'ok', dijeda: 'bad', pemilik_berganti: 'warn' };
const NADA_KIRIM: Record<string, keyof typeof NADA> = { terkirim: 'ok', gagal: 'bad', antre: 'info' };

function Centang({ label, ket, checked, onChange, children }: { label?: string; ket?: string; checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm"><Checkbox checked={checked} aria-label={label} aria-describedby={ket} onCheckedChange={v => onChange(v === true)} />{children}</label>;
}
function Kartu({ judul, ket, aksi, children }: { judul: string; ket: string; aksi?: ReactNode; children: ReactNode }) {
  return <section className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="grid min-w-0 flex-1 basis-60 gap-1"><h3 className="text-sm font-semibold">{judul}</h3><p className="text-sm text-muted-foreground">{ket}</p></div>{aksi}</div>
    {children}
  </section>;
}

export function BagianApi() {
  const x = useT().apiPublik;
  const { saya } = useSaya();
  const kunci = useData<DaftarKunci>('/api/kunci-api');
  const hook = useData<DaftarHook>('/api/webhook');
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <Alert><ShieldAlert /><AlertDescription>{x.peringatan}</AlertDescription></Alert>
    <Link to="/docs/api" className="inline-flex min-h-11 w-fit items-center gap-2 rounded-md text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"><BookOpen aria-hidden className="size-4" />{x.bacaDocs}</Link>
    {saya.demo && <p className="rounded-lg bg-muted/60 p-3 text-sm">{x.demo}</p>}
    {!saya.demo && kunci.data && !kunci.data.boleh && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/60 p-3">
      <p className="flex items-center gap-2 text-sm"><Gem aria-hidden className="size-4 text-primary" />{x.pro}</p><Tombol kecil ke="/harga">{x.lihatPro}</Tombol>
    </div>}
    <Data hasil={kunci}>{d => <BagianKunci d={d} muat={kunci.muat} />}</Data>
    <Data hasil={hook}>{d => <BagianWebhook d={d} muat={hook.muat} />}</Data>
  </div>;
}

// ---------- Keys ----------
function BagianKunci({ d, muat }: { d: DaftarKunci; muat: () => Promise<void> }) {
  const x = useT().apiPublik, k = x.kunci;
  const { tampil } = useToast();
  const [buka, setBuka] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const cabut = async (id: string) => { setGalat(null); try { await post(`/api/kunci-api/${id}/cabut`); tampil(k.dicabutToast); await muat(); } catch (e) { setGalat(pesanGalat(e)); } };
  const hidup = d.kunci.filter(b => b.status === 'aktif'), lama = d.kunci.filter(b => b.status !== 'aktif');
  const baris = (b: Kunci) => <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
    <div className="grid min-w-0 flex-1 basis-56 gap-1">
      <span className="flex flex-wrap items-center gap-2 text-sm font-medium"><span className="min-w-0 break-words">{b.nama}</span><Lencana nada={NADA_KUNCI[b.status] ?? ''}>{k.status[b.status] ?? b.status}</Lencana></span>
      <span className="font-mono text-sm text-muted-foreground">{b.awalan}…</span>
      <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-muted-foreground"><span title={b.cakupan.join(', ')}>{k.izin(b.cakupan.length)}</span><span>{b.terakhirDipakaiPada ? k.dipakai(tglJam(b.terakhirDipakaiPada)) : k.belumDipakai}</span>
        <span>{b.kedaluwarsaPada ? k.sampai(tgl(b.kedaluwarsaPada)) : k.dibuat(tgl(b.dibuatPada))}</span></span>
    </div>
    {b.status !== 'dicabut' && <Konfirmasi bahaya judul={k.cabut} pesan={k.cabutPesan(b.nama)} yaLabel={k.cabutYa} tidakLabel={x.batal} onYa={() => cabut(b.id)}>{minta => <Tombol kecil onClick={minta} aria-label={k.cabutLabel(b.nama)}>{k.cabut}</Tombol>}</Konfirmasi>}
  </li>;
  return <Kartu judul={k.judul} ket={k.ket} aksi={d.boleh && <Tombol varian="utama" onClick={() => setBuka(true)}><Plus />{k.baru}</Tombol>}>
    <Galat teks={galat} />
    {hidup.length === 0 ? <Kosong ikon={KeyRound} judul={k.kosong} ket={k.kosongKet} /> : <ul aria-label={k.judul} className="grid divide-y">{hidup.map(baris)}</ul>}
    {lama.length > 0 && <details className="text-sm"><summary className="flex min-h-11 cursor-pointer items-center rounded-md font-medium text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">{k.lama(lama.length)}</summary><ul className="grid divide-y">{lama.map(baris)}</ul></details>}
    {buka && <DialogKunci semua={d.cakupan} tutup={() => setBuka(false)} jadi={() => void muat()} />}
  </Kartu>;
}

function DialogKunci({ semua, tutup, jadi }: { semua: string[]; tutup: () => void; jadi: () => void }) {
  const x = useT().apiPublik, k = x.kunci;
  const [nama, setNama] = useState('');
  const [hari, setHari] = useState('');
  const [pilih, setPilih] = useState<Set<string>>(new Set());
  const [kurang, setKurang] = useState(false);
  const [hasil, setHasil] = useState<string | null>(null);
  const aksi = useAksi();
  const area = [...new Set(semua.map(c => c.split(':')[0]!))];
  const ubah = (c: string, v: boolean) => { setKurang(false); setPilih(s => { const n = new Set(s), a = c.split(':')[0]!;
    // Change always comes with Read (a change answers with the row), so the two boxes move together.
    if (v) { n.add(c); n.add(`${a}:read`); } else { n.delete(c); if (c.endsWith(':read')) n.delete(`${a}:write`); }
    return n;
  }); };
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (!pilih.size) { setKurang(true); return; }
    const r = await aksi.jalankan(() => post<{ kunci: string }>('/api/kunci-api', { nama: nama.trim(), cakupan: [...pilih], berlakuHari: hari ? Number(hari) : null }));
    if (r) { setHasil(r.kunci); jadi(); }
  };
  // Once the key is on screen, only the button closes the dialog: a stray tap would lose it for good.
  if (hasil) return <DialogResponsif buka setBuka={() => {}} judul={k.jadiJudul} ket={x.sekali} kaki={<Tombol onClick={tutup}>{x.sudahSimpan}</Tombol>}><TampilRahasia label={k.label} nilai={hasil} /></DialogResponsif>;
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={k.baru} ket={x.peringatan} lebar="lg"
    kaki={<><Tombol onClick={tutup}>{x.batal}</Tombol><Tombol varian="utama" type="submit" form="form-kunci" sibuk={aksi.sibuk}>{k.buat}</Tombol></>}>
    <form id="form-kunci" onSubmit={e => void kirim(e)} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Isian label={k.nama} petunjuk={k.namaKet} value={nama} onChange={e => setNama(e.target.value)} required maxLength={80} autoComplete="off" />
        <Isian jenis="pilih" label={k.berlaku} value={hari} onChange={e => setHari(e.target.value)}><option value="">{k.selamanya}</option>{[30, 90, 365].map(n => <option key={n} value={String(n)}>{k.hari(n)}</option>)}</Isian>
      </div>
      <fieldset className="grid gap-1">
        <legend className="text-sm font-medium">{k.akses}</legend>
        <p className="text-sm text-muted-foreground">{k.aksesKet}</p>
        <div className="flex flex-wrap gap-2 py-1"><Tombol kecil onClick={() => { setKurang(false); setPilih(new Set(semua.filter(c => c.endsWith(':read')))); }}>{k.bacaSemua}</Tombol><Tombol kecil varian="hantu" onClick={() => setPilih(new Set())}>{k.kosongkan}</Tombol></div>
        <ul className="grid divide-y">{area.map(a => { const l = x.area[a] ?? a; return <li key={a} className="grid grid-cols-[minmax(0,1fr)_auto_5.5rem] items-center gap-x-4">
          <span className="grid gap-0.5 py-2 text-sm">{l}{x.areaTulis[a] && <span id={`tulis-${a}`} className="text-muted-foreground">{x.areaTulis[a]}</span>}</span>
          <Centang label={k.bacaDari(l)} checked={pilih.has(`${a}:read`)} onChange={v => ubah(`${a}:read`, v)}>{k.baca}</Centang>
          {semua.includes(`${a}:write`) ? <Centang label={k.tulisDari(l)} ket={x.areaTulis[a] ? `tulis-${a}` : undefined} checked={pilih.has(`${a}:write`)} onChange={v => ubah(`${a}:write`, v)}>{k.tulis}</Centang> : <span />}
        </li>; })}</ul>
      </fieldset>
      <Galat teks={kurang ? k.pilihDulu : aksi.galat} />
    </form>
  </DialogResponsif>;
}

// ---------- Webhooks ----------
function BagianWebhook({ d, muat }: { d: DaftarHook; muat: () => Promise<void> }) {
  const x = useT().apiPublik, w = x.webhook;
  const [form, setForm] = useState<Hook | 'baru' | null>(null);
  const [rahasia, setRahasia] = useState<string | null>(null);
  return <Kartu judul={w.judul} ket={w.ket} aksi={d.boleh && d.siap && <Tombol onClick={() => setForm('baru')}><Plus />{w.baru}</Tombol>}>
    {!d.siap && <p className="rounded-lg bg-muted/60 p-3 text-sm">{w.mati}</p>}
    {d.webhook.length === 0 ? d.siap && <Kosong ikon={IkonWebhook} judul={w.kosong} ket={w.kosongKet} />
      : <ul aria-label={w.judul} className="grid divide-y">{d.webhook.map(h => <BarisWebhook key={h.id} h={h} boleh={d.boleh && d.siap} ubah={() => setForm(h)} muat={muat} tampilRahasia={setRahasia} />)}</ul>}
    {form && <DialogWebhook h={form === 'baru' ? null : form} semua={d.peristiwa} tutup={() => setForm(null)} jadi={r => { setForm(null); if (r) setRahasia(r); void muat(); }} />}
    {rahasia && <DialogResponsif buka setBuka={() => {}} judul={w.jadiJudul} ket={x.sekali} kaki={<Tombol onClick={() => setRahasia(null)}>{x.sudahSimpan}</Tombol>}><TampilRahasia label={w.label} nilai={rahasia} ket={w.jadiKet} /></DialogResponsif>}
  </Kartu>;
}

function BarisWebhook({ h, boleh, ubah, muat, tampilRahasia }: { h: Hook; boleh: boolean; ubah: () => void; muat: () => Promise<void>; tampilRahasia: (r: string) => void }) {
  const x = useT().apiPublik, w = x.webhook;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [log, setLog] = useState(false);
  const uji = async () => {
    const r = await aksi.jalankan(() => post<Kiriman>(`/api/webhook/${h.id}/uji`));
    if (!r) return;
    if (r.status === 'terkirim') tampil(w.ujiBerhasil);
    else tampil(w.ujiGagal(`${x.galatKirim[r.galat ?? ''] ?? r.galat}${r.kodeHttp ? ` (${r.kodeHttp})` : ''}`), { jenis: 'galat' });
    await muat();
  };
  const atur = async (aktif: boolean) => { if (await aksi.jalankan(() => patch(`/api/webhook/${h.id}`, { aktif }))) { tampil(aktif ? w.dinyalakan : w.dimatikan); await muat(); } };
  const ganti = async () => { const r = await aksi.jalankan(() => post<{ rahasia: string }>(`/api/webhook/${h.id}/rahasia`)); if (r) tampilRahasia(r.rahasia); };
  const buang = async () => { if (await aksi.jalankan(() => hapus(`/api/webhook/${h.id}`))) { tampil(w.dihapus); await muat(); } };
  return <li aria-label={w.aksiUntuk(h.url)} className="grid gap-3 py-4 first:pt-0 last:pb-0">
    <div className="grid gap-1">
      <span className="flex flex-wrap items-center gap-2"><span className="min-w-0 font-mono text-sm break-all">{h.url}</span><Lencana nada={NADA_HOOK[h.status] ?? ''}>{w.status[h.status] ?? h.status}</Lencana></span>
      <span className="text-sm text-muted-foreground">{h.peristiwa.map(p => x.peristiwa[p] ?? p).join(', ')}</span>
      {(h.status === 'dijeda' || h.status === 'pemilik_berganti') && <p className="text-sm text-warning">{h.status === 'dijeda' ? w.dijedaKet : w.pemilikKet}</p>}
    </div>
    <div className="flex flex-wrap gap-2">
      {boleh && <Tombol kecil sibuk={aksi.sibuk} onClick={() => void uji()}><Send />{w.uji}</Tombol>}
      <Tombol kecil onClick={() => setLog(true)}><History />{w.log}</Tombol>
      {boleh && <Tombol kecil onClick={ubah}><Pencil />{w.ubah}</Tombol>}
      {h.status === 'aktif' ? <Tombol kecil disabled={aksi.sibuk} onClick={() => void atur(false)}><Power />{w.matikan}</Tombol> : boleh && <Tombol kecil disabled={aksi.sibuk} onClick={() => void atur(true)}><Power />{w.nyalakan}</Tombol>}
      {boleh && <Konfirmasi judul={w.rahasia} pesan={w.rahasiaPesan} yaLabel={w.rahasiaYa} tidakLabel={x.batal} onYa={ganti}>{minta => <Tombol kecil onClick={minta}><RefreshCw />{w.rahasia}</Tombol>}</Konfirmasi>}
      <Konfirmasi bahaya judul={w.hapus} pesan={w.hapusPesan} yaLabel={w.hapusYa} tidakLabel={x.batal} onYa={buang}>{minta => <Tombol kecil onClick={minta}><Trash2 />{w.hapus}</Tombol>}</Konfirmasi>
    </div>
    <Galat teks={aksi.galat} />
    {log && <DialogLog h={h} boleh={boleh} tutup={() => setLog(false)} />}
  </li>;
}

function DialogWebhook({ h, semua, tutup, jadi }: { h: Hook | null; semua: string[]; tutup: () => void; jadi: (rahasia?: string) => void }) {
  const x = useT().apiPublik, w = x.webhook;
  const { tampil } = useToast();
  const [url, setUrl] = useState(h?.url ?? '');
  const [pilih, setPilih] = useState<string[]>(h?.peristiwa ?? semua);
  const [kurang, setKurang] = useState(false);
  const aksi = useAksi();
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (!pilih.length) { setKurang(true); return; }
    const isi = { url: url.trim(), peristiwa: pilih };
    if (h) { if (await aksi.jalankan(() => patch(`/api/webhook/${h.id}`, isi))) { tampil(w.tersimpan); jadi(); } return; }
    const r = await aksi.jalankan(() => post<{ rahasia: string }>('/api/webhook', isi));
    if (r) jadi(r.rahasia);
  };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={h ? w.ubahJudul : w.baru} ket={w.ket}
    kaki={<><Tombol onClick={tutup}>{x.batal}</Tombol><Tombol varian="utama" type="submit" form="form-webhook" sibuk={aksi.sibuk}>{h ? x.simpan : w.buat}</Tombol></>}>
    <form id="form-webhook" onSubmit={e => void kirim(e)} className="grid gap-4">
      <Isian label={w.url} petunjuk={w.urlKet} type="url" inputMode="url" placeholder="https://" value={url} onChange={e => setUrl(e.target.value)} required maxLength={500} autoComplete="off" />
      <fieldset className="grid"><legend className="text-sm font-medium">{w.pilih}</legend>
        {semua.map(p => <Centang key={p} checked={pilih.includes(p)} onChange={v => { setKurang(false); setPilih(s => (v ? [...s, p] : s.filter(q => q !== p))); }}>{x.peristiwa[p] ?? p}</Centang>)}
      </fieldset>
      <Galat teks={kurang ? w.pilihDulu : aksi.galat} />
    </form>
  </DialogResponsif>;
}

function DialogLog({ h, boleh, tutup }: { h: Hook; boleh: boolean; tutup: () => void }) {
  const x = useT().apiPublik, w = x.webhook;
  const { tampil } = useToast();
  const log = useData<Kiriman[]>(`/api/webhook/${h.id}/kiriman`);
  const aksi = useAksi();
  const ulang = async (id: string) => {
    const r = await aksi.jalankan(() => post<Kiriman>(`/api/kiriman-webhook/${id}/ulang`));
    if (!r) return;
    if (r.status === 'terkirim') tampil(w.ulangBerhasil); else tampil(x.galatKirim[r.galat ?? ''] ?? w.statusKirim.gagal!, { jenis: 'galat' });
    await log.muat();
  };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={w.logJudul} ket={w.logKet} lebar="lg">
    <Galat teks={aksi.galat} />
    <Data hasil={log} kosong={l => l.length === 0} kosongTampil={<Kosong ikon={History} judul={w.logKosong} ket={w.logKosongKet} />}>{l => <ul aria-label={w.logJudul} className="grid divide-y">{l.map(k => {
      const jenis = x.peristiwa[k.jenis] ?? k.jenis;
      return <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
        <div className="grid min-w-0 flex-1 basis-56 gap-1 text-sm">
          <span className="flex flex-wrap items-center gap-2 font-medium">{jenis}<Lencana nada={NADA_KIRIM[k.status] ?? ''}>{w.statusKirim[k.status] ?? k.status}</Lencana></span>
          <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-muted-foreground tabular"><span>{tglJam(k.dicobaPada ?? k.dibuatPada)}</span>{k.percobaan > 0 && <span>{w.percobaan(k.percobaan)}</span>}{k.kodeHttp && <span>{w.kode(k.kodeHttp)}</span>}{k.ulang && <span>{w.ulangan}</span>}</span>
          {k.galat && <span className="text-muted-foreground">{x.galatKirim[k.galat] ?? k.galat}</span>}
          {k.berikutnyaPada && k.percobaan > 0 && <span className="text-muted-foreground tabular">{w.berikutnya(tglJam(k.berikutnyaPada))}</span>}
        </div>
        {boleh && k.status !== 'antre' && <Tombol kecil disabled={aksi.sibuk} aria-label={w.ulangiLabel(jenis, tglJam(k.dibuatPada))} onClick={() => void ulang(k.id)}><RefreshCw />{w.ulangi}</Tombol>}
      </li>;
    })}</ul>}</Data>
  </DialogResponsif>;
}
