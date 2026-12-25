import { createHmac,timingSafeEqual } from 'node:crypto';
import { betterAuth } from 'better-auth';
import type { Db } from '../../../packages/database/src/client.js';
import { catatMasuk,lembagaAwal,MASA_SESI_DETIK } from '../../../packages/modules/src/auth.js';
import { BERLAKU_VERIFIKASI_DETIK } from '../../../packages/modules/src/verifikasi-email.js';

/*
 * Better Auth owns sessions (sesi_login), sign-in accounts (akun_masuk) and Google sign-in
 * (decision 0005). Email and password stay with our own routes in routes/auth.ts, which keep
 * their rate limits, error codes, WhatsApp links and sign-up gate; they check the password in
 * akun_masuk themselves and then open a session through `bukaSesi` below, so every session,
 * however it began, is one Better Auth row with one Better Auth cookie.
 *
 * Every session carries the institution it has open (lembaga_id, multi-branch). A session made by
 * Better Auth itself (the Google callback) gets the institution used last, the same rule as a
 * password sign-in; an account switched off in every institution gets no session at all, and a
 * brand-new Google account gets a session without one that can only finish sign-up.
 */

/** Better Auth paths the browser may call. Everything else under /api/auth is either ours or closed. */
export const JALUR_BETTER_AUTH=new Set(['/api/auth/sign-in/social','/api/auth/callback/google','/api/auth/link-social','/api/auth/error','/api/auth/verify-email']);
/** The paths that only make sense with Google configured. */
export const JALUR_GOOGLE=new Set(['/api/auth/sign-in/social','/api/auth/callback/google','/api/auth/link-social']);

export interface BetterAuthOpsi {
  db:Db;
  publicAppUrl:string;
  origins:string[];
  secret:string;
  cookieSecure:boolean;
  google?:{clientId:string;clientSecret:string}|undefined;
  /** Sign-up gate (see ApiOptions.kodeUndangan): when closed, Google makes no new accounts either. */
  pendaftaranTutup:()=>boolean;
}

const snake=(fields:Record<string,string>)=>({fields});

export function buatBetterAuth(o:BetterAuthOpsi) {
  const app=o.publicAppUrl.replace(/\/$/,'');
  return betterAuth({
    appName:'BimbelDesk',
    baseURL:app,
    basePath:'/api/auth',
    secret:o.secret,
    database:o.db,
    trustedOrigins:o.origins,
    telemetry:{enabled:false},
    logger:{level:'error'},
    // Email and password are served by routes/auth.ts, not by Better Auth's endpoints.
    emailAndPassword:{enabled:false},
    // Verification mail is queued by packages/modules/src/verifikasi-email.ts with a token made the same
    // way; Better Auth only checks it at /api/auth/verify-email. It never signs anyone in.
    emailVerification:{expiresIn:BERLAKU_VERIFIKASI_DETIK,autoSignInAfterVerification:false},
    socialProviders:o.google?{google:{
      clientId:o.google.clientId,clientSecret:o.google.clientSecret,
      redirectURI:`${app}/api/auth/callback/google`,
      prompt:'select_account',
      // The sign-in page never makes accounts; the sign-up page asks for one with requestSignUp.
      disableImplicitSignUp:true,
    }}:{},
    account:{
      modelName:'akun_masuk',
      ...snake({userId:'pengguna_id',providerId:'penyedia',accountId:'id_akun',password:'sandi',accessToken:'token_akses',refreshToken:'token_segar',
        idToken:'token_id',accessTokenExpiresAt:'token_akses_kedaluwarsa',refreshTokenExpiresAt:'token_segar_kedaluwarsa',scope:'cakupan',
        createdAt:'dibuat_pada',updatedAt:'diubah_pada'}),
      updateAccountOnSignIn:false,
      storeAccountCookie:false,
      // A Google identity joins an existing account with the same email only when that account has
      // proved its email (requireLocalEmailVerified, Better Auth's default). Accounts that began with a
      // password never have, so their owner links Google from Settings while signed in.
      accountLinking:{enabled:true,trustedProviders:['google'],requireLocalEmailVerified:true},
    },
    user:{
      modelName:'pengguna',
      ...snake({name:'nama',emailVerified:'email_terverifikasi',image:'foto',createdAt:'dibuat_pada',updatedAt:'diubah_pada'}),
    },
    session:{
      modelName:'sesi_login',
      ...snake({userId:'pengguna_id',expiresAt:'kedaluwarsa_pada',ipAddress:'alamat_ip',userAgent:'agen_pengguna',createdAt:'dibuat_pada',updatedAt:'diubah_pada'}),
      additionalFields:{lembagaId:{type:'string',required:false,input:false,fieldName:'lembaga_id'}},
      expiresIn:MASA_SESI_DETIK,
      // A fixed 30 days, as before: sessions are read by our own preHandler, which does not refresh them.
      disableSessionRefresh:true,
    },
    verification:{
      modelName:'verifikasi_masuk',
      ...snake({identifier:'pengenal',value:'nilai',expiresAt:'kedaluwarsa_pada',createdAt:'dibuat_pada',updatedAt:'diubah_pada'}),
    },
    advanced:{
      database:{generateId:'uuid'},
      cookiePrefix:'bimbeldesk',
      useSecureCookies:o.cookieSecure,
      defaultCookieAttributes:{sameSite:'lax',httpOnly:true,path:'/'},
    },
    onAPIError:{errorURL:`${app}/masuk`},
    databaseHooks:{
      user:{create:{before:async user=>{
        if(o.pendaftaranTutup())return false;
        const email=String(user.email).trim().toLowerCase();
        const nama=String(user.name??'').trim().slice(0,120)||email.split('@')[0]!.slice(0,120);
        // A picture URL longer than the column allows is dropped rather than failing the sign-up.
        const foto=typeof user.image==='string'&&user.image.length<=2048?user.image:null;
        return {data:{...user,email,name:nama,image:foto}};
      }}},
      session:{create:{
        before:async session=>{
          if(typeof session.lembagaId==='string')return;
          const {lembagaId,adaKeanggotaan}=await lembagaAwal(o.db,session.userId);
          if(!lembagaId&&adaKeanggotaan)return false;
          return {data:{...session,lembagaId}};
        },
        after:async session=>{await catatMasuk(o.db,session.userId,typeof session.lembagaId==='string'?session.lembagaId:null);},
      }},
      // Google's tokens are only needed to finish one sign-in: BimbelDesk never calls Google on anyone's
      // behalf, so they are not written down.
      account:{
        create:{before:async account=>({data:{...account,accessToken:null,refreshToken:null,idToken:null,accessTokenExpiresAt:null,refreshTokenExpiresAt:null}})},
        update:{before:async account=>({data:{...account,accessToken:null,refreshToken:null,idToken:null,accessTokenExpiresAt:null,refreshTokenExpiresAt:null}})},
      },
    },
  });
}

export type BetterAuth=ReturnType<typeof buatBetterAuth>;

/**
 * The cookie value is `token.signature`, the signature being base64 HMAC-SHA256 of the token
 * under the Better Auth secret (better-call's signCookieValue). Returns the token, or null.
 */
export function tokenDariCookie(nilai:string|undefined,secret:string):string|null {
  if(!nilai)return null;
  const titik=nilai.lastIndexOf('.');
  if(titik<1)return null;
  const token=nilai.slice(0,titik),tanda=Buffer.from(nilai.slice(titik+1));
  const benar=Buffer.from(tandaiToken(token,secret));
  return tanda.length===benar.length&&timingSafeEqual(tanda,benar)?token:null;
}
export const tandaiToken=(token:string,secret:string)=>createHmac('sha256',secret).update(token).digest('base64');
