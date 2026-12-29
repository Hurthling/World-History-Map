// sub-af.mjs — Africa subregion (constant grid Африка-1 … 13, drawn for map 8000 / 6000) and part-of-world test. Helper, not part of site.
// Country rules are the ones of the 6000 preparation (Claude outputs/af-6000/sub.py); country lookup as in sub-as.mjs.
import fs from 'node:fs'; import * as d3 from 'd3-geo'; import * as topo from 'topojson-client';
import { fileURLToPath } from 'node:url'; const R = fileURLToPath(new URL('../../', import.meta.url));
const w = JSON.parse(fs.readFileSync(R+'node_modules/world-atlas/countries-50m.json','utf8'));
const countries = topo.feature(w, w.objects.countries).features;
const bounds = countries.map(c=>d3.geoBounds(c));
const inBox = (b,[lon,lat]) => lat>=b[0][1]-1e-9 && lat<=b[1][1]+1e-9 && (b[0][0]<=b[1][0] ? lon>=b[0][0]-1e-9 && lon<=b[1][0]+1e-9 : lon>=b[0][0]-1e-9 || lon<=b[1][0]+1e-9);
export const country = p => countries.find((c,i)=>inBox(bounds[i],p) && d3.geoContains(c,p))?.properties.name ?? '';
// points just off the coast get the country of a neighbour ≤ 0.25° away
const near = p => { let c=country(p); if (c) return c; for (const d of [0.1,0.25]) for (const [dx,dy] of [[d,0],[-d,0],[0,d],[0,-d],[d,d],[-d,-d],[d,-d],[-d,d]]) { c=country([p[0]+dx,p[1]+dy]); if (c) return c; } return ''; };
const AF = new Set(['Morocco','W. Sahara','Algeria','Tunisia','Libya','Egypt','Mauritania','Mali','Niger','Chad','Sudan','S. Sudan','Senegal','Gambia','Guinea-Bissau','Guinea','Sierra Leone','Liberia',"Côte d'Ivoire",'Ghana','Togo','Benin','Burkina Faso','Nigeria','Cameroon','Central African Rep.','Eq. Guinea','Gabon','Congo','Dem. Rep. Congo','Angola','Ethiopia','Eritrea','Djibouti','Somalia','Somaliland','Kenya','Uganda','Rwanda','Burundi','Tanzania','Zambia','Malawi','Mozambique','Zimbabwe','Namibia','Botswana','South Africa','eSwatini','Lesotho','Madagascar','Cabo Verde','São Tomé and Principe','Comoros','Seychelles','Mauritius']);
export const NAMES={1:'Магриб',2:'Северная Сахара',3:'Западная Сахара',4:'Центральная Сахара',5:'Восточная Сахара',6:'Нил',7:'Сахель и озеро Чад',8:'Западная Африка',9:'Центральная Африка',10:'Африканский Рог',11:'Восточная Африка',12:'Юг Центральной Африки',13:'Южная Африка'};
export function sub([lon,lat]){
  if (lon>=52 && lon<=55 && lat>11.5 && lat<13) return 10;                         // Socotra
  if (lon<-13 && lon>-19 && lat>=27 && lat<=34) return 1;                                     // Canaries, Madeira
  if (lon>=42 && lat<=-10 && lon<=64 && lat>=-27) return 11;                       // Madagascar and Indian Ocean islands
  const c=near([lon,lat]); if (!AF.has(c)) return 0;
  if (c==='Egypt' && lon>32.35 && lat>27.3) return 0;                              // Sinai is Asia
  if (c==='Morocco') return lat>=30 ? 1 : 3;
  if (c==='W. Sahara') return 3;
  if (c==='Algeria') return lat>=33.5 ? 1 : lat>=26.5 ? 2 : lon<-1 ? 3 : 4;
  if (c==='Tunisia') return lat>=33 ? 1 : 2;
  if (c==='Libya') { if (lat>=31.5) return 1; if (lat>=28 && lon<13) return 2; return lon<20 ? 4 : 5; }
  if (c==='Egypt') return (lat>=30 || lon>=30.8 || (lat>29 && lon>30.3)) ? 6 : 5;
  if (c==='Sudan'||c==='S. Sudan') return (lon<30 && lat>=15) ? 5 : lon<27 ? 7 : 6;
  if (c==='Chad'||c==='Niger') return lat>=16 ? 4 : 7;
  if (c==='Mali') return lat>=18 ? (lon>=0.5 ? 4 : 3) : 7;
  if (c==='Mauritania') return lat>=17 ? 3 : 7;
  if (['Senegal','Gambia','Burkina Faso','Cabo Verde'].includes(c)) return c==='Cabo Verde' ? 8 : 7;
  if (c==='Nigeria') return lat>=11 ? 7 : 8;
  if (c==='Cameroon') return lat>=10 ? 7 : 9;
  if (['Ghana','Togo','Benin',"Côte d'Ivoire",'Liberia','Sierra Leone','Guinea','Guinea-Bissau'].includes(c)) return 8;
  if (['Gabon','Congo','Dem. Rep. Congo','Central African Rep.','Eq. Guinea','São Tomé and Principe'].includes(c)) return 9;
  if (c==='Angola') return lat>-9 ? 9 : 12;
  if (['Ethiopia','Eritrea','Djibouti','Somalia','Somaliland'].includes(c)) return 10;
  if (['Kenya','Uganda','Tanzania','Rwanda','Burundi','Madagascar','Comoros','Seychelles','Mauritius'].includes(c)) return 11;
  if (['Zambia','Malawi','Mozambique','Zimbabwe'].includes(c)) return 12;
  return 13; }
export const part = p => sub(p) ? 'Африка' : '';
