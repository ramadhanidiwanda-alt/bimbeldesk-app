import { ambilProfil,simpanProfil,simpanProfilSchema,lewatiProfil,ubahIzinMarketing,ubahIzinSchema } from '../../../../packages/modules/src/profil-lembaga.js';
import type { Api } from '../server.js';

export function registerProfilLembagaRoutes(api:Api) {
  const {app}=api;
  app.get('/api/profil-lembaga',async request=>ambilProfil(api.ctx(request)));
  app.put('/api/profil-lembaga',async request=>simpanProfil(api.ctx(request),simpanProfilSchema.parse(request.body)));
  app.patch('/api/profil-lembaga/izin',async request=>ubahIzinMarketing(api.ctx(request),ubahIzinSchema.parse(request.body)));
  app.post('/api/profil-lembaga/lewati',async request=>lewatiProfil(api.ctx(request)));
}
