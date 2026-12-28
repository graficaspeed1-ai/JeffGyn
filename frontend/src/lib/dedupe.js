// Exact-duplicate routine cleanup. Importing the same plan file more than once
// merges routines as new copies, so accounts can pile up identical routines.
// Two routines are duplicates only when name AND exercises match exactly
// (ids, sets, reps, rest, notes); same name with different exercises is kept.

// Stable signature ignoring routine id/emoji and key order inside entries.
export function routineSignature(r) {
  const ex = (r.ex || []).map(e => Object.keys(e).sort().map(k => k + '=' + JSON.stringify(e[k])).join(','))
  return (r.name || '') + '|' + ex.join(';')
}

// Returns { routines, removed, remap } keeping the first copy of each routine.
// remap maps every removed routine id to the kept copy's id, so week entries
// pointing at a removed copy can be repointed instead of lost.
export function dedupeRoutines(routines) {
  const seen = new Map()
  const kept = []
  const remap = {}
  let removed = 0
  for (const r of routines || []) {
    const sig = routineSignature(r)
    if (seen.has(sig)) { remap[r.id] = seen.get(sig); removed++ }
    else { seen.set(sig, r.id); kept.push(r) }
  }
  return { routines: kept, removed, remap }
}

export function countDuplicates(routines) {
  return dedupeRoutines(routines).removed
}
