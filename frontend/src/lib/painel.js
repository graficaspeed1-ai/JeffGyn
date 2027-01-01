// Painel de dados do treino (Estatísticas) — só com o que o JeffGyn já
// registra: histórico de treinos/cargas, semana planejada, peso e o registro
// opcional de sono/prontidão do dia (S.readiness). Nada de dado de relógio:
// recuperação por grupo é estimativa pelos dias desde o último treino dele.
// Funções puras, com `hoje` injetável ('YYYY-MM-DD') pra testar sem relógio.
import { loadOfWorkouts, MUSCLES } from './muscles.js'
import { effectiveRoutineId, modeOf } from './history.js'
import { EXIDX, isCardio } from './exercises.js'
import { rirOf } from './effort.js'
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

// Janela do filtro: '30d' = últimos 30 dias (hoje incluído), 4 ou 12
// semanas (incluindo a atual) ou 0 = tudo.
export function janela(periodo, hoje = todayISO()) {
  if (!periodo) return { inicio: null, fim: hoje, semanas: 0, dias: null }
  if (periodo === '30d') return { inicio: somaDias(hoje, -29), fim: hoje, semanas: 30 / 7, dias: 30 }
  const inicio = somaDias(segundaDe(hoje), -(periodo - 1) * 7)
  return { inicio, fim: hoje, semanas: periodo, dias: diffDias(hoje, inicio) + 1 }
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
  const nSem = j.dias === 30 ? 30 / 7 : Math.max(1, semanasDaJanela(S, j).length)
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
    // % estimado só pelos dias: hoje 30, ontem 60, 2 dias 85, 3+ pronto.
    const pct = dias === null ? null : dias === 0 ? 30 : dias === 1 ? 60 : dias === 2 ? 85 : 100
    return { grupo: m, ultimoTreino: d, dias, status, pct }
  }).sort((a, b) => ordem[a.status] - ordem[b.status] || (b.dias ?? -1) - (a.dias ?? -1))
}

// Resumo da recuperação: média dos grupos com registro e quantos estão
// prontos / recuperando / recém-treinados.
export function resumoRecuperacao(S, hoje = todayISO()) {
  const grupos = recuperacaoPorGrupo(S, hoje)
  const comRegistro = grupos.filter(g => g.pct !== null)
  return {
    grupos,
    pct: comRegistro.length
      ? Math.round(comRegistro.reduce((a, g) => a + g.pct, 0) / comRegistro.length) : null,
    prontos: grupos.filter(g => g.status === 'pronto').length,
    recuperando: grupos.filter(g => g.status === 'recuperando').length,
    recentes: grupos.filter(g => g.status === 'recente').length,
    comRegistro: comRegistro.length
  }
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

// Prontidão do dia em 0–100, só do que ele registrou: prontidão 1–5 vale
// 60% e sono (teto 8 h) 40%. Com um campo só, escala esse campo. Sem
// registro de hoje = null, sem inventar score de relógio.
export function scoreProntidao(reg) {
  if (!reg) return null
  const partes = []
  if (typeof reg.prontidao === 'number') partes.push([reg.prontidao / 5 * 100, 0.6])
  if (typeof reg.sono === 'number') partes.push([Math.min(reg.sono, 8) / 8 * 100, 0.4])
  if (!partes.length) return null
  const peso = partes.reduce((a, [, w]) => a + w, 0)
  return Math.round(partes.reduce((a, [v, w]) => a + v * w, 0) / peso)
}

const mediaDe = (lista, campo) => {
  const vs = lista.map(r => r[campo]).filter(v => typeof v === 'number')
  return vs.length ? Math.round(vs.reduce((a, v) => a + v, 0) / vs.length * 10) / 10 : null
}

// Dashboard sono/prontidão no período: evolução dia a dia, médias, noites
// de 7 h+, tendência (últimos 7 dias × 7 anteriores) e relação sono ×
// prontidão (correlação, só com 5+ dias com os dois campos).
export function prontidaoDashboard(S, j, hoje = todayISO()) {
  const regs = [...(S.readiness || [])].filter(r => r.d).sort((a, b) => (a.d < b.d ? -1 : 1))
  const noPeriodo = regs.filter(r => naJanela(r.d, j))
  const ult7 = regs.filter(r => diffDias(hoje, r.d) >= 0 && diffDias(hoje, r.d) < 7)
  const ant7 = regs.filter(r => diffDias(hoje, r.d) >= 7 && diffDias(hoje, r.d) < 14)
  const delta = campo => {
    const a = mediaDe(ult7, campo), b = mediaDe(ant7, campo)
    return a !== null && b !== null ? Math.round((a - b) * 10) / 10 : null
  }
  const pares = noPeriodo.filter(r => typeof r.sono === 'number' && typeof r.prontidao === 'number')
  let correlacao = null
  if (pares.length >= 5) {
    const mx = mediaDe(pares, 'sono'), my = mediaDe(pares, 'prontidao')
    const cov = pares.reduce((a, r) => a + (r.sono - mx) * (r.prontidao - my), 0)
    const vx = pares.reduce((a, r) => a + (r.sono - mx) ** 2, 0)
    const vy = pares.reduce((a, r) => a + (r.prontidao - my) ** 2, 0)
    if (vx > 0 && vy > 0) correlacao = Math.round(cov / Math.sqrt(vx * vy) * 100) / 100
  }
  const noites = noPeriodo.filter(r => typeof r.sono === 'number')
  return {
    scoreHoje: scoreProntidao(regs.find(r => r.d === hoje) || null),
    registros: noPeriodo.length,
    diasJanela: j.dias,
    mediaSono: mediaDe(noPeriodo, 'sono'),
    mediaProntidao: mediaDe(noPeriodo, 'prontidao'),
    noites7h: noites.filter(r => r.sono >= 7).length,
    noitesRegistradas: noites.length,
    tendenciaSono: delta('sono'),
    tendenciaProntidao: delta('prontidao'),
    correlacao,
    serie: noPeriodo.map(r => ({ d: r.d, sono: r.sono ?? null, prontidao: r.prontidao ?? null, score: scoreProntidao(r) }))
  }
}

// Corrida e cardio do período: séries cardio feitas { min, speed } viram
// minutos, km (min × velocidade) e pace médio. Modalidade pelo nome do
// exercício; sem velocidade registrada, km/pace ficam de fora, não chutados.
const modalidadeDe = id => {
  const nome = (EXIDX[id]?.n || '').toLowerCase()
  if (/run|running/.test(nome) && !/bike/.test(nome)) return 'corrida'
  if (/walk|stepmill|elliptical/.test(nome)) return 'caminhada'
  if (/bike|cycle/.test(nome)) return 'bike'
  return 'outro cardio'
}
export function cardioResumo(S, j) {
  const porModalidade = {}
  const dias = new Set()
  let totalMin = 0, totalKm = 0, minComKm = 0, maiorKm = 0, sessoes = 0
  treinosNaJanela(S, j).forEach(w => {
    let kmSessao = 0, teve = false
    ;(w.entries || []).forEach(e => {
      if (modeOf(e) !== 'cardio' && !isCardio(e.id)) return
      ;(e.sets || []).filter(s => s.done && s.min > 0).forEach(s => {
        teve = true
        const km = s.speed > 0 ? s.min / 60 * s.speed : 0
        totalMin += s.min
        if (km > 0) { totalKm += km; minComKm += s.min; kmSessao += km }
        const mod = modalidadeDe(e.id)
        porModalidade[mod] = porModalidade[mod] || { modalidade: mod, min: 0, km: 0 }
        porModalidade[mod].min += s.min
        porModalidade[mod].km += km
      })
    })
    if (teve) { sessoes++; dias.add(w.d); maiorKm = Math.max(maiorKm, kmSessao) }
  })
  const r1 = v => Math.round(v * 10) / 10
  return {
    sessoes, dias: dias.size,
    totalMin: Math.round(totalMin),
    totalKm: r1(totalKm),
    maiorKm: r1(maiorKm),
    paceMedio: totalKm > 0 ? r1(minComKm / totalKm) : null, // min/km
    velocidadeMedia: minComKm > 0 ? r1(totalKm / (minComKm / 60)) : null,
    modalidades: Object.values(porModalidade)
      .map(m => ({ ...m, min: Math.round(m.min), km: r1(m.km) }))
      .sort((a, b) => b.min - a.min)
  }
}

// Zonas de intensidade sem relógio/FC: força pelo esforço registrado
// (RIR/RPE — leve RIR 4+, moderado 2–3, forte 0–1) e cardio pela
// velocidade (leve <8, moderado 8–11, forte >11 km/h). Sem registro de
// esforço, a zona de força vem vazia e a tela diz como ligar.
export function zonasIntensidade(S, j) {
  const forca = { leve: 0, moderado: 0, forte: 0, avaliadas: 0, total: 0 }
  const cardio = { leve: 0, moderado: 0, forte: 0, min: 0 }
  treinosNaJanela(S, j).forEach(w => (w.entries || []).forEach(e => {
    const ehCardio = modeOf(e) === 'cardio' || isCardio(e.id)
    ;(e.sets || []).filter(s => s.done).forEach(s => {
      if (ehCardio) {
        if (!(s.min > 0) || !(s.speed > 0)) return
        cardio.min += s.min
        cardio[s.speed < 8 ? 'leve' : s.speed <= 11 ? 'moderado' : 'forte'] += s.min
      } else {
        forca.total++
        const rir = rirOf(s)
        if (rir === null) return
        forca.avaliadas++
        forca[rir >= 4 ? 'leve' : rir >= 2 ? 'moderado' : 'forte']++
      }
    })
  }))
  const pcts = (z, total) => ['leve', 'moderado', 'forte'].map(zona => ({
    zona, valor: Math.round(z[zona]), pct: total ? Math.round(z[zona] / total * 100) : 0
  }))
  return {
    forca: { ...forca, zonas: pcts(forca, forca.avaliadas) },
    cardio: { min: Math.round(cardio.min), zonas: pcts(cardio, cardio.min) }
  }
}

// Tudo junto pro cartão, num filtro só.
export function painelResumo(S, periodo, hoje = todayISO()) {
  const j = janela(periodo, hoje)
  const rec = resumoRecuperacao(S, hoje)
  return {
    janela: j,
    volume: volumePorGrupo(S, j),
    plano: planejadoVsRealizado(S, j),
    constancia: constancia(S, j),
    carga: evolucaoCarga(S, j),
    peso: pesoMeta(S, j),
    recuperacao: rec.grupos,
    recuperacaoResumo: rec,
    prontidao: resumoProntidao(S, hoje),
    prontidaoDash: prontidaoDashboard(S, j, hoje),
    cardio: cardioResumo(S, j),
    zonas: zonasIntensidade(S, j)
  }
}
