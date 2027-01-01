// Admin routine deletion + numbered exercise navigation (pure helpers, tested).
export function deleteRoutineFromState(S, routineId) {
  const routine = (S.routines || []).find(r => r.id === routineId)
  if (!routine) return { deleted: null, weekDaysCleared: [], dayPlansCleared: [] }
  const weekDaysCleared = []
  S.routines = S.routines.filter(r => r.id !== routineId)
  for (const d of Object.keys(S.week || {})) {
    if (S.week[d] === routineId) { delete S.week[d]; weekDaysCleared.push(Number(d)) }
  }
  const dayPlansCleared = []
  for (const d of Object.keys(S.dayPlan || {})) {
    if (S.dayPlan[d] === routineId) { delete S.dayPlan[d]; dayPlansCleared.push(d) }
  }
  // History, bodyweight, active workout snapshot and every other routine stay untouched.
  return { deleted: routine, weekDaysCleared, dayPlansCleared }
}

export function exerciseNavItems(units, entries, currentUnitIdx) {
  return units.map((unit, i) => ({
    unitIdx: i,
    number: i + 1,
    entryIdx: unit[0],
    current: i === currentUnitIdx,
    done: unit.length > 0 && unit.every(idx => entries[idx]?.sets?.length && entries[idx].sets.every(s => s.done)),
    superset: unit.length > 1,
  }))
}
