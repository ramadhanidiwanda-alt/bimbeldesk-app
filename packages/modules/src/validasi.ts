import { z } from 'zod';
import { tanggalSah } from '../../shared/src/time.js';

/** A valid calendar date (not just matching the pattern): 2026-13-45 is rejected as 400, not 500. */
export const tanggalZ=z.string().refine(tanggalSah,{message:'TANGGAL_TIDAK_SAH'});
