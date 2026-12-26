import * as gambar from '../../../../packages/modules/src/gambar-soal.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

/** Question images for staff (session). Students load them through the tryout link, see tryout.ts. */
export function registerGambarSoalRoutes(api:Api) {
  const {app,opts}=api;
  app.post('/api/gambar-soal',{bodyLimit:2*1024*1024},async r=>gambar.unggahGambar(api.ctx(r),gambar.gambarInput.parse(r.body),{berbayar:opts.berbayar===true}));
  app.get<IdParams>('/api/gambar-soal/:id',async(r,reply)=>{
    const g=await gambar.ambilGambar(api.ctx(r),uuid(r.params.id));
    // Images are immutable, so the browser may keep them; private because they need the session.
    reply.header('Content-Type',g.mime).header('Cache-Control','private, max-age=31536000, immutable').header('X-Content-Type-Options','nosniff')
      .header('Content-Disposition','inline').header('Content-Security-Policy',"default-src 'none'; img-src 'self' data:; sandbox");
    return reply.send(g.isi);
  });
}
