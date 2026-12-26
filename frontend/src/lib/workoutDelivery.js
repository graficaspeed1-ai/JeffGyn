// Montagem do pacote "Enviar treino" (admin -> aluno), pura e testável.
// O aluno só recebe de verdade quando aceita no app dele; aqui só preparamos
// a cópia (ids novos, exercícios personalizados usados junto).
import { cloneRoutine, customExUsedBy } from './adminPlan.js'

// selection: 'week' (plano semanal completo do admin) ou o id de uma ficha dele.
export function buildWorkoutDelivery(myState, selection) {
  const routines = Array.isArray(myState?.routines) ? myState.routines : []
  if (selection === 'week') {
    const weekIds = new Set(Object.values(myState?.week || {}))
    const chosen = routines.filter(r => weekIds.has(r.id))
    if (!chosen.length) return null
    const copies = chosen.map(r => cloneRoutine(r))
    const remap = Object.fromEntries(chosen.map((r, i) => [r.id, copies[i].id]))
    const week = {}
    for (const [d, rid] of Object.entries(myState.week || {})) if (remap[rid]) week[d] = remap[rid]
    const customExAdd = []
    for (const r of chosen) for (const x of customExUsedBy(r, myState.customEx || []))
      if (!customExAdd.some(y => y.id === x.id)) customExAdd.push(x)
    return { name: 'Plano semanal (' + copies.map(r => r.name).join(', ') + ')'.slice(0, 80),
      plan: { routines: copies, week, customExAdd } }
  }
  const routine = routines.find(r => r.id === selection)
  if (!routine) return null
  return { name: routine.name,
    plan: { routines: [cloneRoutine(routine)], week: {},
      customExAdd: customExUsedBy(routine, myState.customEx || []) } }
}
