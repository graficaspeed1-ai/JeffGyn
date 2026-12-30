// Painel de dados do treino (Estatísticas) — só com o que o JeffGyn já
// registra: histórico de treinos/cargas, semana planejada, peso e o registro
// opcional de sono/prontidão do dia (S.readiness). Nada de dado de relógio:
// recuperação por grupo é estimativa pelos dias desde o último treino dele.
// Funções puras, com `hoje` injetável ('YYYY-MM-DD') pra testar sem relógio.
import { loadOfWorkouts, MUSCLES } from './muscles.js'
import { effectiveRoutineId } from './history.js'
import { todayISO } from './format.js'

const DIA = 86400000
export const parseISO = iso => new Date(String(iso) + 'T12:00:00')
export const isoDe = d =>
  d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
export const somaDias = (iso, n) => isoDe(new Date(parseISO(iso).getTime() + n * DIA))
export const diffDias = (a, b) => Math.round((parseISO(a) - parseISO(b)) / DIA)
// Segunda-feira da semana de `iso` — a semana do painel começa na segunda,
// igual à grade da semana no Plano (segunda a domingo).
export const segundaDe = iso => somaDias(iso, -((parseISO(iso).getDay() + 6) % 7))

// Janela do filtro: 4 ou 12 semanas (incluindo a atual) ou 0 = tudo.
export function janela(semanas, hoje = todayISO()) {
  if (!semanas) return { inicio: null, fim: hoje, semanas: 0 }
  const inicio = somaDias(segundaDe(hoje), -(semanas - 1) * 7)
  return { inicio, fim: hoje, semanas }
}
const naJanela = (d, j) => !!d && d <= j.fim && (!j.inicio || d >= j.inicio)
export const treinosNaJanela = (S, j) => (S.workouts || []).filter(w => naJanela(w.d, j))

// Semanas da janela, da mais antiga pra atual: [{ inicio, fim }] (fim cortado
// em hoje na semana corrente). Sem janela (tudo), começa no primeiro treino.
export function semanasDaJanela(S, j) {
  let inicio = j.inicio
  if (!inicio) {
    const ds = (S.workouts || []).map(w => w.d).filter(Boolean).sort()
    if (!ds.length) return []
    inicio = segundaDe(ds[0])
  }
  const out = []
  for (let s = inicio; s <= j.fim; s = somaDias(s, 7)) {
    out.push({ inicio: s, fim: somaDias(s, 6) < j.fim ? somaDias(s, 6) : j.fim })
  }
  return out
}

// Volume por grupo muscular: séries efetivas (músculo principal = 1, apoio =
// 0,4, como no mapa muscular) no período e a média por semana.
export function volumePorGrupo(S, j) {
  const treinos = treinosNaJanela(S, j)
  const load = loadOfWorkouts(treinos)
  const nSem = Math.max(1, semanasDaJanela(S, j).length)
  const grupos = MUSCLES
    .map(m => ({ grupo: m, series: Math.round((load[m] || 0) * 10) / 10 }))
    .filter(g => g.series > 0)
    .sort((a, b) => b.series - a.series)
    .map(g => ({ ...g, porSemana: Math.round(g.series / nSem * 10) / 10 }))
  const seriesPorSemana = semanasDaJanela(S, j).map(sem => {
    const ws = treinos.filter(w => w.d >= sem.inicio && w.d <= sem.fim)
    const l = loadOfWorkouts(ws)
    return {
      inicio: sem.inicio,
      sessoes: ws.length,
      series: Math.round(MUSCLES.reduce((a, m) => a + (l[m] || 0), 0) * 10) / 10
    }
  })
  return { grupos, seriesPorSemana, sessoes: treinos.length }
}

// Planejado × realizado: planejado conta os dias com treino na semana atual
// do Plano (S.week/dayPlan) aplicados ao período — é a régua de hoje, não um
// histórico do que foi planejado na época. Realizado = sessões registradas.
export function planejadoVsRealizado(S, j) {
  const porSemana = semanasDaJanela(S, j).map(sem => {
    let planejado = 0
    for (let d = sem.inicio; d <= sem.fim; d = somaDias(d, 1)) {
      if (effectiveRoutineId(S, d)) planejado++
    }
    const realizado = (S.workouts || []).filter(w => w.d >= sem.inicio && w.d <= sem.fim).length
    return { inicio: sem.inicio, planejado, realizado }
  })
  const planejado = porSemana.reduce((a, s) => a + s.planejado, 0)
  const realizado = porSemana.reduce((a, s) => a + s.realizado, 0)
  return {
    porSemana, planejado, realizado,
    pct: planejado ? Math.round(realizado / planejado * 100) : null,
    temPlano: planejado > 0
  }
}

// Constância: sessões por semana em média e em quantas semanas houve treino.
export function constancia(S, j) {
  const sems = semanasDaJanela(S, j)
  const treinos = treinosNaJanela(S, j)
  const ativas = sems.filter(sem => treinos.some(w => w.d >= sem.inicio && w.d <= sem.fim)).length
  return {
    sessoes: treinos.length,
    semanas: sems.length,
    semanasAtivas: ativas,
    mediaSemana: sems.length ? Math.round(treinos.length / sems.length * 10) / 10 : 0,
    pctSemanas: sems.length ? Math.round(ativas / sems.length * 100) : null
  }
}

// Evolução de carga dos exercícios mais treinados no período: maior carga da
// sessão (série feita), primeira × última, melhor marca. Só exercício com
// carga registrada — cardio/tempo sem peso ficam fora, sem inventar número.
export function evolucaoCarga(S, j, limite = 5) {
  const porEx = new Map()
  treinosNaJanela(S, j).forEach(w => (w.entries || []).forEach(e => {
    const top = Math.max(0, ...(e.sets || []).filter(s => s.done).map(s => s.w || 0), e.topW || 0)
    if (!(top > 0)) return
    if (!porEx.has(e.id)) porEx.set(e.id, [])
    porEx.get(e.id).push({ d: w.d, top })
  }))
  return [...porEx.entries()]
    .map(([id, pts]) => {
      pts.sort((a, b) => (a.d < b.d ? -1 : 1))
      const primeira = pts[0].top, ultima = pts[pts.length - 1].top
      return {
        id, sessoes: pts.length, primeira, ultima,
        melhor: Math.max(...pts.map(p => p.top)),
        delta: Math.round((ultima - primeira) * 10) / 10,
        pontos: pts
      }
    })
    .filter(e => e.sessoes >= 2)
    .sort((a, b) => b.sessoes - a.sessoes)
    .slice(0, limite)
}

// Peso rumo à meta (S.targetW): último registro, variação no período e
// quanto falta. pctCaminho só quando dá pra medir (início ≠ meta).
export function pesoMeta(S, j) {
  const todos = [...(S.bodyweight || [])].filter(b => b.d && b.w > 0).sort((a, b) => (a.d < b.d ? -1 : 1))
  if (!todos.length) return null
  const noPeriodo = todos.filter(b => naJanela(b.d, j))
  const atual = todos[todos.length - 1]
  const inicio = noPeriodo[0] || atual
  const meta = S.targetW > 0 ? S.targetW : null
  let pctCaminho = null
  if (meta && inicio.w !== meta) {
    pctCaminho = Math.max(0, Math.min(100, Math.round((inicio.w - atual.w) / (inicio.w - meta) * 100)))
  }
  return {
    atual: atual.w, dataAtual: atual.d,
    inicio: inicio.w,
    variacao: Math.round((atual.w - inicio.w) * 100) / 100,
    meta,
    falta: meta ? Math.round((atual.w - meta) * 100) / 100 : null,
    pctCaminho,
    pontos: noPeriodo.map(b => ({ d: b.d, w: b.w }))
  }
}

// Recuperação estimada por grupo: dias desde o último treino que pegou o
// grupo (qualquer carga no mapa). 0–1 dia = recém-treinado, 2 = recuperando,
// 3+ = pronto. Sem registro no histórico = nunca/sem dado, dito como é.
export function recuperacaoPorGrupo(S, hoje = todayISO()) {
  const ultimo = {}
  ;[...(S.workouts || [])].sort((a, b) => (a.d < b.d ? -1 : 1)).forEach(w => {
    const load = loadOfWorkouts([w])
    MUSCLES.forEach(m => { if ((load[m] || 0) > 0) ultimo[m] = w.d })
  })
  const ordem = { pronto: 0, recuperando: 1, recente: 2, 'sem-registro': 3 }
  return MUSCLES.map(m => {
    const d = ultimo[m] || null
    const dias = d ? diffDias(hoje, d) : null
    const status = dias === null ? 'sem-registro' : dias <= 1 ? 'recente' : dias === 2 ? 'recuperando' : 'pronto'
    return { grupo: m, ultimoTreino: d, dias, status }
  }).sort((a, b) => ordem[a.status] - ordem[b.status] || (b.dias ?? -1) - (a.dias ?? -1))
}

// Sono/prontidão registrados por ele (S.readiness: [{ d, sono, prontidao, ts }]).
// sono em horas (0–16), prontidão 1–5. Validação na hora, junto do campo.
export function validarRegistroDia(sono, prontidao) {
  const erros = {}
  const s = sono === '' || sono == null ? null : Number(String(sono).replace(',', '.'))
  if (s !== null && (!(s >= 0) || s > 16)) erros.sono = 'Sono entre 0 e 16 horas.'
  const p = prontidao === '' || prontidao == null ? null : Number(prontidao)
  if (p !== null && (!Number.isInteger(p) || p < 1 || p > 5)) erros.prontidao = 'Prontidão de 1 a 5.'
  if (s === null && p === null) erros.geral = 'Informe o sono, a prontidão, ou os dois.'
  return { ok: !Object.keys(erros).length, erros, sono: s, prontidao: p }
}

export function resumoProntidao(S, hoje = todayISO()) {
  const regs = [...(S.readiness || [])].filter(r => r.d).sort((a, b) => (a.d < b.d ? -1 : 1))
  const ult7 = regs.filter(r => diffDias(hoje, r.d) >= 0 && diffDias(hoje, r.d) < 7)
  const media = (lista, campo) => {
    const vs = lista.map(r => r[campo]).filter(v => typeof v === 'number')
    return vs.length ? Math.round(vs.reduce((a, v) => a + v, 0) / vs.length * 10) / 10 : null
  }
  return {
    hoje: regs.find(r => r.d === hoje) || null,
    registros: regs.length,
    mediaSono7d: media(ult7, 'sono'),
    mediaProntidao7d: media(ult7, 'prontidao'),
    ultimos: regs.slice(-7)
  }
}

// Tudo junto pro cartão, num filtro só.
export function painelResumo(S, semanas, hoje = todayISO()) {
  const j = janela(semanas, hoje)
  return {
    janela: j,
    volume: volumePorGrupo(S, j),
    plano: planejadoVsRealizado(S, j),
    constancia: constancia(S, j),
    carga: evolucaoCarga(S, j),
    peso: pesoMeta(S, j),
    recuperacao: recuperacaoPorGrupo(S, hoje),
    prontidao: resumoProntidao(S, hoje)
  }
}
