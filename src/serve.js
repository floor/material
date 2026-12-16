import { resolve, extname } from 'node:path';
const root = resolve('.');
export const serve = (port = Number(process.env.PORT ?? 4173)) => Bun.serve({
  hostname: '127.0.0.1', port,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    // Exercise the same /material/ base path used by GitHub Pages.
    if (path === '/') return Response.redirect(new URL('/material/',req.url));
    if (path === '/robots.txt') return new Response(Bun.file(resolve(root, 'robots.txt')));
    if (!path.startsWith('/material/')) return new Response('Not found',{status:404});
    const relative = path.slice('/material/'.length) || 'index.html';
    if (!['index.html', 'robots.txt', 'sitemap.xml'].includes(relative) && !relative.startsWith('assets/')) return new Response('Not found',{status:404});
    const file = resolve(root,relative);
    if (!file.startsWith(root+'/')) return new Response('Not found',{status:404});
    const f=Bun.file(file); return await f.exists()?new Response(f):new Response('Not found',{status:404});
  }
});
if (import.meta.main) { const server=serve(); console.log(`Static preview: ${server.url}material/`); }
