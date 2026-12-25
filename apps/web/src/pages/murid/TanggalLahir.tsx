/* Optional date of birth (add and edit student). Empty string = not filled in. */
import { X } from 'lucide-react';
import { hariIni } from '../../api';
import { useT } from '../../i18n';
import { IsianTanggal } from '@/components/pola/Tanggal';
import { Button } from '@/components/ui/button';

export function IsianTanggalLahir({ value, onChange, galat }: { value: string; onChange: (v: string) => void; galat?: string | null }) {
  const t = useT().kegiatan.ulangTahun;
  return <div className="grid gap-1">
    <IsianTanggal label={t.label} petunjuk={t.petunjuk} galat={galat} value={value} onChange={onChange} min="1940-01-01" max={hariIni()} tahunan />
    {value && <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')} className="justify-self-start"><X />{t.hapus}</Button>}
  </div>;
}
