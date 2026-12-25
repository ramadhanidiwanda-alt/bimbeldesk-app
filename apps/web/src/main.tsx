import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import './index.css';
import Shell from './Shell';
import { SearchX } from 'lucide-react';
import { Kosong, Memuat, ToastProvider, Tombol, useSaya } from './ui';
import { TooltipProvider } from '@/components/ui/tooltip';
import { BatasGalat } from '@/components/pola/BatasGalat';
import { BahasaProvider, useT } from './i18n';

const hal = {
  Tugas: lazy(() => import('./pages/tugas/Tugas')), Absen: lazy(() => import('./pages/tugas/Absen')), AbsenHariIni: lazy(() => import('./pages/tugas/AbsenHariIni')), Panduan: lazy(() => import('./pages/tugas/Panduan')), Kenalan: lazy(() => import('./pages/tugas/Kenalan')),
  Jadwal: lazy(() => import('./pages/jadwal/Jadwal')), Program: lazy(() => import('./pages/jadwal/Program')),
  DaftarMurid: lazy(() => import('./pages/murid/DaftarMurid')), DetailMurid: lazy(() => import('./pages/murid/DetailMurid')),
  TambahMurid: lazy(() => import('./pages/murid/TambahMurid')), Impor: lazy(() => import('./pages/murid/Impor')),
  Uang: lazy(() => import('./pages/uang/Uang')), DetailTagihan: lazy(() => import('./pages/uang/DetailTagihan')),
  BuatTagihan: lazy(() => import('./pages/uang/BuatTagihan')), Kuitansi: lazy(() => import('./pages/uang/Kuitansi')),
  Lainnya: lazy(() => import('./pages/lainnya/Lainnya')), WhatsApp: lazy(() => import('./pages/lainnya/WhatsApp')),
  KotakKeluar: lazy(() => import('./pages/lainnya/KotakKeluar')), Templat: lazy(() => import('./pages/lainnya/Templat')),
  Laporan: lazy(() => import('./pages/lainnya/Laporan')), DetailLaporan: lazy(() => import('./pages/lainnya/DetailLaporan')),
  Keuangan: lazy(() => import('./pages/uang/Keuangan')), SemuaCabang: lazy(() => import('./pages/lainnya/SemuaCabang')),
  Honor: lazy(() => import('./pages/lainnya/Honor')), Pengaturan: lazy(() => import('./pages/lainnya/Pengaturan')),
  Portal: lazy(() => import('./pages/portal/Portal')), PortalLaporan: lazy(() => import('./pages/portal/PortalLaporan')),
  PortalKuitansi: lazy(() => import('./pages/portal/PortalKuitansi')),
  StatusBayar: lazy(() => import('./pages/portal/StatusBayar')), SimulasiBayar: lazy(() => import('./pages/portal/StatusBayar').then(m => ({ default: m.SimulasiBayar }))),
  DaftarTryout: lazy(() => import('./pages/tryout/DaftarTryout')), DetailTryout: lazy(() => import('./pages/tryout/DetailTryout')),
  BankSoal: lazy(() => import('./pages/tryout/BankSoal')), Kerjakan: lazy(() => import('./pages/ujian/Kerjakan')),
  AturSandi: lazy(() => import('./pages/auth/AturSandi')), LupaSandi: lazy(() => import('./pages/auth/LupaSandi')),
  Masuk: lazy(() => import('./pages/auth/Masuk')), MulaiDemo: lazy(() => import('./pages/auth/MulaiDemo')), Daftar: lazy(() => import('./pages/auth/Daftar')), Lengkapi: lazy(() => import('./pages/auth/Lengkapi')),
  Harga: lazy(() => import('./pages/langganan/Harga')), Checkout: lazy(() => import('./pages/langganan/Checkout')), CheckoutSelesai: lazy(() => import('./pages/langganan/Selesai')),
  DaftarPapan: lazy(() => import('./pages/papan/DaftarPapan')), PapanTutor: lazy(() => import('./pages/papan/PapanTutor')), PapanMurid: lazy(() => import('./pages/papan/PapanMurid')),
  Privasi: lazy(() => import('./pages/legal/Privasi')), Syarat: lazy(() => import('./pages/legal/Syarat')),
  DaftarKelasNilai: lazy(() => import('./pages/nilai/DaftarKelas')), KelasNilai: lazy(() => import('./pages/nilai/DetailKelas')), CetakRapor: lazy(() => import('./pages/nilai/CetakRapor')),
  PortalRapor: lazy(() => import('./pages/portal/PortalRapor')),
  HadirMurid: lazy(() => import('./pages/hadir/HadirMurid')),
  DokumenApi: lazy(() => import('./pages/docs/DokumenApi')),
  CalonMurid: lazy(() => import('./pages/calon/CalonMurid')), HalamanLembaga: lazy(() => import('./pages/calon/HalamanLembaga')), Publik: lazy(() => import('./pages/calon/Publik')),
};

/** Everyone signs in to /tugas; a school teacher's home is the grades. */
function Beranda() {
  return useSaya().saya.guruSekolah ? <Navigate to="/nilai" replace /> : <hal.Tugas />;
}

function TidakAda() {
  const t = useT();
  return <div className="mx-auto grid min-h-[70vh] max-w-xl place-items-center p-6">
    <Kosong ikon={SearchX} judul={t.shell.halamanTidakAda.judul} ket={t.shell.halamanTidakAda.ket} aksi={<Tombol varian="utama" ke="/tugas">{t.shell.halamanTidakAda.aksi}</Tombol>} />
  </div>;
}

// After a new version is deployed, an open tab may fail to load old chunks: reload once.
window.addEventListener('vite:preloadError', e => {
  if (sessionStorage.getItem('les-muat-ulang')) return;
  sessionStorage.setItem('les-muat-ulang', '1');
  e.preventDefault();
  window.location.reload();
});
window.addEventListener('load', () => window.setTimeout(() => sessionStorage.removeItem('les-muat-ulang'), 10_000));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <BahasaProvider><TooltipProvider delayDuration={300}><ToastProvider>
        <BatasGalat><Suspense fallback={<div className="mx-auto grid max-w-3xl gap-4 p-6"><Memuat /></div>}>
          <Routes>
            {/* Public, no frame */}
            <Route path="/masuk" element={<hal.Masuk />} />
            <Route path="/demo" element={<hal.MulaiDemo />} />
            <Route path="/daftar" element={<hal.Daftar />} />
            <Route path="/daftar/lengkapi" element={<hal.Lengkapi />} />
            <Route path="/lupa-sandi" element={<hal.LupaSandi />} />
            <Route path="/atur-sandi/:token" element={<hal.AturSandi />} />
            <Route path="/privasi" element={<hal.Privasi />} />
            <Route path="/syarat" element={<hal.Syarat />} />
            <Route path="/docs/api" element={<hal.DokumenApi />} />
            <Route path="/w/:token" element={<hal.Portal />} />
            <Route path="/w/:token/laporan/:id" element={<hal.PortalLaporan />} />
            <Route path="/w/:token/rapor/:id" element={<hal.PortalRapor />} />
            <Route path="/w/:token/kuitansi/:id" element={<hal.PortalKuitansi />} />
            <Route path="/bayar/:id" element={<hal.StatusBayar />} />
            <Route path="/bayar/:id/simulasi" element={<hal.SimulasiBayar />} />
            <Route path="/t/:token" element={<hal.Kerjakan />} />
            <Route path="/p/:token" element={<hal.PapanMurid />} />
            <Route path="/h/:token" element={<hal.HadirMurid />} />
            <Route path="/b/:slug" element={<hal.Publik />} />
            <Route path="/halaman-lembaga/pratinjau" element={<hal.Publik pratinjau />} />
            {/* Signed in, full screen: the whiteboard needs every pixel */}
            <Route path="/papan/:id" element={<hal.PapanTutor />} />
            {/* Signed in, inside the Shell */}
            <Route element={<Shell />}>
              <Route index element={<Beranda />} />
              <Route path="/tugas" element={<Beranda />} />
              <Route path="/sesi/:id" element={<hal.Absen />} />
              <Route path="/absen" element={<hal.AbsenHariIni />} />
              <Route path="/mulai" element={<hal.Panduan />} />
              <Route path="/kenalan" element={<hal.Kenalan />} />
              <Route path="/jadwal" element={<hal.Jadwal />} />
              <Route path="/program" element={<hal.Program />} />
              <Route path="/murid" element={<hal.DaftarMurid />} />
              <Route path="/murid/baru" element={<hal.TambahMurid />} />
              <Route path="/murid/impor" element={<hal.Impor />} />
              <Route path="/murid/:id" element={<hal.DetailMurid />} />
              <Route path="/uang" element={<hal.Uang />} />
              <Route path="/uang/baru" element={<hal.BuatTagihan />} />
              <Route path="/uang/tagihan/:id" element={<hal.DetailTagihan />} />
              <Route path="/uang/kuitansi/:id" element={<hal.Kuitansi />} />
              <Route path="/lainnya" element={<hal.Lainnya />} />
              <Route path="/whatsapp" element={<hal.WhatsApp />} />
              <Route path="/whatsapp/kotak-keluar" element={<hal.KotakKeluar />} />
              <Route path="/whatsapp/templat" element={<hal.Templat />} />
              <Route path="/laporan" element={<hal.Laporan />} />
              <Route path="/laporan/:id" element={<hal.DetailLaporan />} />
              <Route path="/keuangan" element={<hal.Keuangan />} />
              <Route path="/cabang" element={<hal.SemuaCabang />} />
              <Route path="/honor" element={<hal.Honor />} />
              <Route path="/pengaturan" element={<hal.Pengaturan />} />
              <Route path="/tryout" element={<hal.DaftarTryout />} />
              <Route path="/tryout/:id" element={<hal.DetailTryout />} />
              <Route path="/nilai" element={<hal.DaftarKelasNilai />} />
              <Route path="/nilai/rapor/:raporId" element={<hal.CetakRapor />} />
              <Route path="/nilai/:id" element={<hal.KelasNilai />} />
              <Route path="/nilai/:id/cetak" element={<hal.CetakRapor />} />
              <Route path="/bank-soal" element={<hal.BankSoal />} />
              <Route path="/papan" element={<hal.DaftarPapan />} />
              <Route path="/calon-murid" element={<hal.CalonMurid />} />
              <Route path="/halaman-lembaga" element={<hal.HalamanLembaga />} />
              <Route path="/harga" element={<hal.Harga />} />
              <Route path="/checkout/selesai" element={<hal.CheckoutSelesai />} />
              <Route path="/checkout/:produk" element={<hal.Checkout />} />
              <Route path="*" element={<TidakAda />} />
            </Route>
          </Routes>
        </Suspense></BatasGalat>
      </ToastProvider></TooltipProvider></BahasaProvider>
    </BrowserRouter>
  </StrictMode>,
);

// Service worker only in production (so development does not get stuck on a cache).
// updateViaCache 'none' always fetches sw.js from the network, and an installed app that stays open
// for days checks for a new deploy whenever it comes back to the foreground.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(reg => {
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void reg.update().catch(() => {}); });
    }).catch(() => {});
  });
}
