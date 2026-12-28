import { describe, it, expect } from 'vitest'
import { relacaoCinturaAltura, taxaMetabolicaBasal, umRepMax, gastoCaminhada } from './contas.js'

describe('relacaoCinturaAltura', () => {
  it('85 cm / 169 cm = 0,50, fora do ideal', () => {
    expect(relacaoCinturaAltura(85, 169)).toEqual({ valor: 0.5, ideal: false })
  })
  it('72 cm / 174 cm = 0,41, dentro do ideal (exemplo do vídeo)', () => {
    expect(relacaoCinturaAltura(72, 174)).toEqual({ valor: 0.41, ideal: true })
  })
  it('rejeita fora das faixas', () => {
    expect(relacaoCinturaAltura('', 169)).toBeNull()
    expect(relacaoCinturaAltura(85, 99)).toBeNull()
    expect(relacaoCinturaAltura(201, 169)).toBeNull()
  })
})

describe('taxaMetabolicaBasal', () => {
  it('homem 80,5 kg, 169 cm, 51 anos = 1613 kcal; moderado ×1,55', () => {
    // 805 + 1056,25 − 255 + 5 = 1611,25 → conferir: 80,5×10=805; 169×6,25=1056,25
    const r = taxaMetabolicaBasal(80.5, 169, 51, 'homem')
    expect(r.tmb).toBe(1611)
    expect(r.total).toBe(Math.round(1611 * 1.55))
    expect(r.fator).toBe(1.55)
  })
  it('mulher subtrai 161 em vez de somar 5', () => {
    const h = taxaMetabolicaBasal(60, 165, 30, 'homem', 'sedentario')
    const m = taxaMetabolicaBasal(60, 165, 30, 'mulher', 'sedentario')
    expect(h.tmb - m.tmb).toBe(166)
    expect(m.fator).toBe(1.2)
  })
  it('rejeita sexo/atividade desconhecidos e fora das faixas', () => {
    expect(taxaMetabolicaBasal(80, 169, 51, 'x')).toBeNull()
    expect(taxaMetabolicaBasal(80, 169, 51, 'homem', 'atleta')).toBeNull()
    expect(taxaMetabolicaBasal(80, 169, 9, 'homem')).toBeNull()
    expect(taxaMetabolicaBasal(29, 169, 51, 'homem')).toBeNull()
  })
})

describe('umRepMax', () => {
  it('70 kg × 12 reps = 98 kg (Epley, exemplo do vídeo)', () => {
    expect(umRepMax(70, 12)).toEqual({ rm: 98, p90: 88.2, p80: 78.4 })
  })
  it('1 rep é a própria carga', () => {
    expect(umRepMax(100, 1).rm).toBe(100)
  })
  it('acima de 12 reps não estima', () => {
    expect(umRepMax(70, 13)).toBeNull()
    expect(umRepMax(0, 10)).toBeNull()
    expect(umRepMax(70, 0)).toBeNull()
  })
})

describe('gastoCaminhada', () => {
  it('80 kg × 5 km = 200 kcal (exemplo do vídeo)', () => {
    expect(gastoCaminhada(80, 5)).toBe(200)
    expect(gastoCaminhada('80,5', '5')).toBe(201)
  })
  it('rejeita fora das faixas', () => {
    expect(gastoCaminhada(80, 0)).toBeNull()
    expect(gastoCaminhada(80, 101)).toBeNull()
    expect(gastoCaminhada('', 5)).toBeNull()
  })
})
