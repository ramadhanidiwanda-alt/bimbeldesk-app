/**
 * Cloudflare Turnstile in front of the unauthenticated actions that create something or send a
 * message: password sign-up, the demo, forgot password and the start of a Google sign-up. The
 * per-IP limiters stay in place; Turnstile is the layer that rotating proxies do not get past.
 *
 * Checked here on the server, never only in the page: a script posting straight at the endpoint
 * never sees a widget. The token travels in a header so that one check covers our own routes and
 * the Better Auth proxy alike, whatever their bodies look like.
 *
 * Off unless TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are both set (main.ts): development and
 * the test suite run without it.
 */
export const TURNSTILE_HEADER='x-turnstile-token';
const SITEVERIFY='https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** 'lolos' passed; 'ditolak' missing, expired, reused or forged; 'tidak_tersedia' Cloudflare could not answer. */
export type HasilTurnstile='lolos'|'ditolak'|'tidak_tersedia';
export type VerifikasiTurnstile=(token:string,ip:string|null)=>Promise<HasilTurnstile>;

/**
 * Fails CLOSED, as Satupod does: while Cloudflare cannot be reached, nobody signs up, starts a demo or
 * asks for a reset link (signing in keeps working, it is not behind Turnstile). That is a short outage
 * for new visitors instead of a window in which bots walk straight in. The visitor is told it is
 * temporary (503 TURNSTILE_TIDAK_TERSEDIA), not that they look like a bot.
 */
export function buatVerifikasiTurnstile(secret:string,fetcher:typeof fetch=fetch,timeoutMs=5000):VerifikasiTurnstile {
  return async(token,ip)=>{
    // Cloudflare's documented ceiling; anything longer is not a token.
    if(!token||token.length>2048)return 'ditolak';
    try {
      const body=new URLSearchParams({secret,response:token});
      if(ip)body.set('remoteip',ip);
      const res=await fetcher(SITEVERIFY,{method:'POST',body,signal:AbortSignal.timeout(timeoutMs)});
      if(!res.ok)return 'tidak_tersedia';
      const hasil=await res.json() as {success?:unknown;'error-codes'?:unknown};
      if(hasil.success===true)return 'lolos';
      // Our own secret being refused is our fault, not the visitor's.
      const kode=Array.isArray(hasil['error-codes'])?hasil['error-codes']:[];
      return kode.some(k=>k==='missing-input-secret'||k==='invalid-input-secret'||k==='internal-error')?'tidak_tersedia':'ditolak';
    } catch(error) {
      console.error('turnstile',error instanceof Error?error.message:error);
      return 'tidak_tersedia';
    }
  };
}
