// The institution's own AI key (BYOK, decision 0008): the Settings section, the owner's notice when the
// key stops working, and the line on the reports page that says which AI writes the paragraphs.
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { AlertTriangle, CheckCircle2, ExternalLink, ListPlus, Pencil, PlugZap, Trash2 } from 'lucide-react';
import { hapus as apiHapus, pesanKode, post, put, tgl } from '../../api';
import { Galat, Isian, Konfirmasi, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useT } from '@/i18n';

interface Penyedia { kode: string; nama: string; saran: string[]; halamanKunci: string }
interface Tersimpan { penyedia: string; model: string; petunjuk: string; diubahPada: string; galat: string | null }
type InfoAktif = { aktif: true; /** false = the vault is off: a stored key can only be removed */ bisaDipakai: boolean; penyedia: Penyedia[]; tersimpan: Tersimpan | null; bulanIni: number };
export type InfoKunciAi = { aktif: false } | InfoAktif;

interface StatusSumber { sumber: 'sendiri' | 'kredit' | 'bimbeldesk' | null; penyedia?: string; galat?: string | null; /** menetap: until somebody repairs it; periksa: a request was not accepted; sementara: passes by itself */ sifat?: 'menetap' | 'periksa' | 'sementara' | null }
export const useStatusAi = (boleh: boolean) => useData<StatusSumber>(boleh ? '/api/ai-status' : null);

const KARTU = 'grid gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5';

export function BagianKunciAi({ info, setInfo, muat }: { info: InfoAktif; setInfo: (i: InfoKunciAi) => void; muat: () => Promise<void> }) {
  const x = useT().kunciAi;
  const [ubah, setUbah] = useState(false);
  const s = info.tersimpan;
  return <>
    <section aria-labelledby="ai-apa" className={KARTU}>
      <h3 id="ai-apa" className="text-sm font-semibold">{x.apa.judul}</h3>
      <div className="grid gap-3 text-sm text-muted-foreground">
        <p>{x.apa.p}</p>
        <ul className="grid list-disc gap-1.5 pl-5">{x.apa.li.map(l => <li key={l}>{l}</li>)}</ul>
        <p>{x.apa.kunci}</p>
      </div>
    </section>
    {s && (!ubah || !info.bisaDipakai) ? <KunciTersimpan s={s} info={info} onUbah={() => setUbah(true)} muat={muat} />
      : <FormKunci info={info} onSelesai={i => { setInfo(i); setUbah(false); }} onBatal={s ? () => setUbah(false) : undefined} />}
  </>;
}

const Berhasil = ({ teks }: { teks: string }) => <p role="status" className="flex items-center gap-2 text-sm font-medium text-success"><CheckCircle2 aria-hidden className="size-4 shrink-0" />{teks}</p>;

function KunciTersimpan({ s, info, onUbah, muat }: { s: Tersimpan; info: InfoAktif; onUbah: () => void; muat: () => Promise<void> }) {
  const t = useT();
  const x = t.kunciAi, k = x.tersimpan;
  const { tampil } = useToast();
  const uji = useAksi(), buang = useAksi();
  const [ok, setOk] = useState(false);
  const cek = async () => { setOk(false); setOk(!!await uji.jalankan(() => post('/api/ai-kunci/uji'))); await muat(); };
  const hapus = async () => { if (await buang.jalankan(() => apiHapus('/api/ai-kunci'))) { tampil(x.dihapus); await muat(); } };
  const rinci: [string, string][] = [[k.penyedia, info.penyedia.find(p => p.kode === s.penyedia)?.nama ?? s.penyedia], [k.model, s.model], [k.kunci, k.berakhir(s.petunjuk)],
    [k.diubah, tgl(s.diubahPada)], [k.bulanIni, String(info.bulanIni)]];
  return <section aria-labelledby="ai-tersimpan" className={KARTU}>
    <div className="grid gap-1"><h3 id="ai-tersimpan" className="text-sm font-semibold">{info.bisaDipakai ? k.judul : k.judulMati}</h3><p className="text-sm text-muted-foreground">{info.bisaDipakai ? k.ket : k.ketMati}</p></div>
    {info.bisaDipakai && s.galat && !uji.galat && <Alert variant="destructive"><AlertTriangle /><AlertTitle>{x.masalah}</AlertTitle><AlertDescription>{pesanKode(s.galat) ?? t.galat.AI_KUNCI_PENYEDIA}</AlertDescription></Alert>}
    <dl className="grid gap-1.5 text-sm">
      {rinci.map(([l, n]) => <div key={l} className="flex justify-between gap-3"><dt className="shrink-0 text-muted-foreground">{l}</dt><dd className="min-w-0 break-words text-right font-medium">{n}</dd></div>)}
    </dl>
    <div className="flex flex-wrap gap-2">
      {info.bisaDipakai && <Tombol varian="utama" sibuk={uji.sibuk} onClick={() => void cek()}><PlugZap />{x.form.uji}</Tombol>}
      {info.bisaDipakai && <Tombol onClick={onUbah}><Pencil />{k.ganti}</Tombol>}
      <Konfirmasi judul={k.hapusJudul} pesan={k.hapusPesan} yaLabel={k.hapusYa} bahaya sibuk={buang.sibuk} onYa={hapus}>
        {minta => <Tombol varian="hantu" onClick={minta}><Trash2 />{k.hapus}</Tombol>}
      </Konfirmasi>
    </div>
    {ok && <Berhasil teks={x.ujiBerhasil} />}
    <Galat teks={uji.galat ?? buang.galat} />
  </section>;
}

function FormKunci({ info, onSelesai, onBatal }: { info: InfoAktif; onSelesai: (i: InfoKunciAi) => void; onBatal?: () => void }) {
  const x = useT().kunciAi, f = x.form;
  const { tampil } = useToast();
  const s = info.tersimpan;
  const [kode, setKode] = useState(info.penyedia.some(q => q.kode === s?.penyedia) ? s!.penyedia : info.penyedia[0]!.kode);
  const [model, setModel] = useState(s?.penyedia === kode ? s.model : '');
  const [kunci, setKunci] = useState('');
  const [cek, setCek] = useState(false);
  const [daftar, setDaftar] = useState<string[] | null>(null);
  const [ok, setOk] = useState(false);
  const uji = useAksi(), simpan = useAksi(), ambil = useAksi();
  const idDaftar = useId();
  const p = info.penyedia.find(q => q.kode === kode) ?? info.penyedia[0]!;
  // A stored key only belongs to its own provider: another provider needs a new one.
  const bolehKosong = s?.penyedia === kode;
  const kunciSah = kunci.trim() ? /^\S{16,400}$/.test(kunci.trim()) : bolehKosong;
  const modelSah = /^\S{1,150}$/.test(model.trim());
  const isi = () => ({ penyedia: kode, model: model.trim(), ...(kunci.trim() ? { kunci: kunci.trim() } : {}) });
  const berubah = () => { setOk(false); uji.setGalat(null); simpan.setGalat(null); ambil.setGalat(null); };

  const gantiPenyedia = (k: string) => { berubah(); setKode(k); setDaftar(null); setKunci(''); setModel(s?.penyedia === k ? s.model : ''); };
  const cobaUji = async () => { berubah(); setCek(true); if (kunciSah && modelSah) setOk(!!await uji.jalankan(() => post('/api/ai-kunci/uji', isi()))); };
  const cobaAmbil = async () => {
    berubah();
    if (!kunciSah) { setCek(true); return; }
    const { model: _, ...tanpaModel } = isi();
    const r = await ambil.jalankan(() => post<{ model: string[] }>('/api/ai-kunci/model', tanpaModel));
    if (r) setDaftar(r.model);
  };
  const kirim = async (e: FormEvent) => {
    e.preventDefault(); berubah(); setCek(true);
    if (!kunciSah || !modelSah) return;
    const r = await simpan.jalankan(() => put<InfoKunciAi>('/api/ai-kunci', isi()));
    if (r) { tampil(x.disimpan); onSelesai(r); }
  };

  return <form onSubmit={e => void kirim(e)} aria-labelledby="ai-form" className={KARTU} noValidate>
    <h3 id="ai-form" className="text-sm font-semibold">{s ? f.judulGanti : f.judulBaru}</h3>
    <Isian jenis="pilih" label={f.penyedia} value={kode} onChange={e => gantiPenyedia(e.target.value)}>
      {info.penyedia.map(q => <option key={q.kode} value={q.kode}>{q.nama}</option>)}
    </Isian>
    <a href={p.halamanKunci} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 w-fit items-center gap-1.5 text-sm font-medium underline underline-offset-4">{x.ambilKunci(p.nama)}<ExternalLink aria-hidden className="size-3.5" /></a>
    {kode === 'anthropic' && <p className="rounded-lg bg-muted px-3 py-2 text-sm">{x.anthropicWorkspace}</p>}
    <Isian label={f.kunci} type="password" autoComplete="off" spellCheck={false} maxLength={400} value={kunci} onChange={e => { berubah(); setKunci(e.target.value); }}
      petunjuk={bolehKosong && s ? f.kunciTetap(s.petunjuk) : f.kunciKet} galat={cek && !kunciSah ? f.kunciSalah : null} />
    <Isian label={f.model} list={idDaftar} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={150} value={model} onChange={e => { berubah(); setModel(e.target.value); }}
      petunjuk={f.modelKet} galat={cek && !modelSah ? f.modelSalah : null} />
    <datalist id={idDaftar}>{(daftar ?? p.saran).map(m => <option key={m} value={m} />)}</datalist>
    <div className="flex flex-wrap items-center gap-2">
      {p.saran.length > 0 && <span className="text-sm text-muted-foreground">{f.saran}:</span>}
      {p.saran.map(m => <Tombol key={m} kecil onClick={() => { berubah(); setModel(m); }}>{m}</Tombol>)}
      <Tombol kecil varian="hantu" sibuk={ambil.sibuk} onClick={() => void cobaAmbil()}><ListPlus />{f.ambilDaftar}</Tombol>
    </div>
    {daftar && <p role="status" className="text-sm text-muted-foreground">{daftar.length ? f.daftarAda(daftar.length) : f.daftarKosong}</p>}
    {ok && <Berhasil teks={x.ujiBerhasil} />}
    <Galat teks={uji.galat ?? ambil.galat ?? simpan.galat} />
    <div className="flex flex-wrap gap-2">
      <Tombol type="submit" varian="utama" sibuk={simpan.sibuk}>{s ? f.simpanUbah : f.simpan}</Tombol>
      <Tombol sibuk={uji.sibuk} onClick={() => void cobaUji()}><PlugZap />{f.uji}</Tombol>
      {onBatal && <Tombol varian="hantu" onClick={onBatal}>{f.batal}</Tombol>}
    </div>
  </form>;
}

/** Above every page, for the owner: monthly reports run with nobody watching, so a broken key must be seen somewhere. */
export function SpandukKunciAi() {
  const x = useT().kunciAi;
  const { saya } = useSaya();
  const { pathname } = useLocation();
  const { data, muat } = useStatusAi(saya.peran === 'owner' && !saya.demo);
  useEffect(() => { void muat(); }, [pathname, muat]);
  // Settings and the reports page say it themselves, with the details. A failure that passes by itself is no banner.
  if (!data?.galat || data.sifat === 'sementara' || pathname.startsWith('/pengaturan') || pathname === '/laporan') return null;
  return <div role="status" className="print:hidden flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-warning/40 bg-warning-soft px-4 py-2 text-sm">
    <AlertTriangle aria-hidden className="size-4 shrink-0 text-warning" />
    <span className="min-w-48 flex-1">{data.sifat === 'periksa' ? x.spandukPeriksa : x.spanduk} {pesanKode(data.galat)}</span>
    <Tombol kecil varian="utama" ke="/pengaturan?bagian=ai">{x.perbaiki}</Tombol>
  </div>;
}

/** Reports page: which AI writes the paragraphs, or why it does not. */
export function SumberAiLaporan({ status }: { status: StatusSumber | null }) {
  const x = useT().kunciAi;
  const { saya } = useSaya();
  if (!status?.sumber) return null;
  if (status.sumber !== 'sendiri') return <p className="text-sm text-muted-foreground">{x.laporan[status.sumber]}</p>;
  if (!status.galat) return <p className="text-sm text-muted-foreground">{x.dipakai(status.penyedia ?? '')}</p>;
  return <Alert variant={status.sifat === 'menetap' ? 'destructive' : 'default'}><AlertTriangle /><AlertTitle>{status.sifat === 'menetap' ? x.laporan.gagal : x.laporan.gagalSementara}</AlertTitle>
    <AlertDescription><p>{pesanKode(status.galat)} {status.sifat === 'sementara' ? x.laporan.ulangSementara : x.laporan.ulang} {status.sifat === 'sementara' ? null : saya.peran === 'owner'
      ? <Link to="/pengaturan?bagian=ai" className="font-medium underline underline-offset-4">{x.perbaiki}</Link> : x.laporan.mintaPemilik}</p></AlertDescription></Alert>;
}
