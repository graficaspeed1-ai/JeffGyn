import { describe, it, expect } from 'vitest'
import { calcMacros, formulaTexto } from './macros.js'

describe('calcMacros', () => {
  it('recomposição segue a fórmula do vídeo (80,5 kg)', () => {
    expect(calcMacros(80.5, 'recomposicao')).toEqual({
      kcal: 2818, proteina: 161, gordura: 72, fibra: 40, carboidrato: 362
    })
  })
  it('ganho de massa: peso × 40 kcal, carboidrato é o restante', () => {
    const m = calcMacros(80, 'ganho')
    expect(m.kcal).toBe(3200)
    expect(m.proteina).toBe(160)
    expect(m.gordura).toBe(72)
    expect(m.fibra).toBe(40)
    // (3200 − 160×4 − 72×9) / 4 = 478
    expect(m.carboidrato).toBe(478)
  })
  it('perda de gordura: peso × 27 kcal, proteína × 2,2', () => {
    const m = calcMacros(80, 'perda')
    expect(m.kcal).toBe(2160)
    expect(m.proteina).toBe(176)
    expect(m.gordura).toBe(64)
    expect(m.fibra).toBe(40)
    // (2160 − 176×4 − 64×9) / 4 = 220
    expect(m.carboidrato).toBe(220)
  })
  it('aceita peso como texto e rejeita fora de 30–250 kg', () => {
    expect(calcMacros('80', 'ganho')).not.toBeNull()
    expect(calcMacros(29.9, 'ganho')).toBeNull()
    expect(calcMacros(250.1, 'ganho')).toBeNull()
    expect(calcMacros('', 'ganho')).toBeNull()
    expect(calcMacros(NaN, 'ganho')).toBeNull()
  })
  it('objetivo desconhecido retorna null', () => {
    expect(calcMacros(80, 'manutencao')).toBeNull()
  })
  it('formulaTexto mostra o multiplicador de cada linha', () => {
    expect(formulaTexto('recomposicao', 'kcal')).toBe('peso × 35')
    expect(formulaTexto('recomposicao', 'gordura')).toBe('peso × 0,9')
    expect(formulaTexto('perda', 'proteina')).toBe('peso × 2,2')
    expect(formulaTexto('ganho', 'carboidrato')).toBe('restante das calorias')
    expect(formulaTexto('recomposicao', 'carboidrato')).toBe('peso × 4,5')
  })
})
