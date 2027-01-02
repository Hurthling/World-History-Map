// sub-sa.mjs — South America subregions (constant grid Южная Америка-1 … 13) and part-of-world test. Helper, not part of site.
// 1–12 ported from «Claude outputs/sa-5000/sub.py» (approximate boxes; words in prompts are authoritative);
// 13 (West Indies) added for map 4000, when the Antilles moved to South America (owner 27.11).
import { country } from './sub-as.mjs';
export { country };
export const NAMES={1:'Карибский север и Ориноко',2:'Северные Анды',3:'Побережье Эквадора и север Перу',4:'Центральные Анды',5:'Юг Центральных Анд',6:'Центральное Чили и Куйо',7:'Пампа и Северная Патагония',8:'Южная Патагония и Огненная Земля',9:'Гвианы и Восточная Амазония',10:'Западная и Южная Амазония',11:'Восток Бразилии',12:'Юг Бразилии, Уругвай, Парагвай и Чако',13:'Вест-Индия'};
// ABC islands, Margarita, Trinidad and Tobago stay in subregion 1
const shelf = (lon,lat) => (lat>=10 && lat<=12.8 && lon>=-70.3 && lon<=-60.4);
const antilles = (lon,lat) => lon>=-85.5 && lon<=-59 && lat>=11.8 && lat<=27.5 && !shelf(lon,lat) && !(lat<12.6 && lon<-70.3) && (lat>17.3 || lon>-83) && !(lon<-83 && lat<21.5);
const MAINLAND = new Set(['Mexico','United States of America','Guatemala','Belize','Honduras','Nicaragua','Costa Rica','Panama','El Salvador']);
const SOUTH = new Set(['Colombia','Venezuela','Ecuador','Peru','Bolivia','Chile','Argentina','Uruguay','Paraguay','Brazil','Guyana','Suriname','France','Trinidad and Tobago','Aruba','Curaçao','Falkland Is.']);
export function part(p){ const c=country(p), [lon,lat]=p;
  if (MAINLAND.has(c)) return 'Северная Америка';
  if (antilles(lon,lat)) return 'Южная Америка';
  if (SOUTH.has(c) && lon<-30 && lon>-95 && lat<13.5) return 'Южная Америка';
  if (!c && lon<-34 && lon>-93 && lat<12.8 && !(lat>7 && lon<-77.5)) return 'Южная Америка';
  return ''; }
function coastlon(lat){ const P=[[-3.5,-80.4],[-5,-81.1],[-6,-80.9],[-7,-79.7],[-8,-79.1],[-9.2,-78.5]];
  for (let i=0;i<P.length-1;i++){ const [a,x]=P[i],[b,y]=P[i+1]; if (a>=lat&&lat>=b) return x+(y-x)*(lat-a)/(b-a); } return -80; }
export function sub([lon,lat]){
  if (antilles(lon,lat)) return 13;
  if (lon<-85) return 3;
  if (lat>=7.8 && lon<-60.5) return 1;
  if (lon>=-73 && lon<-60.5 && lat>=3.5 && lat<7.8) return 1;
  if (shelf(lon,lat)) return 1;
  if (lon>=-61.5 && lat>-10 && lon<-44 && !(lon<-60 && lat<-3.5)) return 9;
  if ((lat>-1.5 && lon<-78.9) || (lat>-3.5 && lon<-79.6)) return 3;
  if (lat>=-9.2 && lat<=-3.5 && lon<coastlon(lat)+0.7) return 3;
  if (lat>-5 && lon<-66.8) return 2;
  if (lat>=-11 && lat<=-5 && lon<-75.2) return 4;
  if (lat>=-15.5 && lat<-11 && lon<-72.2) return 4;
  if (lat>=-27.5 && lat<=-15 && lon<-64.5) return 5;
  if (lat>=-15.5 && lat<-13.5 && lon<-68) return 5;
  if (lat>=-20.5 && lat<=-16.6 && lon>=-59 && lon<=-55.5) return 12;
  if (lat>-20.5 && lat<=-3.5 && lon>=-75.2 && lon<-54) return 10;
  if (lat>-3.5 && lon>=-66.8 && lon<-60) return 10;
  if (lat>-20.5 && lon>=-54) return 11;
  if (lat<-44) return 8;
  if (lat>=-38.5 && lat<=-27.5 && lon<-62 && !(lat<-37.5)) return 6;
  if (lat>-35.2 && lon>-58.3) return 12;
  if (lat>-30 && lon>=-64.5) return 12;
  return 7; }
