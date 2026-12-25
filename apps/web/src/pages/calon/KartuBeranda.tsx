// Home card: shown to owner and admins only when there are new prospects waiting.
import { Link } from 'react-router';
import { ChevronRight, UserPlus } from 'lucide-react';
import { useData, useSaya } from '../../ui';
import { useT } from '../../i18n';

export function KartuCalonBaru() {
  const { pengelola } = useSaya();
  const t = useT().calon.beranda;
  const hasil = useData<{ status: string }[]>(pengelola ? '/api/calon-murid' : null);
  const baru = (hasil.data ?? []).filter(c => c.status === 'baru').length;
  if (!pengelola || baru === 0) return null;
  return <Link to="/calon-murid" className="flex items-center gap-3 rounded-xl border border-primary/20 bg-secondary p-4 text-secondary-foreground shadow-xs transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">
    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-card text-primary"><UserPlus className="size-5" /></span>
    <span className="grid min-w-0 flex-1 gap-0.5">
      <span className="text-base font-semibold tabular">{t.judul(baru)}</span>
      <span className="text-sm">{t.ket}</span>
    </span>
    <span className="hidden shrink-0 text-sm font-medium text-primary sm:inline">{t.buka}</span>
    <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
  </Link>;
}
