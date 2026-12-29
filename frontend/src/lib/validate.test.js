import { describe, it, expect } from 'vitest'
import { emailError, nameError, passwordError, confirmError, moneyError, dueDayError, whatsappError, formatWhatsapp, rangeError } from './validate.js'

describe('validate', () => {
  it('e-mail', () => {
    expect(emailError('')).toMatch(/Informe/)
    expect(emailError('jefferson')).toMatch(/Confira/)
    expect(emailError('a@b.com')).toBe('')
  })
  it('nome e senha', () => {
    expect(nameError('J')).toMatch(/pelo menos 2/)
    expect(nameError('Jefferson')).toBe('')
    expect(passwordError('1234567')).toMatch(/faltam 1/)
    expect(passwordError('12345678')).toBe('')
    expect(confirmError('abcdefgh', 'abcdefg')).toMatch(/não conferem/)
    expect(confirmError('abcdefgh', 'abcdefgh')).toBe('')
  })
  it('mensalidade', () => {
    expect(moneyError('')).toMatch(/Informe/)
    expect(moneyError('abc')).toMatch(/Confira/)
    expect(moneyError('120,00')).toBe('')
    expect(moneyError('1.200,50')).toBe('')
    expect(dueDayError('0')).toMatch(/1 a 31/)
    expect(dueDayError('32')).toMatch(/1 a 31/)
    expect(dueDayError('10')).toBe('')
  })
  it('whatsapp opcional, formatado ao digitar', () => {
    expect(whatsappError('')).toBe('')
    expect(whatsappError('99999')).toMatch(/DDD/)
    expect(whatsappError('27 99999-8888')).toBe('')
    expect(formatWhatsapp('27999998888')).toBe('27 99999-8888')
    expect(formatWhatsapp('5527999998888')).toBe('27 99999-8888')
    expect(formatWhatsapp('27')).toBe('27')
  })
  it('faixa opcional', () => {
    expect(rangeError('', 30, 300, 'o peso')).toBe('')
    expect(rangeError('80,5', 30, 300, 'o peso')).toBe('')
    expect(rangeError('800', 30, 300, 'o peso')).toMatch(/entre 30 e 300/)
  })
})
