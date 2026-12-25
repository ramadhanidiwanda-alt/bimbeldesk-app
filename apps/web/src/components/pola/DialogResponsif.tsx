// A dialog on wide screens, a bottom sheet (Drawer) on phones. One API for short forms.
//
//   <DialogResponsif buka={buka} setBuka={setBuka} judul="Catat pembayaran" ket="..." kaki={<Tombol .../>}>
//     ...form contents...
//   </DialogResponsif>
//
// `pemicu` is optional: the element that opens the dialog (wrapped with asChild).
import type { ReactNode } from 'react';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from '@/components/ui/drawer';

export function DialogResponsif({ buka, setBuka, judul, ket, pemicu, kaki, lebar = 'md', children, className }: {
  buka: boolean; setBuka: (b: boolean) => void; judul: ReactNode; ket?: ReactNode; pemicu?: ReactNode; kaki?: ReactNode;
  lebar?: 'sm' | 'md' | 'lg' | 'xl'; children: ReactNode; className?: string;
}) {
  const hp = useIsMobile();
  if (hp) return <Drawer open={buka} onOpenChange={setBuka} repositionInputs={false}>
    {pemicu && <DrawerTrigger asChild>{pemicu}</DrawerTrigger>}
    <DrawerContent className="max-h-[92dvh]">
      <DrawerHeader className="text-left">
        <DrawerTitle>{judul}</DrawerTitle>
        {ket && <DrawerDescription>{ket}</DrawerDescription>}
      </DrawerHeader>
      <div className={cn('grid gap-4 overflow-y-auto px-4 pb-2', className)}>{children}</div>
      {kaki && <DrawerFooter className="grid grid-cols-2 gap-2 border-t pt-3 [&>*:only-child]:col-span-2">{kaki}</DrawerFooter>}
    </DrawerContent>
  </Drawer>;
  const maks = lebar === 'sm' ? 'sm:max-w-sm' : lebar === 'lg' ? 'sm:max-w-2xl' : lebar === 'xl' ? 'sm:max-w-4xl' : 'sm:max-w-lg';
  return <Dialog open={buka} onOpenChange={setBuka}>
    {pemicu && <DialogTrigger asChild>{pemicu}</DialogTrigger>}
    <DialogContent className={cn(maks, 'max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0')}>
      <DialogHeader className="border-b px-6 py-4">
        <DialogTitle>{judul}</DialogTitle>
        {ket && <DialogDescription>{ket}</DialogDescription>}
      </DialogHeader>
      <div className={cn('grid gap-4 overflow-y-auto px-6 py-5', className)}>{children}</div>
      {kaki && <DialogFooter className="m-0 rounded-b-xl border-t bg-muted/40 px-6 py-4">{kaki}</DialogFooter>}
    </DialogContent>
  </Dialog>;
}
