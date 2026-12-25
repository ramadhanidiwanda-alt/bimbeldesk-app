// Rupiah are always whole numbers. There are no fractional cents in private tutoring, and
// floating point must not decide whether an invoice is paid.
export function rupiah(n:number):string {
  return `Rp${Math.round(n).toLocaleString('id-ID')}`;
}
