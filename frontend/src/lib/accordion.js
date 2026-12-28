// Acordeão de fichas de treino: quais treinos começam abertos.
// Padrão usável com vários treinos: só o treino de hoje aberto, o resto
// minimizado (nome + resumo). Se a pessoa já abriu/fechou nesta sessão,
// respeita a escolha dela (stored = lista de ids, pode ser vazia).
export function defaultOpenIds(routines, week, today, stored) {
  const ids = new Set((routines || []).map(r => r.id))
  if (Array.isArray(stored)) return stored.filter(id => ids.has(id))
  const todayId = week ? week[today] : null
  return todayId && ids.has(todayId) ? [todayId] : []
}

export function toggleOpenId(openIds, id) {
  return openIds.includes(id) ? openIds.filter(x => x !== id) : [...openIds, id]
}

// Minimizar/expandir todas de uma vez (só exibição, nada grava no plano).
export function openAllIds(routines) {
  return (routines || []).map(r => r.id)
}

export function closeAllIds() {
  return []
}

// Total de séries da ficha, para o resumo quando minimizada.
export function routineSets(routine) {
  return (routine?.ex || []).reduce((sum, e) => sum + (Number(e.sets) || 0), 0)
}

export function readStoredOpen(key) {
  try {
    const raw = sessionStorage.getItem(key)
    if (raw === null) return null
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : null
  } catch { return null }
}

export function storeOpen(key, openIds) {
  try { sessionStorage.setItem(key, JSON.stringify(openIds)) } catch { /* sessão sem storage */ }
}
