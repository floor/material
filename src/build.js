import { renderElement } from 'material/ssr';
import { mkdir, copyFile } from 'node:fs/promises';
import { join } from 'node:path';

const pkg = await Bun.file('node_modules/material/package.json').json();
if (pkg.version !== '3.19.0') throw new Error('Build requires material 3.19.0');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = path => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`;
const add = icon('M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z');
const star = icon('m12 17.27-6.18 3.73L7.46 14 2 9.27l7.19-.61L12 2l2.81 6.66 7.19.61L16.54 14l1.64 7z');
const check = icon('m9 16.17-4.17-4.17-1.42 1.41L9 19 21 7l-1.41-1.41z');
const edit = icon('M3 17.25V21h3.75L17.81 9.94l-3.75-3.75zM20.71 7.04a.996.996 0 0 0 0-1.41l-2.34-2.34a.996.996 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z');
const m = (name, attrs={}, content='') => `<m-${name}${Object.entries(attrs).map(([k,v])=>v===false?'':v===true?` ${k}`:` ${k}="${esc(v)}"`).join('')}>${content}</m-${name}>`;
// Titles and summaries from md3.io's own catalog, not a copy of its documentation.
const cards = [
 ['button-group','Button groups','Related actions. Shared shapes. Flexible selection.', m('button-group',{kind:'connected',variant:'tonal',selection:'single',size:'m',value:'8', 'aria-label':'Cup size'}, ['4','8','12'].map(v=>m('button-group-item',{value:v,selected:v==='8','selected-icon':check},`${v} oz`)).join(''))],
 ['split-button','Split buttons','One primary action, with more options close by.',m('split-button',{label:'Save',size:'m',icon:edit,'trailing-label':'More save options'},m('menu-item',{},'Save a copy')+m('menu-item',{},'Download'))],
 ['fab-menu','FAB menu','Two to six related actions, opened from a FAB.',m('fab-menu',{open:true,icon:add,'aria-label':'Create',presentation:'list'},['Playlist','Collection'].map((v,i)=>m('fab-menu-item',{value:String(i),icon:star},v)).join(''))],
 ['loading-indicator','Loading indicator','An expressive shape for short waits.',m('loading-indicator',{size:64,'aria-label':'Loading content'})+m('loading-indicator',{size:64,contained:true,'aria-label':'Loading content'})],
 ['toolbar','Toolbars','Docked or floating actions, standard or vibrant.',m('toolbar',{variant:'floating',color:'vibrant','aria-label':'Document tools'},m('icon-button',{icon:edit,'aria-label':'Edit'})+m('icon-button',{icon:star,'aria-label':'Favorite',toggle:true})+m('icon-button',{icon:add,'aria-label':'Add'}))],
 ['progress','Progress','Linear and circular progress, flat or wavy.',`<div class="demo-stack">${m('progress',{shape:'wavy',value:60,'aria-label':'Upload progress'})}${m('progress',{variant:'circular',shape:'wavy',indeterminate:true,'aria-label':'Loading files'})}</div>`],
 ['carousel','Carousel','Five ways to browse a visual collection.',m('carousel',{variant:'multi-browse','item-width':160,gap:8,'aria-label':'Color studies'},['dawn','garden','night'].map(v=>m('carousel-item',{src:`assets/${v}.svg`,alt:`${v[0].toUpperCase()+v.slice(1)} — an abstract landscape`,width:320,height:240,value:v})).join(''))],
 ['datepicker','Date pickers','Calendar and keyboard entry for dates and ranges.',m('datepicker',{label:'Choose a date','date-format':'MM/DD/YYYY'})],
 ['timepicker','Time pickers','Time entry on scroll fields, a dial or the keyboard.',m('button',{'data-open-time':true,variant:'tonal',size:'l'},'Choose time')+m('timepicker',{value:'09:30',title:'Select time','aria-label':'Select time'})],
];
const opts={styles:'link',cssBase:'./assets/material/'};
const cardHTML=cards.map(([slug,name,summary,demo])=>renderElement('m-card',{variant:'filled',class:'component-card'},`<div slot="media" class="demo">${demo}</div><a class="card-link" href="https://md3.io/components/${slug}/"><h3>${name}</h3><p>${summary}</p></a>`,opts)).join('\n');
const title = 'material — Material Design 3 Expressive for the web';
const description = 'Small and fast web components that bring Material Design 3 Expressive to every stack. Explore the component library, live examples, and documentation.';
const url = 'https://floor.github.io/material/';
const image = 'https://md3.io/og-image.png';
const imageAlt = 'material, the Material Design 3 component library for every framework.';
const structuredData = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareSourceCode',
  name: 'material',
  description,
  url,
  codeRepository: 'https://github.com/floor/material',
  license: 'MIT',
  programmingLanguage: 'TypeScript',
};
const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(imageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${esc(imageAlt)}">
<script type="application/ld+json">${JSON.stringify(structuredData)}</script>
<link rel="icon" href="assets/gem.svg" type="image/svg+xml"><link rel="stylesheet" href="assets/material/base-lite.css"><link rel="stylesheet" href="assets/material/button.css"><link rel="stylesheet" href="assets/site.css"><script type="module" src="assets/site.js"></script>
</head><body><a class="skip" href="#expressive">Skip to components</a><div class="wrap">
<header class="masthead"><a class="brand" href="https://md3.io/"><img src="assets/gem.svg" alt="" width="40" height="40">material</a><span class="version">3.19.0 · MIT licensed</span></header>
<main><section class="hero" aria-labelledby="page-title"><div><span class="eyebrow">THE MATERIAL COMPONENT LIBRARY</span><h1 id="page-title">Material Design.<br><span>Made for the web.</span></h1><p class="tagline">${esc(description)}</p><nav class="links" aria-label="Explore material"><a class="mtrl-button mtrl-button--filled mtrl-button--m mtrl-button--round" href="https://md3.io/"><span class="mtrl-button__text">Explore md3.io ↗</span></a><a class="mtrl-button mtrl-button--outlined mtrl-button--m mtrl-button--round" href="https://github.com/floor/material"><span class="mtrl-button__text">GitHub ↗</span></a></nav></div><div class="install"><img class="gem" src="assets/gem.svg" alt="" width="80" height="80"><p>Start building</p><pre><code>npm i material</code></pre></div></section>
<section id="expressive" aria-labelledby="expressive-title"><div class="section-head"><div><span class="eyebrow">EXPRESSIVE</span><h2 id="expressive-title">Material 3 Expressive,<br>built for the web.</h2></div></div><div class="grid">${cardHTML}</div></section></main>
<footer><p>material 3.19.0 · MIT licensed</p><p><a href="https://md3.io/">Documentation on md3.io</a> · <a href="https://github.com/floor/material">Source on GitHub</a></p></footer></div></body></html>`;
await mkdir('assets/material',{recursive:true});
await Bun.write('index.html',html);
await Bun.write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${url}sitemap.xml\n`);
await Bun.write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${url}</loc></url>
</urlset>
`);
// Linked DSD styles are copied verbatim; nothing else from the package is vendored.
const styles=new Set(['base-lite.css','button.css',...Array.from(html.matchAll(/href="\.\/assets\/material\/([^"?]+)"/g),m=>m[1])]);
for(const style of styles){await mkdir(join('assets/material',style,'..'),{recursive:true});const source=style==='base-lite.css'||style==='button.css'?`node_modules/material/dist/styles/${style}`:`node_modules/material/dist/elements/css/${style}`;await copyFile(source,join('assets/material',style));}
await copyFile('node_modules/material/LICENSE','assets/material/LICENSE');
await copyFile('src/site.css','assets/site.css');
const bundle=await Bun.build({entrypoints:['src/client.js'],target:'browser',format:'esm',minify:true,outdir:'assets',naming:'site.js'});if(!bundle.success)throw new Error(JSON.stringify(bundle.logs));
console.log(`Built index.html, ${styles.size} package styles, and the selective material bundle (${bundle.outputs[0].size} bytes).`);
