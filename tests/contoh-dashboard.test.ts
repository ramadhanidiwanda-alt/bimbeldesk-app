import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn,type ChildProcess } from 'node:child_process';
import { createServer,request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

/** examples/dashboard is copied by customers, so its few safety rules are tested too. The API is a stand-in. */
const KUNCI=`bd_live_${'0'.repeat(48)}`,SANDI='rahasia-panjang-1';
const api=createServer((q,r)=>r.writeHead(q.headers.authorization===`Bearer ${KUNCI}`?200:401,{'content-type':'application/json'}).end('{"data":[{"name":"Budi","grade_level":null,"guardian":{"name":"W"},"phone":"RAHASIA"}],"next_cursor":null}'));
await new Promise<void>(r=>api.listen(0,'127.0.0.1',r));
const anak:ChildProcess[]=[];
after(()=>{for(const a of anak)a.kill();api.close();api.closeAllConnections();});

async function mulai(env:Record<string,string>):Promise<{port:number}|{keluar:number}> {
  const kosong=createServer();await new Promise<void>(r=>kosong.listen(0,'127.0.0.1',r));
  const port=(kosong.address() as AddressInfo).port;await new Promise(r=>kosong.close(r));
  const a=spawn(process.execPath,[fileURLToPath(new URL('../examples/dashboard/server.mjs',import.meta.url))],
    {env:{PATH:process.env.PATH,BIMBELDESK_KEY:KUNCI,BIMBELDESK_URL:`http://127.0.0.1:${(api.address() as AddressInfo).port}`,PORT:String(port),...env},stdio:['ignore','pipe','ignore']});
  anak.push(a);
  return new Promise(r=>{a.stdout!.once('data',()=>r({port}));a.once('exit',k=>r({keluar:k??-1}));});
}
const minta=(port:number,headers:Record<string,string>={})=>new Promise<{status:number;isi:string}>((ya,tidak)=>request({host:'127.0.0.1',port,path:'/data/students',headers},r=>{let isi='';r.on('data',d=>{isi+=d;});r.on('end',()=>ya({status:r.statusCode!,isi}));}).on('error',tidak).end());

test('without a password the example answers this computer only, and nobody through a proxy',async()=>{
  const s=await mulai({});assert.ok('port' in s);
  const biasa=await minta(s.port);
  assert.equal(biasa.status,200);assert.ok(!biasa.isi.includes('RAHASIA'),'only the named fields pass');
  for(const h of [{'x-forwarded-for':'203.0.113.9'},{'x-forwarded-proto':'https'},{'x-forwarded-host':'a.contoh.com'},{forwarded:'for=203.0.113.9'},{'x-real-ip':'203.0.113.9'},{via:'1.1 proxy'}] as Record<string,string>[])
    assert.equal((await minta(s.port,h)).status,403,JSON.stringify(h));
  assert.equal((await minta(s.port,{host:'jahat.contoh.com'})).status,403);
  const p=await mulai({DASHBOARD_PASSWORD:SANDI});assert.ok('port' in p);
  const masuk={authorization:`Basic ${Buffer.from(`x:${SANDI}`).toString('base64')}`,'x-forwarded-for':'203.0.113.9'};
  assert.equal((await minta(p.port,{'x-forwarded-for':'203.0.113.9'})).status,401);
  assert.equal((await minta(p.port,masuk)).status,200);
  // A proxy usually passes on the public host name; with a password that is fine.
  assert.equal((await minta(p.port,{...masuk,host:'dasbor.contoh.com'})).status,200);
});
test('it does not start without a key, or open to others without a password',async()=>{
  assert.deepEqual(await mulai({BIMBELDESK_KEY:''}),{keluar:1});
  assert.deepEqual(await mulai({HOST:'0.0.0.0'}),{keluar:1});
  assert.deepEqual(await mulai({HOST:'0.0.0.0',DASHBOARD_PASSWORD:'pendek'}),{keluar:1});
});
