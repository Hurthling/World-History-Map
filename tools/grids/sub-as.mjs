// sub-as.mjs — Asia subregion (constant grid Азия-1 … 14) and part-of-world test for map 5000. Helper, not part of site.
import fs from 'node:fs'; import * as d3 from 'd3-geo'; import * as topo from 'topojson-client';
import { fileURLToPath } from 'node:url'; const R = fileURLToPath(new URL('../../', import.meta.url));
const w = JSON.parse(fs.readFileSync(R+'node_modules/world-atlas/countries-50m.json','utf8'));
const countries = topo.feature(w, w.objects.countries).features;
// 13.12 (С-25 п. 1): bounding-box prefilter — same answer as countries.find(geoContains), ≈ 50× faster
const bounds = countries.map(c=>d3.geoBounds(c));
const inBox = (b,[lon,lat]) => lat>=b[0][1]-1e-9 && lat<=b[1][1]+1e-9 && (b[0][0]<=b[1][0] ? lon>=b[0][0]-1e-9 && lon<=b[1][0]+1e-9 : lon>=b[0][0]-1e-9 || lon<=b[1][0]+1e-9);
export const country = p => countries.find((c,i)=>inBox(bounds[i],p) && d3.geoContains(c,p))?.properties.name ?? '';
const ASIA_TO_OC = new Set(['Indonesia','Philippines','Brunei','Timor-Leste','Papua New Guinea']);
export function part(p){ const c=country(p), [lon,lat]=p;
  if (c==='Russia'||['Georgia','Armenia','Azerbaijan'].includes(c)) return 'Россия и Кавказ';
  if (c==='Malaysia') return lon>109 ? 'Австралия и Океания' : 'Азия';
  if (ASIA_TO_OC.has(c)) return 'Австралия и Океания';
  if (lon<-30) return 'Америка';
  if (lon>110 && lat< -9 || lon>140 && lat<0 || lon>160 || lon< -140) return 'Австралия и Океания';
  if (c==='Egypt') return lon>32.3 && lat>27.7 ? 'Азия' : 'Африка';
  // 11.12 (chat 3): the Arabian peninsula is Asia whatever the box rule below says (Jubbah, Jebel Oraf were 'Africa')
  if (['Saudi Arabia','Yemen','Oman','United Arab Emirates','Qatar','Bahrain','Kuwait','Jordan','Israel','Palestine'].includes(c)) return 'Азия';
  // 25.12 (С-44): Turkey before the box rule too (Öküzini, Karain were 'Africa'); Thrace line = sub-eu.mjs, the Troad is Asia
  if (c==='Turkey') return (lat>40.9 && lon<29.1) || (lat>40.05 && lon<27.4 && lat>40.02+(lon-26.15)*0.62) ? 'Европа' : 'Азия';
  if (lat<37.5 && lon<52 && !(lon>32 && lat>29.5) && !(lon>34 && lat>12 && lon>43)) return 'Африка';
  if (lon< 40 && lat>35.5 && !['Turkey','Cyprus','N. Cyprus','Syria','Lebanon','Israel','Iraq','Iran'].includes(c)) return 'Европа';
  if (c==='Ukraine'||c==='Moldova'||c==='Belarus') return 'Европа';
  if (!c && lat>42 && lon>130) return 'Россия и Кавказ';
  if (!c && ((lon>=116.5 && lat<=20.5 && lat>=-12) || (lon>=105 && lat<=-1))) return 'Австралия и Океания';
  return 'Азия'; }
export const NAMES={1:'Левант',2:'Месопотамия',3:'Анатолия',4:'Иран',5:'Аравия',6:'Средняя Азия',7:'Инд',8:'Индостан',9:'Монголия',10:'Хуанхэ',11:'Янцзы',12:'Тибет',13:'Корея-Япония',14:'Индокитай'};
export function sub(p){ const c=country(p), [lon,lat]=p;
  if (['Israel','Palestine','Jordan','Lebanon','Cyprus','N. Cyprus','Egypt'].includes(c)) return 1;
  if (c==='Syria') return lon<38 ? 1 : 2;
  if (c==='Turkey') { if (lon>33.5 && lon<36.6 && lat<37.4) return 1; if (lon>=36.6 && lat<38.7 && lon<43.6) return 2; return 3; }
  if (c==='Iraq') return 2; if (c==='Iran') return 4;
  if (['Saudi Arabia','Kuwait','Bahrain','Qatar','United Arab Emirates','Oman','Yemen'].includes(c)) return 5;
  if (['Turkmenistan','Uzbekistan','Tajikistan','Kyrgyzstan','Kazakhstan'].includes(c)) return 6;
  if (c==='Afghanistan'||c==='Pakistan') return 7;
  if (c==='India') { if (lon>92 && lat<15) return 14; if (lat>32.3 && lon>=76) return 12; if (lat>32.5) return 7; if (lat>27 && lon>88 && lon<89) return 12; if (lon<74 && lat>20 && lat<30.6) return 7; return 8; }
  if (c==='Nepal') return lat<27.6 ? 8 : 12; if (c==='Bhutan') return 12;
  if (['Bangladesh','Sri Lanka','Maldives'].includes(c)) return 8;
  if (c==='Mongolia') return 9;
  if (c==='China') { if (lon<96 && lat>35.7) return 6; if (lat<20.5 && lon>108) return 11;
    if (lat>=41.5 || (lon>=118 && lat>=39)) return 9;
    if (lon<97.5 && lat<36.5) return 12; if (lon<103 && lat>=29 && lat<39) return (lon>=100.5 && lat>=34.5) || (lat>=36) ? (lon<101 ? 12 : 10) : 12;
    if (lat>=32.5) return 10; return 11; }
  if (c==='Taiwan') return lon<119.6 ? 11 : 14;
  if (['North Korea','South Korea','Japan'].includes(c)) return 13;
  if (['Myanmar','Thailand','Laos','Cambodia','Vietnam','Malaysia','Singapore'].includes(c)) return 14;
  // sea / unknown: nearest by box
  if (lon>122 && lat>24) return 13; if (lon>119 && lat<26 && lat>21) return 14; if (lon<56 && lat<30 && lon>34) return 5;
  if (lon>51 && lon<60.5 && lat<27 && lat>12) return 5;
  if (lon>=95 && lat<24) return 14; if (lon>100 && lat<33) return 11; if (lon>=32 && lon<36.5 && lat<37) return 1;
  return 0; }
