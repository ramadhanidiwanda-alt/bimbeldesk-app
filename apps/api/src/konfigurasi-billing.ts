import { MidtransError,readMidtransConfig,type MidtransConfig } from '../../../packages/midtrans/src/client.js';
import { bacaKontakPenjualan,type KontakPenjualan } from '../../../packages/modules/src/langganan.js';

/**
 * Billing settings from the environment (decision 0006), checked before anything starts.
 *
 * - BILLING_ENABLED=true turns plans, checkout and AI credit on. It no longer needs Midtrans: without
 *   keys a buyer orders through WhatsApp (SALES_WHATSAPP) or email, and the operator confirms the
 *   transfer with scripts/paket.ts.
 * - Midtrans is optional, but when configured it must be whole: one key without the other, or a
 *   sandbox key with MIDTRANS_PRODUCTION=true, refuses to start (readMidtransConfig). With billing on
 *   in production (NODE_ENV=production) the keys must be production ones too, or real buyers would
 *   pay into a sandbox that takes no money.
 * - SALES_WHATSAPP, when set, must be digits in the 62... form.
 */
export function bacaKonfigurasiBilling(env:NodeJS.ProcessEnv):{berbayar:boolean;midtrans:MidtransConfig|null;penjualan:KontakPenjualan} {
  const berbayar=env.BILLING_ENABLED?.trim()==='true';
  let midtrans:MidtransConfig|null;
  try{midtrans=readMidtransConfig(env);}
  catch(error){
    if(error instanceof MidtransError)throw new Error(`Midtrans configuration refused (${error.code}): set both MIDTRANS_SERVER_KEY and MIDTRANS_CLIENT_KEY, or neither, and no SB- key with MIDTRANS_PRODUCTION=true`);
    throw error;
  }
  if(berbayar&&midtrans&&env.NODE_ENV==='production'&&!midtrans.produksi)
    throw new Error('BILLING_ENABLED=true in production needs production Midtrans keys and MIDTRANS_PRODUCTION=true (or no Midtrans keys at all)');
  return {berbayar,midtrans,penjualan:bacaKontakPenjualan(env)};
}
