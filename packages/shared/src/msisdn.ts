// The one number format allowed to reach the database and the gateway: 62 + mobile
// number, without a plus. A leading 0, +62, spaces, and hyphens are converted at the input
// boundary. Rejecting is better than guessing: a wrong number sends someone else's
// child's invoice to the wrong person.
export const msisdnPattern=/^628\d{7,11}$/;

export function normalizeMsisdn(input:string):string|null {
  const digits=input.replace(/[\s().-]/g,'');
  let local:string;
  if(/^\+62\d+$/.test(digits))local=digits.slice(1);
  else if(/^62\d+$/.test(digits))local=digits;
  else if(/^0\d+$/.test(digits))local=`62${digits.slice(1)}`;
  else if(/^8\d+$/.test(digits))local=`62${digits}`;
  else return null;
  return msisdnPattern.test(local)?local:null;
}

/** 6281234567890 -> 0812-3456-7890, for display. */
export function formatMsisdn(msisdn:string):string {
  const local=`0${msisdn.slice(2)}`;
  return local.replace(/^(\d{4})(\d{4})(\d+)$/,'$1-$2-$3');
}
