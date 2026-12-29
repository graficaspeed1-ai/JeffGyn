import { describe, it, expect } from 'vitest'
import { enqueueToast, dismissToast, toastDuration, MAX_TOASTS } from './toast.js'

describe('toast queue', () => {
  it('stacks up to the max, dropping the oldest', () => {
    let q = []
    for (let i = 1; i <= 5; i++) q = enqueueToast(q, { id: i, msg: 'm' + i })
    expect(q).toHaveLength(MAX_TOASTS)
    expect(q.map(x => x.msg)).toEqual(['m3', 'm4', 'm5'])
  })
  it('a repeated message refreshes instead of duplicating', () => {
    const q = enqueueToast([{ id: 1, msg: 'Salvo' }, { id: 2, msg: 'Outro' }], { id: 3, msg: 'Salvo' })
    expect(q.map(x => x.id)).toEqual([2, 3])
  })
  it('dismiss removes only the tapped toast', () => {
    expect(dismissToast([{ id: 1 }, { id: 2 }], 1).map(x => x.id)).toEqual([2])
  })
  it('errors stay longer than confirmations, long text gets more time', () => {
    expect(toastDuration('Erro', 'error')).toBeGreaterThan(toastDuration('Ok'))
    expect(toastDuration('x'.repeat(120))).toBeGreaterThan(toastDuration('Ok'))
    expect(toastDuration('x'.repeat(500), 'error')).toBeLessThanOrEqual(7000)
  })
})
