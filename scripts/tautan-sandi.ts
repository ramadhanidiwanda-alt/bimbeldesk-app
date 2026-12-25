/*
 * A link to set a new password, for whoever runs the server, when email and WhatsApp are not set up:
 *
 *   docker compose exec api node_modules/.bin/tsx scripts/tautan-sandi.ts <email>
 *
 * The link works once, for one hour. Give it only to the owner of the account: it signs them in.
 * DATABASE_URL and PUBLIC_APP_URL come from the environment.
 */
import { createDb } from '../packages/database/src/client.js';
import { emailSchema } from '../packages/modules/src/auth.js';
import { tautanDariServer } from '../packages/modules/src/tautan-masuk.js';

const email=emailSchema.safeParse(process.argv[2]);
const {DATABASE_URL:url,PUBLIC_APP_URL:alamat}=process.env;
if(!email.success||!url||!alamat){console.error('Usage: tautan-sandi.ts <email> (needs DATABASE_URL and PUBLIC_APP_URL)');process.exit(2);}
const db=createDb(url);
try {
  const h=await tautanDariServer(db,email.data,new Date(),alamat);
  if(h)console.log(`${h.tautan}\nWorks once, until ${h.berlakuSampai.toISOString()}.`);
  else {console.error('No active account with that email.');process.exitCode=1;}
} finally {await db.end();}
