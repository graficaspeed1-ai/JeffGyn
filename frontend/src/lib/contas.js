// As "4 contas de quem treina" do reel @personal.muriloborge, pedidas pelo dono:
//   1. Relação cintura/altura = cintura(cm) ÷ altura(cm); ideal abaixo de 0,50
//      (Ashwell et al. 2012, Obesity Reviews).
//   2. Taxa metabólica basal, Mifflin-St Jeor (Mifflin et al. 1990, American
//      Journal of Clinical Nutrition): homem = peso×10 + altura(cm)×6,25 −
//      idade×5 + 5; mulher = peso×10 + altura×6,25 − idade×5 − 161. O vídeo usa
//      6,26; aqui vai o coeficiente clássico 6,25. Gasto total = TMB × fator de
//      atividade (sedentário 1,2 · leve 1,375 · moderado 1,55 · intenso 1,725).
//   3. 1RM estimado, Epley (1985): carga × (1 + reps ÷ 30). Reaproveita
//      estimate1RM de lib/onerm.js, que já é Epley por padrão e recusa estimar
//      acima de 12 reps (REP_CAP), onde a fórmula perde o sentido.
//   4. Gasto na caminhada/corrida = peso(kg) × distância(km) × 0,5 kcal
//      (fórmula do vídeo; referência citada: Revista Brasileira de Medicina do
//      Esporte, 2007).
//
// São estimativas: não substituem avaliação individual.

import { estimate1RM } from './onerm.js'

export const ATIVIDADES = [
  { value: 'sedentario', label: 'Sedentário', fator: 1.2 },
  { value: 'leve', label: 'Leve', fator: 1.375 },
  { value: 'moderado', label: 'Moderado', fator: 1.55 },
  { value: 'intenso', label: 'Intenso', fator: 1.725 }
]

const num = v => {
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const faixa = (v, min, max) => {
  const n = num(v)
  return n !== null && n >= min && n <= max ? n : null
}

// 1. Cintura 40–200 cm, altura 100–250 cm. Retorna { valor, ideal } ou null.
export function relacaoCinturaAltura(cinturaCm, alturaCm) {
  const c = faixa(cinturaCm, 40, 200)
  const a = faixa(alturaCm, 100, 250)
  if (c === null || a === null) return null
  const valor = Math.round((c / a) * 100) / 100
  return { valor, ideal: valor < 0.5 }
}

// 2. Peso 30–250 kg, altura 100–250 cm, idade 10–100, sexo 'homem'|'mulher'.
// Retorna { tmb, total, fator } (kcal arredondadas) ou null.
export function taxaMetabolicaBasal(pesoKg, alturaCm, idade, sexo, atividade = 'moderado') {
  const p = faixa(pesoKg, 30, 250)
  const a = faixa(alturaCm, 100, 250)
  const i = faixa(idade, 10, 100)
  const at = ATIVIDADES.find(x => x.value === atividade)
  if (p === null || a === null || i === null || !at) return null
  if (sexo !== 'homem' && sexo !== 'mulher') return null
  const tmb = Math.round(p * 10 + a * 6.25 - i * 5 + (sexo === 'homem' ? 5 : -161))
  return { tmb, total: Math.round(tmb * at.fator), fator: at.fator }
}

// 3. Carga 1–500 kg, reps 1–12 (limite do estimate1RM). Retorna
// { rm, p90, p80 } em kg com 1 casa, ou null.
export function umRepMax(cargaKg, reps) {
  const c = faixa(cargaKg, 1, 500)
  const r = faixa(reps, 1, 30)
  if (c === null || r === null) return null
  const rm = estimate1RM(c, Math.round(r))
  if (rm === null) return null
  const pct = f => Math.round(rm * f * 10) / 10
  return { rm, p90: pct(0.9), p80: pct(0.8) }
}

// 4. Peso 30–250 kg, distância 0,1–100 km. Retorna kcal arredondadas ou null.
export function gastoCaminhada(pesoKg, distanciaKm) {
  const p = faixa(pesoKg, 30, 250)
  const d = faixa(distanciaKm, 0.1, 100)
  if (p === null || d === null) return null
  return Math.round(p * d * 0.5)
}
