// Rotina alongamento antes de correr (lote JeffGyn 01/01/2027).
// Dinâmico antes, sem forçar dor; GIF do catálogo em cada exercício.
export const ALONGAMENTO_ROTINA={
 id:'alongamento-antes-correr',name:'Alongamento antes de correr — 8 min',emoji:'🏃',prog:'double',
 ex:[
  {id:'1604',sets:1,reps:6,repsMin:6,repsMax:6,rest:0,note:'Maior alongamento do mundo — 3 por lado, devagar. Antes de correr: movimento, não segurar forçando.'},
  {id:'1585',sets:1,reps:30,repsMin:30,repsMax:30,rest:0,note:'Alongamento do corredor — 30s por lado, sem quicar.'},
  {id:'1564',sets:1,reps:30,repsMin:30,repsMax:30,rest:0,note:'Flexor do quadril + quadríceps — 30s por lado.'},
  {id:'1511',sets:1,reps:30,repsMin:30,repsMax:30,rest:0,note:'Posterior de coxa — 30s por lado, costas retas.'},
  {id:'1377',sets:1,reps:30,repsMin:30,repsMax:30,rest:0,note:'Panturrilha na parede — 30s por lado, calcanhar no chão.'},
  {id:'1424',sets:1,reps:30,repsMin:30,repsMax:30,rest:0,note:'Glúteo sentado — 30s por lado.'},
 ]}
export function mesclarRotina(routines, rotina=ALONGAMENTO_ROTINA){
 const lista=Array.isArray(routines)?routines:[]
 if(lista.some(r=>r.id===rotina.id||r.name===rotina.name)) return {routines:lista,adicionou:false}
 return {routines:[...lista,JSON.parse(JSON.stringify(rotina))],adicionou:true}
}
