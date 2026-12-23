import { describe, it, expect } from 'vitest'
import { cloneRoutine, pruneWeek, customExUsedBy, newEntry, moveItem } from './adminPlan.js'

describe('adminPlan', () => {
  it('cloneRoutine gera id novo, mantém exercícios e renomeia supersets', () => {
    const r = { id: 'r1', name: 'Fullbody A', emoji: 'dumbbell', ex: [
      { id: 'a', sets: 3, reps: 10, sg: 'sg1' },
      { id: 'b', sets: 3, reps: 12, sg: 'sg1' },
      { id: 'c', sets: 4, reps: 8 }
    ] }
    const c = cloneRoutine(r, ' (cópia)')
    expect(c.id).not.toBe('r1')
    expect(c.name).toBe('Fullbody A (cópia)')
    expect(c.ex).toHaveLength(3)
    expect(c.ex[0].sg).toBeTruthy()
    expect(c.ex[0].sg).toBe(c.ex[1].sg)
    expect(c.ex[0].sg).not.toBe('sg1')
    expect(c.ex[2].sg).toBeUndefined()
    expect(r.ex[0].sg).toBe('sg1') // original intacto
  })

  it('pruneWeek mantém só dias com ficha existente', () => {
    const week = { 1: 'r1', 3: 'apagada', 5: 'r2', 9: 'r1' }
    expect(pruneWeek(week, [{ id: 'r1' }, { id: 'r2' }])).toEqual({ 1: 'r1', 5: 'r2' })
    expect(pruneWeek(null, [])).toEqual({})
  })

  it('customExUsedBy leva só os personalizados usados na ficha', () => {
    const custom = [{ id: 'c1', n: 'Meu ex' }, { id: 'c2', n: 'Outro' }]
    const routine = { ex: [{ id: 'c1' }, { id: 'bench' }] }
    expect(customExUsedBy(routine, custom)).toEqual([{ id: 'c1', n: 'Meu ex' }])
  })

  it('newEntry monta padrão de musculação, peso corporal e cardio', () => {
    expect(newEntry({ id: 'x', bp: 'chest', eq: 'barbell' }))
      .toMatchObject({ id: 'x', sets: 3, reps: 10, weight: 0, mode: 'reps' })
    expect(newEntry({ id: 'y', bp: 'back', eq: 'body weight' }).bodyweight).toBe(true)
    expect(newEntry({ id: 'z', bp: 'cardio', eq: 'machine' }))
      .toMatchObject({ id: 'z', sets: 1, min: 20, speed: 8 })
  })

  it('moveItem reordena sem sair dos limites', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
    expect(moveItem(['a', 'b'], 1, 1)).toEqual(['a', 'b'])
  })
})
