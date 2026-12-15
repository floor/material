import {test,expect} from 'bun:test';
import {serve} from '../src/serve.js';
test('static page retains all nine destinations and relative assets under /material/',async()=>{
 const html=await Bun.file('index.html').text();
 expect((html.match(/class="component-card"/g)||[]).length).toBe(9);
 expect(html).toContain('<link rel="canonical" href="https://md3.io/">');
 expect(html).toContain('npm i material');
 expect(html).not.toContain('2026-12-15');
 expect(html).toContain('date-format="MM/DD/YYYY"');
 expect(html).not.toMatch(/(?:src|href)="http:\/\//);
 const assets=[...html.matchAll(/(?:src|href)="((?:\.\/)?assets\/[^"#]+)"/g)].map(m=>m[1]);
 for(const a of assets)expect(await Bun.file(a).exists()).toBe(true);
 const server=serve(0);
 try{
  expect((await fetch(new URL('/material/',server.url))).status).toBe(200);
  for(const a of assets)expect((await fetch(new URL(a,new URL('/material/',server.url)))).status).toBe(200);
  expect((await fetch(new URL('/material/package.json',server.url))).status).toBe(404);
 }finally{server.stop(true)}
});
