import { describe, it, expect } from 'vitest'
import { fmtBRL, chargeText, whatsappLink, shiftMonth, statusLabel } from './billing.js'

describe('billing', () => {
  it('formata reais', () => { expect(fmtBRL(15000)).toContain('150') })
  it('texto de cobrança traz nome, valor e vencimento', () => {
    const t = chargeText({ studentName: 'Maria Silva', amountCents: 12000, dueDay: 10, month: '2026-12' })
    expect(t).toContain('Maria'); expect(t).toContain('120'); expect(t).toContain('dia 10')
  })
  it('wa.me ganha 55 e recusa número curto', () => {
    expect(whatsappLink('27999998888', 'oi')).toContain('wa.me/5527999998888')
    expect(whatsappLink('9999', 'oi')).toBeNull()
  })
  it('muda de mês virando o ano', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
  })
  it('rótulos de status', () => {
    expect(statusLabel('paid')).toBe('Pago')
    expect(statusLabel('overdue')).toBe('Atrasado')
  })
})
