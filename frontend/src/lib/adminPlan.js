// Helpers puros do editor admin de treinos (AdminStudentPlan) — testáveis sem UI.
import { uid } from './format.js'

export const clone = o => JSON.parse(JSON.stringify(o ?? null))

// Cópia de uma ficha com id novo (duplicar no aluno ou copiar um treino do admin).
// Supersets (sg) ganham ids novos para não colidirem com os da ficha original.
export function cloneRoutine(routine, nameSuffix = '') {
  const r = clone(routine) || {}
  const sgMap = {}
  return {
    ...r,
    id: uid(),
    name: ((r.name || 'Treino') + nameSuffix).slice(0, 60),
    emoji: r.emoji || 'dumbbell',
    ex: (Array.isArray(r.ex) ? r.ex : []).map(e => {
      const entry = { ...e }
      if (entry.sg) {
        if (!sgMap[entry.sg]) sgMap[entry.sg] = 'sg' + uid()
        entry.sg = sgMap[entry.sg]
      }
      return entry
    })
  }
}

// Remove da agenda semanal e dos ajustes por dia as fichas que não existem mais.
export function pruneWeek(week, routines) {
  const ids = new Set((routines || []).map(r => r.id))
  const out = {}
  for (let d = 0; d <= 6; d++) {
    const v = week?.[d] ?? week?.[String(d)]
    if (v && ids.has(v)) out[d] = v
  }
  return out
}

// Exercícios personalizados do admin usados numa ficha copiada: precisam ir junto
// para o aluno, senão a ficha chega com exercício desconhecido.
export function customExUsedBy(routine, customEx) {
  const used = new Set((routine?.ex || []).map(e => e.id))
  return (customEx || []).filter(x => used.has(x.id))
}

// Entrada nova a partir do exercício escolhido, no formato que o app já usa.
export function newEntry(exercise) {
  if (exercise?.bp === 'cardio') return { id: exercise.id, sets: 1, min: 20, speed: 8 }
  const bw = exercise?.eq === 'body weight' ? { bodyweight: true } : {}
  return { id: exercise.id, sets: 3, reps: 10, weight: 0, mode: 'reps', rest: 90, ...bw }
}

export function moveItem(list, index, dir) {
  const out = [...list]
  const j = index + dir
  if (index < 0 || index >= out.length || j < 0 || j >= out.length) return out
  ;[out[index], out[j]] = [out[j], out[index]]
  return out
}
