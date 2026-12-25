import type { FastifyRequest } from 'fastify';
import * as calon from '../../../../packages/modules/src/calon-murid.js';
import { PembatasMasuk } from '../../../../packages/modules/src/auth.js';
import { wajibPengelola } from '../../../../packages/modules/src/context.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

/** Prospective students, the public page settings and testimonials: owner and admins (checked in the module). */
export function registerCalonMuridRoutes(api:Api) {
  const {app,opts}=api;
  // Permissions before input validation, so a tutor always gets 403 (see ringkasan.ts).
  const ctx=(r:FastifyRequest)=>{const c=api.ctx(r);wajibPengelola(c);return c;};
  const url=opts.publicAppUrl;
  const batas={berbayar:opts.berbayar===true};

  app.get('/api/calon-murid',async r=>calon.daftarCalon(ctx(r)));
  app.post('/api/calon-murid',async r=>calon.buatCalon(ctx(r),calon.calonInput.parse(r.body)));
  app.patch<IdParams>('/api/calon-murid/:id',async r=>{const c=ctx(r);const id=uuid(r.params.id);return calon.ubahCalon(c,id,calon.ubahCalonInput.parse(r.body));});
  app.delete<IdParams>('/api/calon-murid/:id',async r=>calon.hapusCalon(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/calon-murid/:id/jadikan-murid',async r=>{const c=ctx(r);const id=uuid(r.params.id);
    return calon.jadikanMurid(c,id,calon.jadikanMuridInput.parse(r.body),batas);});

  app.get('/api/halaman-publik',async r=>calon.ambilHalaman(ctx(r),url));
  app.put('/api/halaman-publik',async r=>calon.simpanHalaman(ctx(r),calon.halamanInput.parse(r.body),url));
  app.get('/api/halaman-publik/pratinjau',async r=>calon.pratinjauHalaman(ctx(r),url));

  app.get('/api/testimoni',async r=>calon.daftarTestimoni(ctx(r)));
  app.patch<IdParams>('/api/testimoni/:id',async r=>{const c=ctx(r);const id=uuid(r.params.id);return calon.ubahTestimoni(c,id,calon.ubahTestimoniInput.parse(r.body));});
  app.delete<IdParams>('/api/testimoni/:id',async r=>calon.hapusTestimoni(ctx(r),uuid(r.params.id)));
}

type SlugParams={Params:{slug:string}};
type TokenParams={Params:{token:string}};

/**
 * Public side: the institution page (/b/<slug>), its registration form, and the testimonial form
 * in the parent portal. publik.ts adds the no-store/noindex headers and counts 404s as guessing.
 */
export function registerCalonMuridPublikRoutes(api:Api) {
  const {app,opts}=api;
  const url=opts.publicAppUrl;
  const siteKey=()=>opts.turnstile?.siteKey??null;
  // Forms that write: a tight per-IP limit (a family registers once), on top of Turnstile.
  const pembatasKirim=new PembatasMasuk(10);
  const lihat=(r:FastifyRequest)=>{api.pembatasPublik.pakai(`publik:${r.ip}`);api.pembatasIp.cek(`token-salah:${r.ip}`);};
  const kirim=(r:FastifyRequest)=>{lihat(r);pembatasKirim.pakai(`kirim:${r.ip}`);};

  app.get<SlugParams>('/api/publik/lembaga/:slug',async r=>{lihat(r);return calon.halamanPublik(opts.db,r.params.slug,url,siteKey());});
  app.post<SlugParams>('/api/publik/lembaga/:slug/daftar',async r=>{
    kirim(r);
    const input=calon.daftarHalamanInput.parse(r.body);
    await api.cekTurnstile(r);
    return calon.daftarDariHalaman(opts.db,r.params.slug,input,api.now());
  });
  app.post<TokenParams>('/api/publik/wali/:token/testimoni',async r=>{
    kirim(r);
    return calon.kirimTestimoni(opts.db,r.params.token,calon.testimoniInput.parse(r.body),api.now());
  });
}
