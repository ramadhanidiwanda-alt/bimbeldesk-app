import { Resolver } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList,isIP } from 'node:net';

/*
 * HTTPS calls to an address a customer typed in (webhooks). The danger is SSRF: our server being used to
 * reach things only it can see (localhost, the home network, the database, cloud metadata). So:
 *   - https on port 443 only, a host name (no bare IP), no user name or password in the address;
 *   - every address the name resolves to must be public, or the call is refused;
 *   - we connect to the address that was checked, never resolving again (no DNS rebinding);
 *     the certificate is still checked against the name;
 *   - redirects are not followed: a 3xx is simply not a success;
 *   - one time limit over everything, and the answer is read (and thrown away) up to a small cap.
 */
const TOLAK4=new BlockList();
for(const [a,p] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
  ['192.31.196.0',24],['192.52.193.0',24],['192.88.99.0',24],['192.168.0.0',16],['192.175.48.0',24],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],
  ['224.0.0.0',4],['240.0.0.0',4]] as const)TOLAK4.addSubnet(a,p,'ipv4');
// IPv6: only global unicast (2000::/3) is allowed at all, which already refuses ::1, ::, IPv4-mapped
// (::ffff:0:0/96), NAT64 (64:ff9b::/96), unique local, link-local and multicast. Inside it, these are not
// ordinary hosts either: IETF special use with Teredo, documentation, and 6to4 (which wraps an IPv4 address).
const BOLEH6=new BlockList();BOLEH6.addSubnet('2000::',3,'ipv6');
const TOLAK6=new BlockList();
for(const [a,p] of [['2001::',23],['2001:db8::',32],['2002::',16],['2620:4f:8000::',48],['3fff::',20]] as const)TOLAK6.addSubnet(a,p,'ipv6');

/** True only for an address on the public internet. */
export function alamatPublik(ip:string):boolean {
  const v=isIP(ip);
  if(v===4)return !TOLAK4.check(ip,'ipv4');
  if(v===6)return !ip.includes('%')&&BOLEH6.check(ip,'ipv6')&&!TOLAK6.check(ip,'ipv6');
  return false;
}

/** The address in its normal form, or null when it is not one we will ever call. */
export function urlWebhook(teks:string):URL|null {
  let u:URL;
  try {u=new URL(teks);} catch {return null;}
  // URL turns 2130706433, 0x7f.1 and 127.1 into 127.0.0.1, so isIP sees through those spellings.
  const h=u.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'');
  if(u.protocol!=='https:'||u.username||u.password||u.port!==''||isIP(h)||!h.includes('.')||h.length>253)return null;
  if(/\.(localhost|local|internal|lan|home|corp|intranet|test|invalid|example|onion|arpa)$/i.test(h))return null;
  u.hash='';
  return u;
}

export type GalatHttps='ALAMAT_DITOLAK'|'DNS_GAGAL'|'WAKTU_HABIS'|'TLS_GAGAL'|'TIDAK_TERSAMBUNG';
export type HasilHttps={status:number}|{galat:GalatHttps};
export type Pengirim=(url:string,isi:string,header:Record<string,string>)=>Promise<HasilHttps>;

/**
 * All addresses of a name. Asks the DNS servers itself instead of dns.lookup: that one waits inside Node's
 * four-thread pool, so a few names that never answer would hold up every other user of the pool, and it cannot
 * be cancelled. This also never reads /etc/hosts. `server` is for tests.
 */
export async function alamatDns(host:string,sinyal:AbortSignal,server?:string[]):Promise<string[]> {
  const r=new Resolver({timeout:2000,tries:2});
  if(server)r.setServers(server);
  const batal=()=>r.cancel();
  sinyal.addEventListener('abort',batal,{once:true});
  try {
    const h=await Promise.allSettled([r.resolve4(host),r.resolve6(host)]);
    const alamat=h.flatMap(x=>x.status==='fulfilled'?x.value:[]);
    // Having no address of one kind is normal; having none at all is the failure.
    if(!alamat.length)throw (h[0] as PromiseRejectedResult).reason??new Error('ENODATA');
    return alamat;
  } finally {sinyal.removeEventListener('abort',batal);}
}

/** Everything here has a safe default; only tests replace them (a local TLS server instead of the internet). */
export interface OpsiHttps {
  cariAlamat?:(host:string,sinyal:AbortSignal)=>Promise<string[]>; publik?:(ip:string)=>boolean; port?:number; ca?:string; batasMs?:number; batasJawaban?:number;
}

export function pengirimHttps(o:OpsiHttps={}):Pengirim {
  const cari=o.cariAlamat??alamatDns;
  const publik=o.publik??alamatPublik,batasMs=o.batasMs??10_000,batasJawaban=o.batasJawaban??64*1024;
  return async(url,isi,header)=>{
    const u=urlWebhook(url);
    if(!u)return {galat:'ALAMAT_DITOLAK'};
    const mulai=Date.now();
    let alamat:string[];
    let jam:NodeJS.Timeout|undefined;
    const batal=new AbortController();
    try {alamat=await Promise.race([cari(u.hostname,batal.signal),new Promise<never>((_,tolak)=>{jam=setTimeout(()=>{tolak(new Error('WAKTU'));batal.abort();},batasMs);})]);}
    catch(e){return {galat:(e as Error).message==='WAKTU'?'WAKTU_HABIS':'DNS_GAGAL'};}
    finally {clearTimeout(jam);}
    if(!alamat.length)return {galat:'DNS_GAGAL'};
    // One private address among public ones is enough to refuse: that mix is how the check would be dodged.
    if(!alamat.every(publik))return {galat:'ALAMAT_DITOLAK'};
    // IPv4 first: our server may have no IPv6 route.
    const ip=alamat.find(a=>isIP(a)===4)??alamat[0]!;
    return new Promise<HasilHttps>(selesai=>{
      let sudah=false;
      const akhiri=(h:HasilHttps)=>{if(sudah)return;sudah=true;clearTimeout(waktu);selesai(h);req.destroy();};
      const req=request({host:ip,port:o.port??443,servername:u.hostname,method:'POST',path:u.pathname+u.search,agent:false,maxHeaderSize:16*1024,...(o.ca?{ca:o.ca}:{}),
        headers:{...header,host:u.hostname,'content-type':'application/json','content-length':String(Buffer.byteLength(isi))}},res=>{
        const status=res.statusCode??0;
        let n=0;
        res.on('data',(b:Buffer)=>{n+=b.length;if(n>batasJawaban)akhiri({status});});
        res.on('end',()=>akhiri({status}));
        // The status arrived; a connection that breaks afterwards does not change the answer.
        res.on('error',()=>akhiri({status}));res.on('close',()=>akhiri({status}));
      });
      const waktu=setTimeout(()=>akhiri({galat:'WAKTU_HABIS'}),Math.max(1,batasMs-(Date.now()-mulai)));
      req.on('error',(e:NodeJS.ErrnoException)=>akhiri({galat:/^(ERR_TLS|ERR_SSL|EPROTO|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO)/.test(e.code??'')?'TLS_GAGAL':'TIDAK_TERSAMBUNG'}));
      req.end(isi);
    });
  };
}
