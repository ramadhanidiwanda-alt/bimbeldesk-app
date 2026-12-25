import * as absenQr from '../../../../packages/modules/src/absen-qr.js';
import * as hariSaya from '../../../../packages/modules/src/hari-saya.js';
import { PembatasMasuk } from '../../../../packages/modules/src/auth.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

type TokenParams={Params:{token:string}};

/** QR attendance (staff side and the student page) and the tutor's own "my day" view. */
export function registerAbsenQrRoutes(api:Api) {
  const {app,opts}=api;
  const url=opts.publicAppUrl;

  app.get('/api/saya/hari-ini',async request=>hariSaya.hariSaya(api.ctx(request),hariSaya.hariSayaQuery.parse(request.query)));

  app.get<IdParams>('/api/sesi/:id/qr',async request=>absenQr.statusAbsenQr(api.ctx(request),uuid(request.params.id),url));
  app.post<IdParams>('/api/sesi/:id/qr',async request=>absenQr.bukaAbsenQr(api.ctx(request),uuid(request.params.id),url));
  app.delete<IdParams>('/api/sesi/:id/qr',async request=>absenQr.tutupAbsenQr(api.ctx(request),uuid(request.params.id),url));

  // ---------- Students: no session, opened with the link ----------
  // A class often shares one IP (the centre's wifi): the page loads use the loose public limit,
  // check-ins their own per-IP ceiling, and unknown links the strict token-guessing limit (publik.ts
  // counts every 404 under /api/publik/).
  const pembatasMasuk=new PembatasMasuk(120);
  const batas=(ip:string)=>{api.pembatasPublik.pakai(`publik:${ip}`);api.pembatasIp.cek(`token-salah:${ip}`);};
  app.get<TokenParams>('/api/publik/absen/:token',async request=>{batas(request.ip);return absenQr.halamanAbsen(opts.db,request.params.token,api.now());});
  app.post<TokenParams>('/api/publik/absen/:token',async request=>{
    batas(request.ip);
    pembatasMasuk.pakai(`absen:${request.ip}`);
    return absenQr.masukAbsen(opts.db,request.params.token,absenQr.masukAbsenInput.parse(request.body),api.now);
  });
}
