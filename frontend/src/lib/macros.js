// Calculadora de calorias e macros pelo peso corporal, pedida pelo dono a partir
// do reel do @romeusantana (recomposição: ganhar massa e perder gordura ao mesmo
// tempo). Três objetivos, todos proporcionais ao peso em kg:
//
//   recomposicao (fórmula do vídeo):
//     kcal = peso × 35 · proteína = peso × 2 g · gordura = peso × 0,9 g
//     fibra = peso × 0,5 g · carboidrato = peso × 4,5 g
//   ganho (ganho de massa, superávit):
//     kcal = peso × 40 · proteína = peso × 2 g · gordura = peso × 0,9 g
//     fibra = peso × 0,5 g · carboidrato = restante das kcal (após proteína
//     a 4 kcal/g e gordura a 9 kcal/g), em gramas
//   perda (perda de gordura, déficit):
//     kcal = peso × 27 · proteína = peso × 2,2 g (proteger a massa no déficit)
//     gordura = peso × 0,8 g · fibra = peso × 0,5 g · carboidrato = restante
//
// É estimativa inicial: ajustar pela balança/espelho em 2–3 semanas.

export const OBJETIVOS = [
  { value: 'ganho', label: 'Ganho de massa' },
  { value: 'recomposicao', label: 'Recomposição' },
  { value: 'perda', label: 'Perda de gordura' }
]

const FORMULAS = {
  recomposicao: { kcal: 35, proteina: 2, gordura: 0.9, fibra: 0.5, carboidrato: 4.5 },
  ganho: { kcal: 40, proteina: 2, gordura: 0.9, fibra: 0.5, carboidrato: null },
  perda: { kcal: 27, proteina: 2.2, gordura: 0.8, fibra: 0.5, carboidrato: null }
}

// Texto da fórmula de cada linha, para a tela mostrar de onde saiu o número.
export function formulaTexto(objetivo, campo) {
  const f = FORMULAS[objetivo]
  if (!f) return ''
  if (campo === 'carboidrato' && f.carboidrato == null) return 'restante das calorias'
  const mult = { kcal: f.kcal, proteina: f.proteina, gordura: f.gordura, fibra: f.fibra, carboidrato: f.carboidrato }[campo]
  return 'peso × ' + String(mult).replace('.', ',')
}

// pesoKg: 30–250. Fora disso (ou objetivo desconhecido), null.
export function calcMacros(pesoKg, objetivo) {
  const peso = Number(pesoKg)
  const f = FORMULAS[objetivo]
  if (!f || !Number.isFinite(peso) || peso < 30 || peso > 250) return null
  const kcal = Math.round(peso * f.kcal)
  const proteina = Math.round(peso * f.proteina)
  const gordura = Math.round(peso * f.gordura)
  const fibra = Math.round(peso * f.fibra)
  const carboidrato = f.carboidrato != null
    ? Math.round(peso * f.carboidrato)
    : Math.max(0, Math.round((kcal - proteina * 4 - gordura * 9) / 4))
  return { kcal, proteina, gordura, fibra, carboidrato }
}
