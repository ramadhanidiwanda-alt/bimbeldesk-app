import type { Db } from '../../database/src/client.js';
import type { ZonaWaktu } from '../../shared/src/time.js';
import { forbidden } from './errors.js';

export type Peran='owner'|'admin'|'tutor';

/**
 * The only gateway to business data. Every module function receives a Ctx and
 * MUST use `ctx.lembagaId` in every query — no function
 * takes lembaga_id from user input. The one exception is switching branch
 * (pindahLembaga in auth.ts), which only accepts an institution the user is an
 * active member of, and changes the session rather than any query. tests/tenant.test.ts calls
 * every route with an id as a different institution and demands a 404.
 */
export interface Ctx {
  db:Db;
  lembagaId:string;
  penggunaId:string;
  peran:Peran;
  mode:'privat'|'bimbel';
  zona:ZonaWaktu;
  demo:boolean;
  /** The sesi_login row behind this request, when it came through a session (switching branch, changing password). */
  sesiId?:string;
  /** Current time; injected so tests can shift the clock. */
  now:()=>Date;
}

export function wajibPengelola(ctx:Ctx) { if(ctx.peran==='tutor')throw forbidden(); }
export function wajibOwner(ctx:Ctx) { if(ctx.peran!=='owner')throw forbidden(); }
