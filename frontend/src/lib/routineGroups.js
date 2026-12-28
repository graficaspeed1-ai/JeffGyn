// Routine grouping for the Plan list. Routines are classified by name only
// (accents/case ignored); nothing is renamed, moved in storage or deleted —
// this is display order. First matching rule wins.
//
// Rule precedence note: "Minimalista" is checked before Upper/Lower and
// Semana so the minimalist system stays together ("Minimalista — Upper",
// "Minimalista semana — Segunda") instead of scattering across groups.
// Display order is GROUP_ORDER below, independent of rule precedence.

export const GROUP_ORDER = [
  'Fullbody',
  'Push / Pull / Legs',
  'Upper / Lower',
  'Semana / 5 dias',
  'Perna',
  'Costas',
  'Braços',
  'Minimalista',
  'Outros',
]

const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const RULES = [
  ['Fullbody', /fullbody|full body|corpo todo/],
  ['Minimalista', /minimalista/],
  ['Push / Pull / Legs', /\bppl\d*\b|push|pull|empurrar|puxar/],
  ['Upper / Lower', /\bul\d*\b|upper|lower/],
  ['Semana / 5 dias', /semana|segunda|terca|quarta|quinta|sexta|5 dias|treino de 5/],
  ['Perna', /perna|\blegs?\b|quadriceps|gluteo|posterior|panturrilha/],
  ['Costas', /costas|dorsal/],
  ['Braços', /biceps|triceps|braco/],
]

export function groupOf(routine) {
  const name = norm(routine && routine.name)
  for (const [group, re] of RULES) if (re.test(name)) return group
  return 'Outros'
}

// [{ group, routines }] in GROUP_ORDER, empty groups omitted, routines sorted
// by name (pt) inside each group. Input array and routine objects untouched.
export function groupRoutines(routines) {
  const byGroup = new Map(GROUP_ORDER.map(g => [g, []]))
  for (const r of routines || []) byGroup.get(groupOf(r)).push(r)
  return GROUP_ORDER
    .filter(g => byGroup.get(g).length)
    .map(g => ({
      group: g,
      routines: [...byGroup.get(g)].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt')),
    }))
}
