import { describe, it, expect } from 'vitest'
import { dedupeRoutines, countDuplicates } from './dedupe.js'

const ex = [{ id: '0743', sets: 3, reps: 10, rest: 180, note: 'hack' }]
const r = (id, name, e) => ({ id, name, emoji: 'x', ex: e })

describe('dedupeRoutines', () => {
  it('keeps first exact copy and remaps removed ids', () => {
    const out = dedupeRoutines([r('a', 'Perna', ex), r('b', 'Perna', ex), r('c', 'Perna', ex)])
    expect(out.routines.map(x => x.id)).toEqual(['a'])
    expect(out.removed).toBe(2)
    expect(out.remap).toEqual({ b: 'a', c: 'a' })
  })
  it('keeps same name with different exercises', () => {
    const other = [{ id: '0743', sets: 2, reps: 10, rest: 180, note: 'hack' }]
    const out = dedupeRoutines([r('a', 'Perna', ex), r('b', 'Perna', other)])
    expect(out.removed).toBe(0)
    expect(out.routines).toHaveLength(2)
  })
  it('ignores key order inside exercise entries', () => {
    const shuffled = [{ note: 'hack', rest: 180, reps: 10, sets: 3, id: '0743' }]
    expect(countDuplicates([r('a', 'Perna', ex), r('b', 'Perna', shuffled)])).toBe(1)
  })
  it('handles empty input', () => {
    expect(dedupeRoutines([])).toEqual({ routines: [], removed: 0, remap: {} })
  })
})
