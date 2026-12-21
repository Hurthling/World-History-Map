// sub-ru.mjs — Russia and the Caucasus on map 5000: subregion (constant grid «Россия и Кавказ-1 … 20», drawn 18.12.2026)
// and part-of-world test. Helper, not part of site. Borders inside Russia are approximate (lon/lat rules, no oblast shapes);
// the words of each subregion (prompts-5000-ru.md) are what counts.
import fs from 'node:fs'; import * as d3 from 'd3-geo'; import * as topo from 'topojson-client';
import { fileURLToPath } from 'node:url'; const R = fileURLToPath(new URL('../../', import.meta.url));
const w = JSON.parse(fs.readFileSync(R+'node_modules/world-atlas/countries-50m.json','utf8'));
const countries = topo.feature(w, w.objects.countries).features;
const bounds = countries.map(c=>d3.geoBounds(c));
const inBox = (b,[lon,lat]) => lat>=b[0][1]-1e-9 && lat<=b[1][1]+1e-9 && (b[0][0]<=b[1][0] ? lon>=b[0][0]-1e-9 && lon<=b[1][0]+1e-9 : lon>=b[0][0]-1e-9 || lon<=b[1][0]+1e-9);
export const country = p => countries.find((c,i)=>inBox(bounds[i],p) && d3.geoContains(c,p))?.properties.name ?? '';
const CAU = ['Georgia','Armenia','Azerbaijan'];
// Crimea: world-atlas draws it in Russia; on our maps it is Europe (owner 06.11)
const crimea = ([lon,lat]) => lon>32.3 && lon<36.55 && lat>44.3 && lat<46.25;
// Kaliningrad oblast: Europe on maps 5000 and later (owner 18.12, С-33)
const kaliningrad = ([lon,lat]) => lon<23.5 && lat>54 && lat<55.5;
export function part(p){ const c=country(p), [lon,lat]=p;
  if (CAU.includes(c)) return 'Россия и Кавказ';
  if (c==='Russia') return crimea(p) || kaliningrad(p) ? 'Европа' : 'Россия и Кавказ';
  if (c) return 'другое';
  // sea, lakes, coasts not in any country: Russian seas and the Caspian / Black Sea coasts
  if (lon>130 && lat>42 || lon<-168 && lat>60 || lat>66 && lon>30) return 'Россия и Кавказ';
  if (lon>46.5 && lon<50.5 && lat>38.5 && lat<46.5) return 'Россия и Кавказ';   // western Caspian coast (Dagestan, Azerbaijan)
  if (lon>36.6 && lon<42 && lat>41.4 && lat<45.4) return 'Россия и Кавказ';     // eastern Black Sea coast
  return 'другое'; }
export const NAMES={1:'Северо-Запад',2:'Европейский Север',3:'Центр',4:'Дон',5:'Среднее Поволжье',6:'Прикамье',
  7:'Нижнее Поволжье',8:'Урал',9:'Северный Кавказ',10:'Закавказье',11:'Юг Западной Сибири',12:'Север Западной Сибири',
  13:'Алтай',14:'Енисей',15:'Прибайкалье',16:'Забайкалье',17:'Якутия',18:'Северо-Восток',19:'Приамурье',20:'Приморье'};
// Ural watershed (approx.): west of it — European Russia
const ural = lat => lat<61.5 ? 59.3 : lat<64.5 ? 60.5 : lat<66.5 ? 62.5 : 65.5;
// axis of Lake Baikal (piecewise): west shore and Olkhon — 15, east shore — 16
const BK=[[51.0,103.0],[51.7,105.0],[52.5,106.6],[53.2,108.2],[54.5,109.2],[55.8,109.6],[60,110]];
const baikal = lat => { if (lat<=BK[0][0]) return BK[0][1]; for (let i=1;i<BK.length;i++) if (lat<=BK[i][0]) { const [a,x]=BK[i-1],[b,y]=BK[i]; return x+(y-x)*(lat-a)/(b-a); } return 110; };
export function sub(p){ const [lon0,lat]=p; const lon = lon0<0 ? lon0+360 : lon0;
  if (part(p)!=='Россия и Кавказ') return 0;
  const c=country(p);
  if (CAU.includes(c) || (!c && lat<41.9)) return 10;
  // --- European Russia and the Caucasus (west of the Urals; south — west of the Kazakh border)
  const europe = lon < ural(lat) && !(lat<56.1 && lon>=53.3) && !(lat<54.5 && lon>=52.5);
  if (europe) {
    if (lat<44.9 || (lon>36.5 && lat>43.3 && (lon<39.5 && lat<46.9 || lon<41.0 && lat<46.3)) || (lat<45.95 && lon<44.0 && lon>40.5) || (lon>46 && lat<45.4)) return 9;
    if (lat>=66 && lon<41.5) return 1;                        // Kola
    if (lon<37.5 && lat>=58.6) return 1;                      // Karelia, Leningrad
    if (lon<36.2 && lat>=56.9) return 1;                      // Novgorod, Pskov (north)
    if (lat>=61 || (lat>=58.6 && lon<47.5)) return 2;         // Arkhangelsk, Komi, Vologda, Novaya Zemlya
    if (lat>=56.2 && lon>=46) return 6;                       // Kirov, Udmurtia, Perm
    if (lon<43.5 && lat<51.5 && lat>=44.9) return 4;          // Lower and Middle Don, Rostov
    if (lon<43.5 && (lat<53.0 && lon>=35.0 || lat<53.8 && lon>=38.0)) return 4; // Voronezh, Lipetsk, Tambov, Kursk, Belgorod
    if (lat<51.5) return 7;                                   // Volgograd, Astrakhan, Kalmykia, south Saratov
    if (lon>=43.5 && !(lon<46 && lat>54.5)) return 5;         // Penza, Mordovia, Chuvashia, Tatarstan, Samara, Ulyanovsk, Mari
    return 3; }
  // --- the Urals and Zauralye (east slope; Bashkortostan, Orenburg)
  if ((lon<62 && lat<62) || (lon<68 && lat<59.3 && !(lon>=64 && lat>=59.0))) return 8;
  // --- Siberia and the Far East
  if (lon<85.5 && (lon<75 ? lat>=59.3 : lat>=60.8)) return 12;
  if (lon<89.5 && lon>=83 && (lat<56.0 || (lon>86.5 && lat<56.9))) return 13;
  if (lon<85.5 || (lon<88.5 && lat<60.8)) return 11;
  if (lon<99 && lat<57.3 && !(lon<89.5 && lat<52.2)) return 14;   // Tuva, Khakassia, south Krasnoyarsk (Altai Rep. east edge — 13)
  if (lon<89.5 && lat<52.2) return 13;
  if (lon<93.5 && lat<60.5) return 14;                       // Middle Yenisei to the Angara mouth
  if (lon<120.5 && lat<58.0) return lon<baikal(lat) || lon<99 ? 15 : 16;   // with the Upper Lena to Kirensk
  if (lon<101 && lat<59.5) return 15;                        // lower Angara
  if (lon<120.5 && lat<58.3 && lon>=baikal(lat)) return 16;
  // Far East
  if (lon>=145.3 && lat<50.85 && lon<157) return 20;         // Kuril islands
  if (lon>=141.5 && lon<145.3 && lat>=45.8 && lat<54.5) return 19;   // Sakhalin (with Moneron)
  if (lat<46.6 || (lat<48.3 && lon>=137 && lon<140.5)) return 20;   // Primorye
  if ((lon>=155 && lat>=50.85) || (lon>=150 && lat>=58) || (lon>=140 && lat>=58.5 && lat<61.5) || lon>=180) return 18;   // Kolyma, Okhotsk coast, Chukotka, Kamchatka
  if (lon>=120.5 && (lat<56.5 || (lon>=134 && lat<59.8 && lon<146))) return 19;
  return 17; }
