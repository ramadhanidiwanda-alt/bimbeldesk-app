// Quick-action sheet (the + button on phones). Lazy-loaded so vaul stays out of the initial bundle.
import { useNavigate } from 'react-router';
import { useSaya } from './ui';
import { AKSI_CEPAT } from './aksi';
import { useT } from './i18n';
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';

export default function AksiCepat({ buka, setBuka }: { buka: boolean; setBuka: (b: boolean) => void }) {
  const { pengelola } = useSaya();
  const t = useT();
  const nav = useNavigate();
  const daftar = AKSI_CEPAT.filter(a => pengelola || !a.pengelola);
  return <Drawer open={buka} onOpenChange={setBuka}>
    <DrawerContent>
      <DrawerHeader className="text-left"><DrawerTitle>{t.shell.mauMencatatApa}</DrawerTitle><DrawerDescription>{t.shell.pilihSalahSatu}</DrawerDescription></DrawerHeader>
      <div className="grid gap-1 px-3 pb-6">
        {daftar.map(a => <DrawerClose asChild key={a.kunci}>
          <button type="button" onClick={() => nav(a.ke)} className="flex items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
            <span className="grid size-10 place-items-center rounded-xl bg-secondary text-primary"><a.ikon className="size-5" /></span>
            <span className="grid"><span className="font-medium">{t.shell.aksiCepat[a.kunci].teks}</span><span className="text-sm text-muted-foreground">{t.shell.aksiCepat[a.kunci].ket}</span></span>
          </button>
        </DrawerClose>)}
      </div>
    </DrawerContent>
  </Drawer>;
}

