import * as logo from '../../../../packages/modules/src/logo.js';
import type { Api } from '../server.js';

/** The institution's own logo (a Pro extra, logo.ts). Parents load it through their link, see publik.ts. */
export function registerLogoRoutes(api:Api) {
  const {app,opts}=api;
  const opsi={berbayar:opts.berbayar===true};
  app.get('/api/logo/info',async request=>logo.infoLogo(api.ctx(request),opsi));
  app.post('/api/logo',{bodyLimit:1024*1024},async request=>logo.unggahLogo(api.ctx(request),logo.logoInput.parse(request.body),opsi));
  app.delete('/api/logo',async request=>logo.hapusLogo(api.ctx(request)));
  app.get('/api/logo',async(request,reply)=>{
    const g=await logo.ambilLogo(api.ctx(request));
    // No logo: an empty answer rather than 404 (this route takes no id; the web only asks when there is one).
    if(!g)return reply.code(204).header('Cache-Control','no-store').send();
    // Requested as /api/logo?v=<version>: a new upload changes the URL, so the browser may keep this one.
    reply.header('Content-Type',g.mime).header('Cache-Control','private, max-age=31536000, immutable').header('X-Content-Type-Options','nosniff')
      .header('Content-Disposition','inline').header('Content-Security-Policy',"default-src 'none'; img-src 'self' data:; sandbox");
    return reply.send(g.isi);
  });
}
