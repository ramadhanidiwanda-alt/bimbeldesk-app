import * as kegiatan from '../../../../packages/modules/src/kegiatan.js';
import { ulangTahunHariIni } from '../../../../packages/modules/src/ulang-tahun.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

type TokenIdParams={Params:{token:string;id:string}};

const kirimFoto=(reply:import('fastify').FastifyReply,f:{mime:string;isi:Buffer},cache:string)=>reply.header('Content-Type',f.mime).header('Cache-Control',cache)
  .header('X-Content-Type-Options','nosniff').header('Content-Disposition','inline').header('Content-Security-Policy',"default-src 'none'; img-src 'self' data:; sandbox")
  .send(f.isi);

/** Session activity notes and photos (staff and parent portal), and the home screen's birthday list. */
export function registerKegiatanRoutes(api:Api) {
  const {app,opts}=api;
  app.get<IdParams>('/api/sesi/:id/kegiatan',async r=>kegiatan.bacaKegiatan(api.ctx(r),uuid(r.params.id)));
  app.put<IdParams>('/api/sesi/:id/kegiatan',async r=>kegiatan.simpanKegiatan(api.ctx(r),uuid(r.params.id),kegiatan.kegiatanInput.parse(r.body)));
  app.post<IdParams>('/api/sesi/:id/foto',{bodyLimit:2*1024*1024},async r=>kegiatan.unggahFoto(api.ctx(r),uuid(r.params.id),kegiatan.fotoInput.parse(r.body),opts.media,{berbayar:opts.berbayar===true}));
  app.get<IdParams>('/api/foto-kegiatan/:id',async(r,reply)=>kirimFoto(reply,await kegiatan.ambilFoto(api.ctx(r),uuid(r.params.id),opts.media),'private, max-age=86400'));
  app.delete<IdParams>('/api/foto-kegiatan/:id',async r=>kegiatan.hapusFoto(api.ctx(r),uuid(r.params.id)));
  app.get('/api/ulang-tahun-hari-ini',async r=>ulangTahunHariIni(api.ctx(r)));
  // Parent portal: same per-IP limits as the other /api/publik/wali routes (publik.ts).
  app.get<TokenIdParams>('/api/publik/wali/:token/foto/:id',async(r,reply)=>{
    api.pembatasPublik.pakai(`publik:${r.ip}`);api.pembatasIp.cek(`token-salah:${r.ip}`);
    return kirimFoto(reply,await kegiatan.fotoPortal(opts.db,r.params.token,r.params.id,opts.media),'private, max-age=3600');
  });
}
