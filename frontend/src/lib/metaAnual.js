// Meta anual em pontos (pedido do dono, 01/01/2027, a partir do reel do
// @meutreinador): grade com todos os dias do ano; o ponto do dia acende só
// quando há sessão real registrada naquele dia — nada é inventado.
// Meta padrão 156 = 3 treinos/semana × 52 semanas, editável e salva na conta.

export const META_PADRAO = 156

export function metaValida(v) {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= 1 && n <= 366 ? n : null
}

export function diasDoAno(ano) {
  const dias = []
  const d = new Date(Date.UTC(ano, 0, 1))
  while (d.getUTCFullYear() === ano) {
    dias.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return dias
}

// S: estado; ano: número; hojeISO: 'AAAA-MM-DD' (injetável p/ teste).
// Devolve grade [{ d, treinou, sessoes, futuro, hoje }], contagens e %.
export function metaAnualResumo(S, ano, hojeISO) {
  const meta = metaValida(S?.annualGoal?.meta) ?? META_PADRAO
  const porDia = new Map()
  for (const w of (S?.workouts || [])) {
    if (typeof w?.d === 'string' && w.d.startsWith(ano + '-'))
      porDia.set(w.d, (porDia.get(w.d) || 0) + 1)
  }
  const grade = diasDoAno(ano).map(d => ({
    d,
    sessoes: porDia.get(d) || 0,
    treinou: (porDia.get(d) || 0) > 0,
    futuro: d > hojeISO,
    hoje: d === hojeISO
  }))
  const sessoes = grade.reduce((a, g) => a + g.sessoes, 0)
  const diasAcesos = grade.filter(g => g.treinou).length
  const pct = Math.min(100, Math.round(sessoes / meta * 100))
  const faltam = Math.max(0, meta - sessoes)
  // Ritmo: sessões/semana necessárias daqui até 31/12 pra fechar a meta.
  const diasRestantes = grade.filter(g => g.futuro || g.hoje).length
  const semanasRestantes = Math.max(1, diasRestantes / 7)
  const ritmoSemana = faltam === 0 ? 0 : Math.round(faltam / semanasRestantes * 10) / 10
  return { ano, meta, grade, sessoes, diasAcesos, pct, faltam, ritmoSemana, totalDias: grade.length }
}
