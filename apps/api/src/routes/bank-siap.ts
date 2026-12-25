import type { FastifyRequest } from 'fastify';
import * as siap from '../../../../packages/modules/src/bank-siap.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

/** Ready-made question bank: browse the starter questions, copy them into the bank or into a tryout. */
export function registerBankSiapRoutes(api:Api) {
  const {app}=api;
  const ctx=(r:FastifyRequest)=>api.ctx(r);
  app.get('/api/bank-siap',async r=>siap.daftarSiap(ctx(r)));
  app.post('/api/bank-siap/salin',async r=>siap.salinSiap(ctx(r),siap.salinSiapInput.parse(r.body)));
  app.post<IdParams>('/api/tryout/:id/ambil-siap',async r=>siap.ambilSiap(ctx(r),uuid(r.params.id),siap.ambilSiapInput.parse(r.body)));
}
