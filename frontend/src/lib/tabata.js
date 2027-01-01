// Temporizador Tabata (lote JeffGyn 01/01/2027): sequência pura e testável.
// Música é arquivo do aparelho (objectURL na tela), nunca sobe pra conta.
export const TABATA_EXERCICIOS = ['Elevação de perna deitada','Escalador','Abdominal bicicleta','Prancha']
export function tabataValido(work, rest, rounds) {
  const w=+work, r=+rest, n=+rounds
  return Number.isFinite(w)&&w>=5&&w<=300&&Number.isFinite(r)&&r>=0&&r<=300&&Number.isInteger(n)&&n>=1&&n<=20
    ? {work:Math.round(w),rest:Math.round(r),rounds:n} : null
}
export function tabataSequencia(exercicios, work, rest, rounds) {
  const v=tabataValido(work,rest,rounds); if(!v||!exercicios?.length) return []
  const seq=[]
  for(let volta=1;volta<=v.rounds;volta++) exercicios.forEach((nome,i)=>{
    seq.push({fase:'trabalho',nome,segundos:v.work,volta,indice:i})
    const ultimo=volta===v.rounds&&i===exercicios.length-1
    if(!ultimo&&v.rest>0) seq.push({fase:'descanso',nome:'Descansa / troca',segundos:v.rest,volta,indice:i})
  })
  return seq
}
export const tabataTotalSegundos=(ex,w,r,n)=>tabataSequencia(ex,w,r,n).reduce((a,s)=>a+s.segundos,0)
export function fmtTempo(seg){const s=Math.max(0,Math.round(seg));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
