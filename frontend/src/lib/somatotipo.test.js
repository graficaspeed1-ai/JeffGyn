import { describe, it, expect } from 'vitest'
import { PERGUNTAS, resultadoQuiz, tituloResultado, RESSALVAS } from './somatotipo.js'

const tudo = (punho, contorno, volume, tendencia, atletico = 'nao', objetivo = 'massa') =>
  ({ punho, contorno, volume, tendencia, atletico, objetivo })

describe('quiz somatotipo', () => {
  it('tem teste do punho, aparência e objetivo', () => {
    expect(PERGUNTAS.map(p => p.id)).toEqual(['punho', 'contorno', 'volume', 'tendencia', 'atletico', 'objetivo'])
  })

  it('ectomorfo puro: dedos sobrepõem e contorno linear', () => {
    const r = resultadoQuiz(tudo('sobrepoe', 'linear', 'menor', 'dificil-ganhar'))
    expect(r.predominante).toBe('ecto')
    expect(r.distribuicao).toEqual({ ecto: 100, meso: 0, endo: 0 })
    expect(r.atletico).toBe(false)
    expect(tituloResultado(r)).toContain('ectomorfo')
  })

  it('mesomorfo atlético: atlético é descrição, tendência continua meso', () => {
    const r = resultadoQuiz(tudo('encosta', 'ombros', 'relevo', 'responde', 'sim', 'forca'))
    expect(r.predominante).toBe('meso')
    expect(r.atletico).toBe(true)
    expect(r.objetivo).toBe('forca')
    expect(tituloResultado(r)).toContain('Atlético')
  })

  it('endomorfo puro', () => {
    const r = resultadoQuiz(tudo('nao-alcanca', 'arredondado', 'maior', 'facil-ganhar', 'nao', 'gordura'))
    expect(r.predominante).toBe('endo')
    expect(r.distribuicao.endo).toBe(100)
  })

  it('mistura devolve distribuição, não rótulo fechado', () => {
    const r = resultadoQuiz(tudo('sobrepoe', 'ombros', 'relevo', 'facil-ganhar'))
    expect(r.pontos).toEqual({ ecto: 1, meso: 2, endo: 1 })
    expect(r.distribuicao).toEqual({ ecto: 25, meso: 50, endo: 25 })
  })

  it('resposta faltando ou inválida não gera resultado', () => {
    expect(resultadoQuiz(null)).toBeNull()
    expect(resultadoQuiz({ punho: 'sobrepoe' })).toBeNull()
    expect(resultadoQuiz(tudo('x', 'linear', 'menor', 'dificil-ganhar'))).toBeNull()
  })

  it('ressalvas dos slides presentes', () => {
    const txt = RESSALVAS.join(' ')
    expect(txt).toContain('não um tipo fixo')
    expect(txt).toContain('punho não determina')
    expect(txt).toContain('não mede metabolismo nem define seu treino')
    expect(txt).toContain('não um quarto somatotipo')
    expect(txt).toContain('objetivo orienta a ficha')
  })
})
