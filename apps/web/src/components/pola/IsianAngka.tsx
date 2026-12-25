// Rupiah input (thousands separators while typing) and WhatsApp number input (format 0812-xxxx-xxxx).
//
//   <IsianRupiah label="Jumlah" nilai={jumlah} onUbah={setJumlah} galat? petunjuk? />   nilai: number | null
//   <IsianNomorWa label="Nomor WhatsApp wali" nilai={teks} onUbah={setTeks} />          nilai: text as typed ("0812...")
import { useId, type ReactNode } from 'react';
import { Phone } from 'lucide-react';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { kamusAktif } from '@/i18n';
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group';

const ribuan = (n: number) => n.toLocaleString('id-ID');

function Bingkai({ id, label, galat, petunjuk, children }: { id: string; label: string; galat?: string | null; petunjuk?: ReactNode; children: ReactNode }) {
  return <Field data-invalid={galat ? true : undefined} className="gap-1.5">
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    {children}
    {petunjuk && !galat && <FieldDescription id={`${id}-p`}>{petunjuk}</FieldDescription>}
    {galat && <FieldError id={`${id}-g`}>{galat}</FieldError>}
  </Field>;
}

export function IsianRupiah({ label, nilai, onUbah, galat, petunjuk, maks, autoFocus, disabled }: {
  label: string; nilai: number | null; onUbah: (v: number | null) => void; galat?: string | null; petunjuk?: ReactNode; maks?: number; autoFocus?: boolean; disabled?: boolean;
}) {
  const id = useId();
  return <Bingkai id={id} label={label} galat={galat} petunjuk={petunjuk}>
    <InputGroup className="h-11 bg-card md:h-9">
      <InputGroupAddon><InputGroupText>Rp</InputGroupText></InputGroupAddon>
      <InputGroupInput id={id} inputMode="numeric" autoComplete="off" autoFocus={autoFocus} disabled={disabled}
        className="tabular text-base md:text-sm" value={nilai == null ? '' : ribuan(nilai)}
        aria-invalid={galat ? true : undefined} aria-describedby={galat ? `${id}-g` : petunjuk ? `${id}-p` : undefined}
        onChange={e => { const d = e.target.value.replace(/\D/g, '').slice(0, 12); if (!d) return onUbah(null); const n = Number(d); onUbah(maks != null ? Math.min(n, maks) : n); }} />
    </InputGroup>
  </Bingkai>;
}

/** Number display: 0812-3456-7890. The stored value stays the text as typed (the backend normalises to 62...). */
const rapikanNomor = (t: string) => {
  let d = t.replace(/[^\d+]/g, '');
  if (d.startsWith('+62')) d = '0' + d.slice(3); else if (d.startsWith('62')) d = '0' + d.slice(2); else if (d.startsWith('8')) d = '0' + d;
  d = d.replace(/\D/g, '').slice(0, 14);
  return d.replace(/^(\d{4})(\d{1,4})?(\d+)?$/, (_, a, b, c) => [a, b, c].filter(Boolean).join('-'));
};
export const nomorWaSah = (t: string) => /^0?8\d{8,12}$/.test(t.replace(/\D/g, '').replace(/^62/, '0'));

export function IsianNomorWa({ label, nilai, onUbah, galat, petunjuk, wajib }: {
  label: string; nilai: string; onUbah: (v: string) => void; galat?: string | null; petunjuk?: ReactNode; wajib?: boolean;
}) {
  const id = useId();
  const lokal = nilai && !nomorWaSah(nilai) && nilai.replace(/\D/g, '').length >= 10 ? kamusAktif().pola.nomorWa.periksa : null;
  return <Bingkai id={id} label={label} galat={galat ?? lokal} petunjuk={petunjuk}>
    <InputGroup className="h-11 bg-card md:h-9">
      <InputGroupAddon><Phone className="text-muted-foreground" /></InputGroupAddon>
      <InputGroupInput id={id} type="tel" inputMode="tel" autoComplete="tel" required={wajib} placeholder="0812-3456-7890"
        className="tabular text-base md:text-sm" value={rapikanNomor(nilai)}
        aria-invalid={galat || lokal ? true : undefined} aria-describedby={galat || lokal ? `${id}-g` : petunjuk ? `${id}-p` : undefined}
        onChange={e => onUbah(e.target.value.replace(/\D/g, ''))} />
    </InputGroup>
  </Bingkai>;
}
