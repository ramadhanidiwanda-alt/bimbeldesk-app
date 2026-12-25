// Settings, online payment: the owner connects the institution's own Midtrans account (decision 0009).
// Keys go one way: the server only ever answers with their last four characters.
import { useEffect, useState, type FormEvent } from 'react';
import { FlaskConical, Gem, Info, PlugZap, Trash2 } from 'lucide-react';
import { hapus as apiHapus, patch, post, put, rupiah, tgl, tglJam } from '../../api';
import { Alur, Data, Galat, Isian, Konfirmasi, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useT } from '@/i18n';
import { namaKanal } from '@/kanal';
import { Sakelar } from './umum';

interface Info {
  tersedia: boolean; demo: boolean; boleh: boolean; aktif: boolean; menunggu: number;
  kunci: { server: string; client: string; /** Null = the same as the server key. */ tandaTangan: string | null; tandaTanganSalah: boolean; halamanDitolak: { alasan: 'kunci' | 'lain'; pada: string } | null; produksi: boolean; diubahPada: string } | null;
}
const KARTU = 'grid gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5';

export function BayarOnlineSetelan() {
  const x = useT().bayarOnline.setelan;
  const hasil = useData<Info>('/api/gateway');
  return <Data hasil={hasil}>{d => !d.tersedia ? null
    : d.demo ? <Alert><Info /><AlertTitle>{x.demoJudul}</AlertTitle><AlertDescription>{x.demo}</AlertDescription></Alert>
      : <Isi d={d} setData={hasil.setData} muat={hasil.muat} />}</Data>;
}

function Isi({ d, setData, muat }: { d: Info; setData: (d: Info) => void; muat: () => Promise<void> }) {
  const x = useT().bayarOnline.setelan;
  const { tampil } = useToast();
  const ubah = useAksi(), uji = useAksi(), buang = useAksi();
  const [ganti, setGanti] = useState(false);
  const k = d.kunci;

  return <>
    {!d.boleh && <div className="grid gap-2 rounded-xl bg-secondary px-4 py-3 text-sm text-secondary-foreground">
      <p>{k ? x.proBerhenti : x.pro}</p>
      <Tombol kecil className="w-fit" ke="/harga"><Gem />{x.lihatPaket}</Tombol>
    </div>}

    {k && !ganti && <section aria-labelledby="judul-midtrans" className={KARTU}>
      <div className="grid gap-1">
        <h3 id="judul-midtrans" className="text-sm font-semibold">{x.judul}</h3>
        <p className="text-sm text-muted-foreground">{x.disimpanPada(tgl(k.diubahPada))}</p>
      </div>
      <dl className="grid gap-2 text-sm">
        {([[x.mode, k.produksi ? x.produksi : x.sandbox], [x.serverKey, x.berakhiran(k.server)], [x.clientKey, x.berakhiran(k.client)], ['Signature Secret Key', k.tandaTangan ? x.berakhiran(k.tandaTangan) : x.samaServer]] as const)
          .map(([label, nilai]) => <div key={label} className="flex justify-between gap-4"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{nilai}</dd></div>)}
      </dl>
      {!k.produksi && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{x.sandboxKet}</p>}
      {k.halamanDitolak && <div role="status" className="grid gap-1 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"><p>{x.halamanDitolak[k.halamanDitolak.alasan](tglJam(k.halamanDitolak.pada))}</p><p>{x.halamanDitolak.hilang}</p></div>}
      {k.tandaTanganSalah && <p role="status" className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{x.tandaTanganSalah}</p>}
      {k.produksi && <Sakelar className="border-y" label={x.aktif} ket={x.aktifKet} checked={d.aktif} disabled={ubah.sibuk || (!d.boleh && !d.aktif)}
        onChange={async v => { const r = await ubah.jalankan(() => patch<Info>('/api/gateway', { aktif: v })); if (r) { setData(r); tampil(v ? x.nyala : x.mati); } }} />}
      {d.menunggu > 0 && <p className="text-sm text-muted-foreground">{x.berjalan(d.menunggu)}</p>}
      <div className="flex flex-wrap gap-2">
        <Tombol sibuk={uji.sibuk} onClick={async () => { if (await uji.jalankan(() => post('/api/gateway/uji'))) tampil(x.ujiOk); }}><PlugZap />{x.uji}</Tombol>
        {d.boleh && <Tombol onClick={() => setGanti(true)}>{x.ganti}</Tombol>}
        <Konfirmasi judul={x.hapusJudul} pesan={x.hapusPesan(d.menunggu)} yaLabel={x.hapusYa} bahaya sibuk={buang.sibuk}
          onYa={async () => { const r = await buang.jalankan(() => apiHapus<Info>('/api/gateway')); if (r) { setData(r); tampil(x.dihapus); } }}>
          {minta => <Tombol varian="hantu" onClick={minta}><Trash2 />{x.hapus}</Tombol>}
        </Konfirmasi>
      </div>
      <Galat teks={ubah.galat ?? uji.galat ?? buang.galat} />
    </section>}

    {k && !k.produksi && !ganti && d.boleh && <CobaUji onGagal={muat} />}

    {d.boleh && (!k || ganti) && <FormKunci produksiAwal={k?.produksi ?? false} onBatal={k ? () => setGanti(false) : undefined} onSimpan={r => { setData(r); setGanti(false); }} />}

    <section aria-labelledby="judul-gateway-tahu" className="grid gap-2">
      <h3 id="judul-gateway-tahu" className="text-sm font-semibold">{x.tahuJudul}</h3>
      <ul className="grid list-disc gap-1.5 pl-5 text-sm text-muted-foreground">{x.tahu.map(s => <li key={s}>{s}</li>)}</ul>
    </section>
  </>;
}

interface Uji { id: string; status: string; jumlah: number; metode: string | null; dibuatPada: string; notifikasi: 'sah' | 'salah' | 'belum'; url: string | null }
const JEDA_MS = 4000, MAKS_PUTARAN = 45;

/** Sandbox only: the owner walks the whole way once, and nothing in the books changes. */
function CobaUji({ onGagal }: { onGagal: () => Promise<void> }) {
  const x = useT().bayarOnline.setelan.coba;
  const { data, galat, muat } = useData<{ uji: Uji | null }>('/api/gateway/uji-bayar');
  const mulai = useAksi();
  const [putaran, setPutaran] = useState(0);
  const u = data?.uji;
  const menunggu = u?.status === 'menunggu';
  useEffect(() => {
    if (!menunggu || putaran >= MAKS_PUTARAN) return;
    const w = window.setTimeout(() => { void muat().then(() => setPutaran(n => n + 1)); }, JEDA_MS);
    return () => window.clearTimeout(w);
  }, [menunggu, putaran, muat]);
  const buka = async () => { const r = await mulai.jalankan(() => post<{ url: string }>('/api/gateway/uji-bayar')); if (r) window.location.assign(r.url); else void onGagal(); };
  return <section aria-labelledby="judul-uji-bayar" className={KARTU}>
    <div className="grid gap-1"><h3 id="judul-uji-bayar" className="text-sm font-semibold">{x.judul}</h3><p className="text-sm text-muted-foreground">{x.ket}</p></div>
    {u && <div role="status" className="grid gap-1 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground">
      <p className="font-medium">{x.status[u.status]}</p>
      {u.status !== 'menunggu' && <p>{x.notifikasi[u.notifikasi]}</p>}
      <p className="tabular">{x.terakhir(rupiah(u.jumlah), tglJam(u.dibuatPada))}{u.metode ? `, ${namaKanal(u.metode)}` : ''}</p>
    </div>}
    <div className="flex flex-wrap gap-2">
      <Tombol varian={u?.status === 'berhasil' ? 'biasa' : 'utama'} sibuk={mulai.sibuk} onClick={() => void buka()}><FlaskConical />{menunggu && u.url ? x.lanjut : u ? x.lagi : x.tombol}</Tombol>
      {menunggu && <Tombol onClick={() => { setPutaran(0); void muat(); }}>{x.cek}</Tombol>}
    </div>
    {u?.status === 'berhasil' && <p className="text-sm text-muted-foreground">{x.siap}</p>}
    <Galat teks={mulai.galat ?? galat} />
  </section>;
}

function FormKunci({ produksiAwal, onSimpan, onBatal }: { produksiAwal: boolean; onSimpan: (d: Info) => void; onBatal?: () => void }) {
  const x = useT().bayarOnline.setelan;
  const { tampil } = useToast();
  const { saya } = useSaya();
  const aksi = useAksi();
  const [server, setServer] = useState('');
  const [client, setClient] = useState('');
  const [tanda, setTanda] = useState('');
  const [mode, setMode] = useState<'sandbox' | 'produksi'>(produksiAwal ? 'produksi' : 'sandbox');
  async function kirim(e: FormEvent) {
    e.preventDefault();
    const r = await aksi.jalankan(() => put<Info>('/api/gateway', { serverKey: server.trim(), clientKey: client.trim(), ...(tanda.trim() ? { signatureKey: tanda.trim() } : {}), produksi: mode === 'produksi' }));
    if (r) { onSimpan(r); tampil(x.tersimpan); }
  }
  // Not a login form: password managers must not offer to keep or fill these keys.
  const rahasia = { autoComplete: 'off', spellCheck: false, autoCapitalize: 'none', 'data-1p-ignore': true, 'data-lpignore': 'true' } as const;
  return <form onSubmit={kirim} autoComplete="off" aria-label={x.judul} className={KARTU}>
    <div className="grid gap-1"><h3 className="text-sm font-semibold">{x.judul}</h3><p className="text-sm text-muted-foreground">{x.ket}</p></div>
    <div className="grid gap-1.5">
      <Alur label={x.mode} value={mode} onChange={setMode} pilihan={[{ nilai: 'sandbox', label: x.sandbox }, { nilai: 'produksi', label: x.produksi }]} />
      <p className="text-sm text-muted-foreground">{mode === 'produksi' ? x.produksiKet : x.sandboxKet}</p>
    </div>
    <Isian label={x.serverKey} type="password" value={server} onChange={e => setServer(e.target.value)} petunjuk={x.dari} required {...rahasia} autoComplete="new-password" name={`midtrans-server-${saya.id}`} />
    <Isian label={x.clientKey} value={client} onChange={e => setClient(e.target.value)} required {...rahasia} name={`midtrans-client-${saya.id}`} />
    <Isian label={x.tandaTangan} type="password" value={tanda} onChange={e => setTanda(e.target.value)} petunjuk={x.tandaTanganKet} {...rahasia} autoComplete="new-password" name={`midtrans-tanda-${saya.id}`} />
    <Galat teks={aksi.galat} />
    <div className="flex flex-wrap items-center gap-2">
      <Tombol type="submit" varian="utama" sibuk={aksi.sibuk} disabled={!server.trim() || !client.trim()}>{x.simpan}</Tombol>
      {onBatal && <Tombol varian="hantu" onClick={onBatal} disabled={aksi.sibuk}>{x.batal}</Tombol>}
      <p className="text-xs text-muted-foreground">{x.menyimpan}</p>
    </div>
  </form>;
}
