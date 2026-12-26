// sub-eu.mjs — Europe: subregion (constant grid «Европа-1 … 23», drawn 25.12.2026) and part-of-world test, maps 5000 and later.
// Helper, not part of site. Borders inside countries are approximate (lon/lat rules); the words of each subregion
// (Claude outputs/eu-5000/prompts-5000-eu.md) are what counts. Complements sub-ru.mjs and sub-as.mjs.
import fs from 'node:fs'; import * as d3 from 'd3-geo'; import * as topo from 'topojson-client';
import { fileURLToPath } from 'node:url'; const R = fileURLToPath(new URL('../../', import.meta.url));
const w = JSON.parse(fs.readFileSync(R+'node_modules/world-atlas/countries-50m.json','utf8'));
const countries = topo.feature(w, w.objects.countries).features;
const bounds = countries.map(c=>d3.geoBounds(c));
const inBox = (b,[lon,lat],m=1e-9) => lat>=b[0][1]-m && lat<=b[1][1]+m && (b[0][0]<=b[1][0] ? lon>=b[0][0]-m && lon<=b[1][0]+m : lon>=b[0][0]-m || lon<=b[1][0]+m);
export const country = p => countries.find((c,i)=>inBox(bounds[i],p) && d3.geoContains(c,p))?.properties.name ?? '';
// coast points that the coarse outline leaves in the sea: the nearest country within 60 km
const rings = countries.map(c=>(c.geometry.type==='Polygon'?[c.geometry.coordinates]:c.geometry.coordinates).map(q=>q[0]));
function near(p){ const c=country(p); if (c) return c; let best=60, bn=''; const k=Math.cos(p[1]*Math.PI/180);
  countries.forEach((f,i)=>{ if (!inBox(bounds[i],p,1.2)) return; for (const r of rings[i]) for (let j=1;j<r.length;j++) {
    const ax=(r[j-1][0]-p[0])*k*111.3, ay=(r[j-1][1]-p[1])*111.3, bx=(r[j][0]-p[0])*k*111.3, by=(r[j][1]-p[1])*111.3;
    if (Math.abs(ax)>200||Math.abs(ay)>200) continue; const dx=bx-ax, dy=by-ay, L=dx*dx+dy*dy; const t=L?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/L)):0;
    const d=Math.hypot(ax+t*dx,ay+t*dy); if (d<best){best=d;bn=f.properties.name;} } });
  return bn; }
const crimea = ([lon,lat]) => lon>32.3 && lon<36.65 && lat>44.3 && lat<46.25;       // drawn in Russia in world-atlas; Europe on our maps (owner 06.11)
const kaliningrad = ([lon,lat]) => lon<23.5 && lat>54 && lat<55.5;                   // Europe on 5000 and later (С-33)
// European Turkey: Eastern Thrace, Istanbul (both banks of the Bosporus), Gallipoli; the Troad is Asia (5000bc-221)
const thrace = ([lon,lat]) => (lat>40.9 && lon<29.1) || (lat>40.05 && lon<27.4 && lat>40.02+(lon-26.15)*0.62);
const ONE = { 'United Kingdom':1,'Ireland':1,'Isle of Man':1,'Faeroe Is.':1,'Iceland':1,'Norway':2,'Denmark':3,'Finland':4,'Åland':4,
  'Estonia':5,'Latvia':5,'Lithuania':5,'Belarus':5,'Poland':6,'Netherlands':7,'Belgium':7,'Luxembourg':7,'Jersey':9,'Guernsey':9,'Monaco':10,
  'Switzerland':11,'Liechtenstein':11,'San Marino':12,'Vatican':12,'Malta':12,'Portugal':13,'Gibraltar':14,'Andorra':14,
  'Czechia':15,'Slovakia':15,'Austria':15,'Hungary':16,'Slovenia':17,'Croatia':17,'Bosnia and Herz.':17,'Montenegro':17,'Albania':17,
  'Serbia':18,'Kosovo':18,'Macedonia':18,'North Macedonia':18,'Bulgaria':19,'Greece':20,'Moldova':21 };
const SPLIT = ['Sweden','Germany','France','Italy','Spain','Romania','Ukraine'];
export function part(p){ const [lon,lat]=p; if (lon<-32 || lon>41 || lat<34 || lat>82) return 'другое'; const c=near(p);
  if (c==='Russia') return crimea(p)||kaliningrad(p) ? 'Европа' : 'другое';
  if (c==='Turkey') return thrace(p) ? 'Европа' : 'другое';
  if ((c==='Spain'||c==='Portugal') && lat<36 && !(c==='Spain' && lon>-6.2 && lat>35.98)) return 'другое';   // Canaries, Madeira, Ceuta, Melilla — Africa
  return ONE[c] || SPLIT.includes(c) ? 'Европа' : 'другое'; }
export const NAMES={1:'Британские острова',2:'Норвегия и север Швеции',3:'Юг Скандинавии',4:'Финляндия',5:'Прибалтика и Беларусь',6:'Польша',
  7:'Низовья Рейна',8:'Германия',9:'Север Франции',10:'Юг Франции',11:'Север Италии и Швейцария',12:'Юг Италии и острова',13:'Запад Иберии',
  14:'Восток Иберии',15:'Чехия, Словакия, Австрия',16:'Карпатская котловина',17:'Адриатика',18:'Центр Балкан',19:'Болгария и Фракия',20:'Греция',
  21:'Нижний Дунай и Молдавия',22:'Запад Украины',23:'Восток Украины и Крым'};
export function sub(p){ if (part(p)!=='Европа') return 0; const [lon,lat]=p, c=near(p);
  if (c==='Russia') return kaliningrad(p) ? 5 : 23;
  if (c==='Turkey') return 19;
  if (ONE[c]) return ONE[c];
  if (c==='Sweden') return lat>=61 ? 2 : 3;                                          // north of Gävle — Norrland
  if (c==='Germany') { if ((lat>=53.4 && lon>=9.4) || (lat>=53.95 && lon>=8.5)) return 3;   // Schleswig-Holstein, Hamburg, Mecklenburg — Ertebølle coast
    return lat>=52.0 && lon<11.0 ? 7 : 8; }                                          // Lower Saxony, Bremen — 7
  if (c==='France') { if (lon>8.3 && lat<43.2) return 12;                            // Corsica
    return lat>=46.2 || (lat>=45.3 && lon<0.3) ? 9 : 10; }
  if (c==='Italy') return lat>=44.0 || (lat>=43.7 && lon<10.0) ? 11 : 12;            // Liguria, Po plain, Alps — 11
  if (c==='Spain') { if (lat<38.1) return 14;                                        // Andalusia, Murcia
    return lon<-4.3 || (lat>42.9 && lon<-3.2) ? 13 : 14; }                           // Galicia, Asturias, Cantabria, León, Extremadura — 13
  if (c==='Romania') { if (lon<22.8 && lat<44.9) return 18;                          // Iron Gates, left bank
    if ((lat>45.55 && lon<25.75 && !(lat>47.3 && lon>25.0)) || (lon<22.6 && lat>=44.9)) return 16; return 21; }   // Transylvania, Banat, Crișana
  if (c==='Ukraine') { if (lon<24.6 && lat<49.05-(lon-22.3)*0.48) return 16;   // Transcarpathia
    return (lat<49.3 ? lon<31.8 : lon<30.0) ? 22 : 23; }                             // Dniester, Southern Bug, Volhynia — 22; Dnieper, Donets, Azov, Crimea — 23
  return 0; }
