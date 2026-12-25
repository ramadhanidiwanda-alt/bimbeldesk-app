import * as laporan from '../../../../packages/modules/src/laporan.js';
import * as honor from '../../../../packages/modules/src/honor.js';
import type { AksesKunci } from '../../../../packages/modules/src/ai.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

export function registerLaporanRoutes(api:Api,narator:laporan.Narator,berbayar:boolean,akses:AksesKunci) {
  const {app}=api;
  app.get('/api/laporan',async request=>laporan.daftarLaporan(api.ctx(request),laporan.daftarLaporanQuery.parse(request.query)));
  app.post('/api/laporan-draf',async request=>laporan.buatDraf(api.ctx(request),laporan.periodeInput.parse(request.body),narator,berbayar,akses));
  app.get<IdParams>('/api/laporan/:id',async request=>laporan.detailLaporan(api.ctx(request),uuid(request.params.id),api.opts.publicAppUrl));
  app.patch<IdParams>('/api/laporan/:id',async request=>laporan.ubahLaporan(api.ctx(request),uuid(request.params.id),laporan.ubahLaporanInput.parse(request.body)));
  app.post('/api/laporan-setujui',async request=>laporan.setujui(api.ctx(request),laporan.setujuiInput.parse(request.body)));
  app.get('/api/honor',async request=>honor.rekapHonor(api.ctx(request),honor.honorQuery.parse(request.query)));
  app.post('/api/honor-bayar',async request=>honor.bayarHonor(api.ctx(request),honor.bayarHonorInput.parse(request.body)));
}
