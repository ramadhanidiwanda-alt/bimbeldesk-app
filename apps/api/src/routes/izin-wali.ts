import * as izin from '../../../../packages/modules/src/izin-wali.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

/** Absence requests guardians sent from the parent page (izin-wali.ts); the guardian side is in publik.ts. */
export function registerIzinWaliRoutes(api:Api) {
  const {app}=api;
  app.get('/api/izin-wali',async request=>izin.daftarIzin(api.ctx(request)));
  app.post<IdParams>('/api/izin-wali/:id/tangani',async request=>izin.tanganiIzin(api.ctx(request),uuid(request.params.id)));
}
