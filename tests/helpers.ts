import type { FastifyInstance } from 'fastify';
import { createDb,type Db } from '../packages/database/src/client.js';
import { migrate } from '../packages/database/src/migrate.js';
import { FakeWhatsapp } from '../packages/whatsapp/src/fake.js';
import { createApi,namaCookieSesi,type ApiOptions } from '../apps/api/src/server.js';

/** Tests run without HTTPS, so the cookie has no __Secure- prefix. */
export const SESSION_COOKIE=namaCookieSesi(false);
import { bacaSesi } from '../packages/modules/src/auth.js';
import type { Ctx } from '../packages/modules/src/context.js';

export const TEST_URL=process.env.TEST_DATABASE_URL??'postgres://lesadmin:lesadmin_dev_only@127.0.0.1:55432/lesadmin_test';
export const ORIGIN='http://localhost:5173';

/** Empty database with all migrations applied. Each test file calls this once. */
export async function freshDb():Promise<Db> {
  const db=createDb(TEST_URL);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db);
  return db;
}

export class Clock {
  constructor(public current=new Date('2026-12-09T03:00:00Z')) {}
  now=()=>new Date(this.current);
  set(iso:string){this.current=new Date(iso);}
}

export function testApi(db:Db,extra:Partial<ApiOptions>={}) {
  const wa=new FakeWhatsapp();
  const clock=new Clock();
  const routes:Array<{method:string;url:string}>=[];
  const app=createApi({db,whatsapp:wa,demoWhatsapp:wa,appOrigins:[ORIGIN],publicAppUrl:'https://les.test',cookieSecure:false,now:clock.now,
    onRoute:r=>{for(const m of [r.method].flat())routes.push({method:m,url:r.url});},...extra});
  return {app,wa,clock,routes};
}

/** Small client that carries the session cookie. */
export class Client {
  cookie='';
  constructor(private readonly app:FastifyInstance) {}
  async req(method:string,url:string,body?:unknown) {
    const res=await this.app.inject({method:method as 'GET',url,headers:{origin:ORIGIN,...(this.cookie?{cookie:this.cookie}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},
      ...(body!==undefined?{payload:JSON.stringify(body)}:{})});
    const set=res.cookies.find(c=>c.name===SESSION_COOKIE);
    if(set)this.cookie=set.value?`${SESSION_COOKIE}=${set.value}`:'';
    let json:any=null;try{json=res.json();}catch{}
    return {status:res.statusCode,body:json};
  }
  async ok(method:string,url:string,body?:unknown) {
    const r=await this.req(method,url,body);
    if(r.status>=400)throw new Error(`${method} ${url} -> ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
  /** The raw session token (sesi_login.token): the cookie value without its signature. */
  token(){const v=decodeURIComponent(this.cookie.slice(SESSION_COOKIE.length+1));return v.slice(0,v.lastIndexOf('.'));}
}

let seq=0;
export async function daftarLembaga(app:FastifyInstance,mode:'privat'|'bimbel'='bimbel',email?:string) {
  const c=new Client(app);
  seq++;
  await c.ok('POST','/api/auth/daftar',{nama:`Owner ${seq}`,email:email??`owner${seq}-${Date.now()}@contoh.id`,sandi:'rahasia-123',namaLembaga:`Bimbel ${seq}`,mode,zonaWaktu:'Asia/Jakarta'});
  return c;
}

export async function ctxOf(db:Db,c:Client,now:()=>Date):Promise<Ctx> {
  const ctx=await bacaSesi(db,c.token(),now);
  if(!ctx)throw new Error('no session');
  return ctx;
}
