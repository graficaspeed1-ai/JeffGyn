import { describe, it, expect } from 'vitest'
import { groupOf, groupRoutines, GROUP_ORDER } from './routineGroups.js'

const r = name => ({ id: name, name, ex: [] })

describe('groupOf', () => {
  it('classifies the real library names', () => {
    expect(groupOf(r('Fullbody A — hack, supino e barra fixa (20 séries)'))).toBe('Fullbody')
    expect(groupOf(r('Fullbody B — rest-pause (20 séries)'))).toBe('Fullbody')
    expect(groupOf(r('Push — peito, ombro e tríceps (18 séries)'))).toBe('Push / Pull / Legs')
    expect(groupOf(r('PPL1 (3 dias) — SEX Legs (22 séries)'))).toBe('Push / Pull / Legs')
    expect(groupOf(r('PPL5 (+braços/abdômen, 5 dias) — SEX Braços (17 séries)'))).toBe('Push / Pull / Legs')
    expect(groupOf(r('UL1 (2 dias) — SEG Upper (18 séries)'))).toBe('Upper / Lower')
    expect(groupOf(r('UL5 (5 dias + braços) — SÁB Ombros e braços (19 séries)'))).toBe('Upper / Lower')
    expect(groupOf(r('A — Segunda: Peito e tríceps (18 séries)'))).toBe('Semana / 5 dias')
    expect(groupOf(r('C — Quarta: Perna completo (18 séries)'))).toBe('Semana / 5 dias')
    expect(groupOf(r('Perna — ranking @meutreinador (20 séries)'))).toBe('Perna')
    expect(groupOf(r('Perna 3 — Posteriores e glúteos (19 séries)'))).toBe('Perna')
    expect(groupOf(r('Costas completo A (15 séries)'))).toBe('Costas')
    expect(groupOf(r('Bíceps — Mista (10 séries)'))).toBe('Braços')
    expect(groupOf(r('Tríceps — Na polia (10 séries)'))).toBe('Braços')
  })
  it('keeps the minimalist system together', () => {
    expect(groupOf(r('Minimalista — Upper (26 séries)'))).toBe('Minimalista')
    expect(groupOf(r('Minimalista semana — Segunda (peito e tríceps) (12 séries)'))).toBe('Minimalista')
    expect(groupOf(r('Minimalista 3x — A (19 séries)'))).toBe('Minimalista')
  })
  it('ignores accents and case, unknown falls to Outros', () => {
    expect(groupOf(r('GLÚTEO isolado'))).toBe('Perna')
    expect(groupOf(r('Treino do sábado'))).toBe('Outros')
    expect(groupOf({})).toBe('Outros')
  })
})

describe('groupRoutines', () => {
  it('orders groups, sorts by name inside, omits empty, does not mutate input', () => {
    const input = [r('Perna 2'), r('Push A'), r('Perna 1'), r('Fullbody A')]
    const out = groupRoutines(input)
    expect(out.map(g => g.group)).toEqual(['Fullbody', 'Push / Pull / Legs', 'Perna'])
    expect(out[2].routines.map(x => x.name)).toEqual(['Perna 1', 'Perna 2'])
    expect(input.map(x => x.name)).toEqual(['Perna 2', 'Push A', 'Perna 1', 'Fullbody A'])
    expect(GROUP_ORDER[out.length - 1]).toBeDefined()
  })
  it('handles empty input', () => {
    expect(groupRoutines([])).toEqual([])
    expect(groupRoutines()).toEqual([])
  })
})
