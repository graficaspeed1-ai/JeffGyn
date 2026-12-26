import { describe, it, expect } from 'vitest'
import { buildWorkoutDelivery } from './workoutDelivery.js'

const state = {
  routines: [
    { id: 'a', name: 'Fullbody A', emoji: 'dumbbell', ex: [{ id: 'bench', sets: 3 }, { id: 'meu1', sets: 2 }] },
    { id: 'b', name: 'Fullbody B', emoji: 'dumbbell', ex: [{ id: 'squat', sets: 4 }] },
    { id: 'c', name: 'Fora da semana', emoji: 'dumbbell', ex: [{ id: 'row', sets: 3 }] }
  ],
  week: { 1: 'a', 3: 'b' },
  customEx: [{ id: 'meu1', n: 'Meu exercício' }, { id: 'outro', n: 'Outro' }]
}

describe('buildWorkoutDelivery', () => {
  it('ficha única: cópia com id novo e personalizado usado junto', () => {
    const d = buildWorkoutDelivery(state, 'a')
    expect(d.name).toBe('Fullbody A')
    expect(d.plan.routines).toHaveLength(1)
    expect(d.plan.routines[0].id).not.toBe('a')
    expect(d.plan.week).toEqual({})
    expect(d.plan.customExAdd.map(x => x.id)).toEqual(['meu1'])
    expect(state.routines[0].id).toBe('a') // original intacto
  })

  it('plano semanal: só fichas da semana, dias remapeados', () => {
    const d = buildWorkoutDelivery(state, 'week')
    expect(d.plan.routines.map(r => r.name)).toEqual(['Fullbody A', 'Fullbody B'])
    expect(Object.keys(d.plan.week).sort()).toEqual(['1', '3'])
    expect(d.plan.week[1]).toBe(d.plan.routines[0].id)
    expect(d.plan.week[3]).toBe(d.plan.routines[1].id)
    expect(d.name).toContain('Plano semanal')
  })

  it('seleção inválida ou semana vazia retorna null', () => {
    expect(buildWorkoutDelivery(state, 'nada')).toBeNull()
    expect(buildWorkoutDelivery({ routines: [], week: {} }, 'week')).toBeNull()
    expect(buildWorkoutDelivery(null, 'week')).toBeNull()
  })
})
