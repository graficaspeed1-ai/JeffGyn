import { describe, it, expect } from 'vitest'
import {
  janela, segundaDe, volumePorGrupo, planejadoVsRealizado, constancia,
  evolucaoCarga, pesoMeta, recuperacaoPorGrupo, validarRegistroDia,
  resumoProntidao, painelResumo
} from './painel.js'

// 2026-12-30 é quarta; segunda da semana = 2026-12-28.
const HOJE = '2026-12-30'
const BENCH = '0025' // barbell bench press (peito)
const CURL = '0031'  // barbell curl (bíceps)
const treino = (d, entries) => ({ id: d, d, start: new Date(d + 'T12:00:00').getTime(), entries })
const serie = (w, r = 10) => ({ w, r, done: true })

const S = {
  unit: 'kg', targetW: 76.5,
  routines: [{ id: 'r1', name: 'A', ex: [{ id: BENCH, sets: 3 }] }],
  week: { 1: 'r1', 3: 'r1', 5: 'r1' }, // seg/qua/sex
  dayPlan: {},
  workouts: [
    treino('2026-12-07', [{ id: BENCH, sets: [serie(60), serie(60), serie(60)] }]),
    treino('2026-12-14', [{ id: BENCH, sets: [serie(65), serie(65)] }, { id: CURL, sets: [serie(20), serie(20)] }]),
    treino('2026-12-28', [{ id: BENCH, sets: [serie(70), serie(70), serie(70)] }]),
    treino('2026-12-29', [{ id: CURL, sets: [serie(22)] }])
  ],
  bodyweight: [
    { d: '2026-12-02', w: 81.5 }, { d: '2026-12-23', w: 80.5 }, { d: '2026-12-30', w: 82.15 }
  ],
  readiness: [
    { d: '2026-12-29', sono: 6.5, prontidao: 3 },
    { d: '2026-12-30', sono: 7.5, prontidao: 4 }
  ]
}

describe('janela', () => {
  it('segundaDe volta pra segunda da semana', () => {
    expect(segundaDe(HOJE)).toBe('2026-12-28')
    expect(segundaDe('2026-12-28')).toBe('2026-12-28')
  })
  it('4 semanas inclui a atual', () => {
    expect(janela(4, HOJE)).toEqual({ inicio: '2026-12-07', fim: HOJE, semanas: 4 })
    expect(janela(0, HOJE).inicio).toBeNull()
  })
})

describe('volumePorGrupo', () => {
  it('soma séries efetivas por grupo e média semanal', () => {
    const v = volumePorGrupo(S, janela(4, HOJE))
    const peito = v.grupos.find(g => g.grupo === 'chest')
    expect(peito.series).toBe(8) // 3+2+3 séries de supino
    expect(peito.porSemana).toBe(2)
    expect(v.sessoes).toBe(4)
    expect(v.seriesPorSemana).toHaveLength(4)
    expect(v.seriesPorSemana[3].sessoes).toBe(2)
  })
  it('sem treino no período, grupos vazios', () => {
    const v = volumePorGrupo({ workouts: [] }, janela(4, HOJE))
    expect(v.grupos).toEqual([])
    expect(v.sessoes).toBe(0)
  })
})

describe('planejadoVsRealizado', () => {
  it('planejado pela semana seg/qua/sex, realizado pelas sessões', () => {
    const p = planejadoVsRealizado(S, janela(4, HOJE))
    // 3 semanas cheias (9) + seg/qua da atual até hoje (2) = 11
    expect(p.planejado).toBe(11)
    expect(p.realizado).toBe(4)
    expect(p.pct).toBe(36)
    expect(p.temPlano).toBe(true)
  })
  it('semana toda em descanso: sem plano, pct nulo', () => {
    const p = planejadoVsRealizado({ ...S, week: {}, dayPlan: {} }, janela(4, HOJE))
    expect(p.temPlano).toBe(false)
    expect(p.pct).toBeNull()
  })
  it('dayPlan descanso tira o dia do planejado', () => {
    const p = planejadoVsRealizado({ ...S, dayPlan: { '2026-12-28': 'rest' } }, janela(4, HOJE))
    expect(p.planejado).toBe(10)
  })
})

describe('constancia', () => {
  it('média semanal e semanas ativas', () => {
    const c = constancia(S, janela(4, HOJE))
    expect(c.sessoes).toBe(4)
    expect(c.mediaSemana).toBe(1)
    expect(c.semanasAtivas).toBe(3) // semanas de 07, 14 e 28/12
    expect(c.pctSemanas).toBe(75)
  })
})

describe('evolucaoCarga', () => {
  it('primeira × última carga e melhor marca, mais treinado primeiro', () => {
    const e = evolucaoCarga(S, janela(4, HOJE))
    expect(e[0].id).toBe(BENCH)
    expect(e[0]).toMatchObject({ sessoes: 3, primeira: 60, ultima: 70, melhor: 70, delta: 10 })
    expect(e[1]).toMatchObject({ id: CURL, delta: 2 })
  })
  it('exercício com uma sessão só fica fora', () => {
    const e = evolucaoCarga(S, janela(1, HOJE))
    expect(e).toEqual([])
  })
})

describe('pesoMeta', () => {
  it('atual, variação, falta pra meta e caminho', () => {
    const p = pesoMeta(S, janela(4, HOJE))
    expect(p.atual).toBe(82.15)
    expect(p.variacao).toBe(1.65) // no período: 80,5 (23/12) → 82,15
    expect(p.falta).toBe(5.65)
    expect(p.pctCaminho).toBe(0) // subiu em vez de descer: 0%, sem número negativo
  })
  it('sem pesagem retorna null', () => {
    expect(pesoMeta({ bodyweight: [] }, janela(4, HOJE))).toBeNull()
  })
})

describe('recuperacaoPorGrupo', () => {
  it('dias desde o último treino do grupo, status estimado', () => {
    const r = recuperacaoPorGrupo(S, HOJE)
    const biceps = r.find(g => g.grupo === 'biceps')
    expect(biceps).toMatchObject({ ultimoTreino: '2026-12-29', dias: 1, status: 'recente' })
    const peito = r.find(g => g.grupo === 'chest')
    expect(peito).toMatchObject({ dias: 2, status: 'recuperando' })
    const nunca = r.find(g => g.grupo === 'calves')
    expect(nunca.status).toBe('sem-registro')
    expect(nunca.dias).toBeNull()
  })
})

describe('sono/prontidão', () => {
  it('valida faixas e aceita vírgula', () => {
    expect(validarRegistroDia('7,5', 4)).toMatchObject({ ok: true, sono: 7.5, prontidao: 4 })
    expect(validarRegistroDia(20, 4).ok).toBe(false)
    expect(validarRegistroDia(7, 6).ok).toBe(false)
    expect(validarRegistroDia('', '').ok).toBe(false)
    expect(validarRegistroDia('', 3).ok).toBe(true)
  })
  it('resumo com hoje e médias de 7 dias', () => {
    const r = resumoProntidao(S, HOJE)
    expect(r.hoje).toMatchObject({ sono: 7.5, prontidao: 4 })
    expect(r.mediaSono7d).toBe(7)
    expect(r.mediaProntidao7d).toBe(3.5)
  })
  it('sem registro, médias nulas sem inventar', () => {
    const r = resumoProntidao({}, HOJE)
    expect(r.hoje).toBeNull()
    expect(r.mediaSono7d).toBeNull()
  })
})

describe('painelResumo', () => {
  it('junta tudo num filtro só', () => {
    const p = painelResumo(S, 12, HOJE)
    expect(p.janela.semanas).toBe(12)
    expect(p.volume.sessoes).toBe(4)
    expect(p.peso.meta).toBe(76.5)
    expect(p.recuperacao.length).toBeGreaterThan(0)
  })
})
