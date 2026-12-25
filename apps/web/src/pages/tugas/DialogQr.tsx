// QR attendance, staff side: shows the session's short-lived code and, live, who checked in with it.
// Opening the dialog opens the code (when the session's window allows); the list refreshes every few seconds.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, QrCode, ScanLine, XCircle } from 'lucide-react';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { KodeQr } from '@/components/qr/KodeQr';
import { Galat, InisialAvatar, Memuat, Tombol, useSaya, useToast } from '../../ui';
import { ApiError, get, hapus, pesanGalat, post, tglJam } from '../../api';
import { useT } from '../../i18n';

interface StatusQr {
  token: string | null; tautan: string | null; berlakuSampai: string | null;
  bukaPada: string; tutupPada: string; bisaDibuka: boolean;
  masuk: { muridId: string; masukPada: string }[];
}

const JEDA_MS = 4000;

export function DialogQr({ sesiId, murid, buka, setBuka, onBerubah }: {
  sesiId: string; murid: { muridId: string; nama: string }[]; buka: boolean; setBuka: (b: boolean) => void; onBerubah: () => void;
}) {
  const t = useT().hadir.qr;
  const { saya } = useSaya();
  const { tampil } = useToast();
  const [st, setSt] = useState<StatusQr | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const jumlahMasuk = useRef<number | null>(null);
  const berubah = useRef(onBerubah);
  berubah.current = onBerubah;
  const jam = (s: string) => new Date(s).toLocaleTimeString(saya.bahasa === 'id' ? 'id-ID' : 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: saya.zonaWaktu });

  const terima = useCallback((d: StatusQr) => {
    setSt(d); setGalat(null);
    // A new check-in: the attendance screen underneath reloads so its statuses stay true.
    if (jumlahMasuk.current !== null && d.masuk.length !== jumlahMasuk.current) berubah.current();
    jumlahMasuk.current = d.masuk.length;
  }, []);

  const bukaKode = useCallback(async () => {
    setSibuk(true);
    try { terima(await post<StatusQr>(`/api/sesi/${sesiId}/qr`)); }
    catch (e) { setGalat(pesanGalat(e)); if (e instanceof ApiError && e.status === 409) void get<StatusQr>(`/api/sesi/${sesiId}/qr`).then(terima).catch(() => undefined); }
    finally { setSibuk(false); }
  }, [sesiId, terima]);

  // On open: read the state, and open the code straight away when the window allows.
  useEffect(() => {
    if (!buka) { setSt(null); setGalat(null); jumlahMasuk.current = null; return; }
    let hidup = true;
    void (async () => {
      try {
        const d = await get<StatusQr>(`/api/sesi/${sesiId}/qr`);
        if (!hidup) return;
        terima(d);
        if (!d.token && d.bisaDibuka) await bukaKode();
      } catch (e) { if (hidup) setGalat(pesanGalat(e)); }
    })();
    return () => { hidup = false; };
  }, [buka, sesiId, bukaKode, terima]);

  // Live list while open.
  useEffect(() => {
    if (!buka) return;
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void get<StatusQr>(`/api/sesi/${sesiId}/qr`).then(terima).catch(() => undefined); }, JEDA_MS);
    return () => window.clearInterval(id);
  }, [buka, sesiId, terima]);

  async function tutupKode() {
    setSibuk(true);
    try { terima(await hapus<StatusQr>(`/api/sesi/${sesiId}/qr`)); tampil(t.ditutup); }
    catch (e) { setGalat(pesanGalat(e)); }
    finally { setSibuk(false); }
  }

  async function salin() {
    if (!st?.tautan) return;
    try { await navigator.clipboard.writeText(st.tautan); tampil(t.tersalin); } catch { /* clipboard blocked: the link is visible to copy by hand */ }
  }

  const nama = (id: string) => murid.find(m => m.muridId === id)?.nama ?? '';

  return <DialogResponsif buka={buka} setBuka={setBuka} judul={t.judul} ket={t.ket} lebar="lg">
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start">
      <div className="grid gap-3 justify-items-center">
        {!st && !galat && <div className="w-full"><Memuat jumlah={1} /></div>}
        {st?.token && st.tautan && <>
          <KodeQr teks={st.tautan} label={t.labelQr} className="max-w-72 border" />
          {st.berlakuSampai && <p className="text-sm text-muted-foreground tabular">{t.berlakuSampai(jam(st.berlakuSampai))}</p>}
          <p className="w-full break-all rounded-lg bg-muted px-3 py-2 text-center text-xs text-muted-foreground">{st.tautan}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Tombol kecil onClick={() => void salin()}><Copy />{t.salin}</Tombol>
            <Tombol kecil varian="hantu" sibuk={sibuk} onClick={() => void tutupKode()}><XCircle />{t.tutup}</Tombol>
          </div>
        </>}
        {st && !st.token && <div className="grid w-full justify-items-center gap-3 rounded-xl border border-dashed p-6 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-secondary text-primary"><QrCode className="size-6" /></span>
          {st.bisaDibuka
            ? <Tombol varian="utama" sibuk={sibuk} onClick={() => void bukaKode()}>{t.buka}</Tombol>
            : <p className="text-sm text-muted-foreground">{t.diLuarWaktu(tglJam(st.bukaPada), tglJam(st.tutupPada))}</p>}
        </div>}
        <Galat teks={galat} />
      </div>

      <section aria-labelledby="judul-masuk-qr" className="grid gap-3">
        <h3 id="judul-masuk-qr" className="flex items-center gap-2 text-base font-semibold"><ScanLine className="size-4 text-primary" />{t.masukJudul}
          {st && <span className="text-sm font-normal text-muted-foreground tabular">({st.masuk.length}/{murid.length})</span>}</h3>
        {st && st.masuk.length === 0 && <p className="text-sm text-muted-foreground">{t.masukKosong}</p>}
        {st && st.masuk.length > 0 && <ul className="grid gap-2" aria-live="polite">
          {st.masuk.map(m => <li key={m.muridId} className="flex items-center gap-2.5">
            <InisialAvatar nama={nama(m.muridId)} ukuran="sm" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{nama(m.muridId)}</span>
            <span className="text-xs text-muted-foreground tabular">{t.masukPada(jam(m.masukPada))}</span>
          </li>)}
        </ul>}
        <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">{t.tidakMenimpa} {t.koreksi}</p>
      </section>
    </div>
  </DialogResponsif>;
}
