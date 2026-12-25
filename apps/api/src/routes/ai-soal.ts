import * as ai from '../../../../packages/modules/src/tryout-ai.js';
import { infoKredit } from '../../../../packages/modules/src/kredit.js';
import type { AksesKunci } from '../../../../packages/modules/src/ai.js';
import type { Api } from '../server.js';

/**
 * AI drafts for tryout questions. `penulis` null = our AI is not configured: without an own key (`akses`, ai.ts) every POST answers 503 AI_TIDAK_TERSEDIA.
 * `berbayar` (BILLING_ENABLED): the monthly free allowance and credits apply (402 KREDIT_HABIS).
 */
export function registerAiSoalRoutes(api:Api,penulis:ai.PenulisSoal|null,berbayar:boolean,akses:AksesKunci) {
  const {app}=api;
  app.get('/api/ai-soal',async request=>ai.statusAi(api.ctx(request),penulis,berbayar));
  app.post('/api/ai-soal/buat',async request=>ai.buatSoal(api.ctx(request),penulis,ai.buatInput.parse(request.body),berbayar,akses));
  app.post('/api/ai-soal/rapikan',async request=>ai.rapikanSoal(api.ctx(request),penulis,ai.rapikanInput.parse(request.body),berbayar,akses));
  app.post('/api/ai-soal/pembahasan',async request=>ai.buatPembahasan(api.ctx(request),penulis,ai.pembahasanInput.parse(request.body),berbayar,akses));
  // Credit state for the owner and admins (tutors 403). Answers with billing off too (berbayar:false).
  app.get('/api/kredit',async request=>infoKredit(api.ctx(request),berbayar));
}
