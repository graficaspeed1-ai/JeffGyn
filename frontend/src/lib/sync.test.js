import { describe, it, expect } from 'vitest'
import { retryDelayMs, syncLabel } from './sync.js'

describe('sync', () => {
  it('nova tentativa com espera crescente e teto', () => {
    expect(retryDelayMs(0)).toBe(5000)
    expect(retryDelayMs(1)).toBe(15000)
    expect(retryDelayMs(2)).toBe(30000)
    expect(retryDelayMs(3)).toBe(60000)
    expect(retryDelayMs(9)).toBe(60000)
  })
  it('rótulo só quando há algo a dizer', () => {
    expect(syncLabel('idle')).toBe('')
    expect(syncLabel('pending')).toMatch(/Salvo neste aparelho/)
    expect(syncLabel('error')).toMatch(/tentar de novo/)
  })
})
