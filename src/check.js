import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { serve } from './serve.js';
const server=serve(0), browser=await chromium.launch();
const errors=[];const results=[];
await mkdir('captures',{recursive:true});
try {
 for(const width of [390,1280])for(const colorScheme of ['light','dark']){
  const context=await browser.newContext({viewport:{width,height:900},colorScheme,reducedMotion:'reduce'});
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`);});
  await page.goto(new URL('/material/',server.url).href);
  await page.waitForFunction(()=>customElements.get('m-timepicker')&&document.querySelector('m-card')?.shadowRoot?.querySelector('[part="card"]'));
  await page.waitForTimeout(1200);
  assert.equal(await page.locator('m-card').count(),9);
  assert.equal(await page.locator('m-datepicker input').inputValue(),'','date demo starts empty');
  assert(await page.locator('.links .mtrl-button--filled').evaluate(el=>{const sample=document.createElement('span');sample.style.color='var(--mtrl-sys-color-on-primary)';document.body.append(sample);const expected=getComputedStyle(sample).color;sample.remove();return getComputedStyle(el).color===expected;}),'filled hero link keeps material on-primary text');
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://floor.github.io/material/');
  assert.equal(await page.title(),'material — Material Design 3 Expressive for the web');
  assert(await page.getByRole('link',{name:'Documentation on md3.io'}).isVisible());
  assert.equal(await page.getByRole('heading',{level:1}).count(),1);
  assert.equal(await page.locator('img:not([alt])').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page must not overflow');
  for(const card of await page.locator('m-card').all()){
   assert(await card.locator('a.card-link').getAttribute('href'));
   const demo=card.locator('.demo');const box=await demo.boundingBox();assert(box&&box.width>0&&box.height>0);
   // Every card contains an upgraded real component, not a painted replacement.
   assert(await demo.evaluate(el=>[...el.querySelectorAll('*')].some(x=>x.localName.startsWith('m-')&&x.shadowRoot)));
  }
  const fabStage=await page.locator('.demo').filter({has:page.locator('m-fab-menu')}).boundingBox();
  for(const name of ['Playlist','Collection']){const b=await page.locator('m-fab-menu').getByRole('menuitem',{name,exact:true}).boundingBox();assert(b&&b.y>=fabStage.y&&b.y+b.height<=fabStage.y+fabStage.height,'FAB actions must fit in their demo');}
  await page.screenshot({path:`captures/home-${width}-${colorScheme}.png`,fullPage:true});
  if(process.env.CAPTURE_EXPORT==='1'){const name=`home-${width}-${colorScheme}.png`;console.log('CAPTURE '+name+' '+Buffer.from(await Bun.file(`captures/${name}`).arrayBuffer()).toString('base64'));}
  const group=page.locator('m-button-group');await group.scrollIntoViewIfNeeded();
  await group.getByRole('button',{name:'12 oz'}).click();assert.equal(await group.evaluate(el=>el.value),'12');
  await page.locator('[data-open-time]').click();await page.waitForTimeout(1000);
  assert(await page.getByRole('dialog').isVisible(),'time picker opens');await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
  const date=page.locator('m-datepicker');await date.scrollIntoViewIfNeeded();await date.getByRole('button').click();await page.waitForTimeout(1000);
  assert(await page.getByRole('dialog').isVisible(),'date picker opens');await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.goto(new URL('/material/',server.url).href);await page.keyboard.press('Tab');assert.equal(await page.locator(':focus').textContent(),'Skip to components');
  results.push(`${width}px ${colorScheme}: 9 live cards, no horizontal overflow, group selection and pickers work, skip link reachable`);
  await context.close();
 }
 assert.deepEqual(errors,[],'no browser errors');
 console.log(results.join('\n'));console.log('Browser checks: 4/4 layouts passed; no console, page, or asset errors.');

} finally { await browser.close();server.stop(true); }
