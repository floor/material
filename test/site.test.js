import {test,expect} from 'bun:test';
import {serve} from '../src/serve.js';
test('static page retains all nine destinations and relative assets under /material/',async()=>{
 const html=await Bun.file('index.html').text();
 expect((html.match(/class="component-card"/g)||[]).length).toBe(9);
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

const url = 'https://floor.github.io/material/';
const title = 'material — Material Design 3 Expressive for the web';
const image = 'https://md3.io/og-image.png';

test('page metadata identifies the project and its social preview', async () => {
 const html = await Bun.file('index.html').text();
 const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1];
 expect(head).toBeDefined();
 const meta = (attribute, key) => {
  const values = [...head.matchAll(/<meta (name|property)="([^"]+)" content="([^"]*)">/g)]
    .filter(match => match[1] === attribute && match[2] === key);
  expect(values).toHaveLength(1);
  return values[0][3];
 };
 expect(head.match(/<title>([^<]+)<\/title>/)?.[1]).toBe(title);
 expect(meta('property', 'og:title')).toBe(title);
 expect(meta('name', 'twitter:title')).toBe(title);
 const description = meta('name', 'description');
 expect(description.length).toBeGreaterThanOrEqual(145);
 expect(description.length).toBeLessThanOrEqual(158);
 for (const phrase of ['web components', 'Material Design 3 Expressive', 'every stack', 'small and fast']) {
  expect(description.toLowerCase()).toContain(phrase.toLowerCase());
 }
 expect(meta('property', 'og:description')).toBe(description);
 expect(meta('name', 'twitter:description')).toBe(description);
 expect(head).toContain(`<link rel="canonical" href="${url}">`);
 expect(meta('property', 'og:url')).toBe(url);
 expect(meta('property', 'og:image')).toBe(image);
 expect(meta('property', 'og:image:width')).toBe('1200');
 expect(meta('property', 'og:image:height')).toBe('630');
 const alt = meta('property', 'og:image:alt');
 expect(alt.trim()).not.toBe('');
 expect(meta('name', 'twitter:image')).toBe(image);
 expect(meta('name', 'twitter:image:alt')).toBe(alt);
 const data = head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
 expect(JSON.parse(data)).toEqual({
  '@context': 'https://schema.org',
  '@type': 'SoftwareSourceCode',
  name: 'material',
  description,
  url,
  codeRepository: 'https://github.com/floor/material',
  license: 'MIT',
  programmingLanguage: 'TypeScript',
 });
});

test('landing page has one main heading, image alternatives and a docs link', async () => {
 const html = await Bun.file('index.html').text();
 expect(html).toMatch(/<html lang="en">/);
 expect(html.match(/<h1(?:\s[^>]*)?>/gi)).toHaveLength(1);
 const images = html.match(/<img\b[^>]*>/gi);
 expect(images.length).toBeGreaterThan(0);
 for (const tag of images) expect(tag).toMatch(/\salt="[^"]*"/);
 expect(html).toMatch(/<a\b[^>]*href="https:\/\/md3\.io\/"[^>]*>Documentation on md3\.io<\/a>/);
});

test('crawler files advertise the GitHub Pages project URL', async () => {
 const robots = `User-agent: *\nAllow: /\nSitemap: ${url}sitemap.xml\n`;
 const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${url}</loc></url>\n</urlset>\n`;
 expect(await Bun.file('robots.txt').text()).toBe(robots);
 expect(await Bun.file('sitemap.xml').text()).toBe(sitemap);
 const server = serve(0);
 try {
  expect(await (await fetch(new URL('/robots.txt', server.url))).text()).toBe(robots);
  expect(await (await fetch(new URL('/material/robots.txt', server.url))).text()).toBe(robots);
  expect(await (await fetch(new URL('/material/sitemap.xml', server.url))).text()).toBe(sitemap);
 } finally {
  server.stop(true);
 }
});
