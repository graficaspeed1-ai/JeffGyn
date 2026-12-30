import { describe, it, expect } from 'vitest'
import {
  jointAngle, angleSeries, detectReps, scoreRep, analyzeFrames, resumoTexto, poseExercise
} from './poseAnalysis.js'

// Quadro sintético de agachamento: joelho fixo, quadril acima, tornozelo
// girando em volta do joelho para o ângulo pedido. Os dois lados iguais,
// salvo `assimetria` (graus a menos no lado direito).
function quadroAgachamento(t, angulo, assimetria = 0) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }))
  const montar = (quadril, joelho, tornozelo, ang, dx) => {
    const rad = ang * Math.PI / 180
    lm[quadril] = { x: 0.5 + dx, y: 0.4, visibility: 0.95 }
    lm[joelho] = { x: 0.5 + dx, y: 0.6, visibility: 0.95 }
    lm[tornozelo] = {
      x: 0.5 + dx + 0.2 * Math.sin(rad),
      y: 0.6 - 0.2 * Math.cos(rad),
      visibility: 0.95
    }
  }
  montar(23, 25, 27, angulo, -0.03)
  montar(24, 26, 28, angulo - assimetria, 0.03)
  lm[0] = { x: 0.5, y: 0.08, visibility: 0.95 } // nariz p/ escala da altura
  return { t, landmarks: lm }
}

// Série de repetições: topo → fundo → topo, descida/subida lineares.
function serieReps({ reps = 3, topo = 170, fundo = 80, descida = 1.5, pausa = 0.3, subida = 1.2, assimetria = 0 } = {}) {
  const frames = []
  const fps = 10
  let t = 0
  const empurrar = (dur, de, para) => {
    const passos = Math.max(1, Math.round(dur * fps))
    for (let i = 0; i < passos; i++) {
      frames.push(quadroAgachamento(t, de + (para - de) * (i / passos), assimetria))
      t += 1 / fps
    }
  }
  empurrar(0.5, topo, topo)
  for (let r = 0; r < reps; r++) {
    empurrar(descida, topo, fundo)
    empurrar(pausa, fundo, fundo)
    empurrar(subida, fundo, topo)
    empurrar(0.5, topo, topo)
  }
  frames.push(quadroAgachamento(t, topo, assimetria))
  return frames
}

describe('jointAngle', () => {
  it('mede 90° e 180°', () => {
    expect(jointAngle({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(90)
    expect(jointAngle({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 0, y: -1 })).toBeCloseTo(180)
    expect(jointAngle(null, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeNull()
  })
})

describe('detectReps', () => {
  it('conta 3 repetições completas', () => {
    const ex = poseExercise('agachamento')
    const series = angleSeries(serieReps({ reps: 3 }), ex)
    expect(detectReps(series)).toHaveLength(3)
  })

  it('ignora tremida pequena (não é repetição)', () => {
    const ex = poseExercise('agachamento')
    const series = angleSeries(serieReps({ reps: 2, fundo: 160 }), ex)
    expect(detectReps(series)).toHaveLength(0)
  })
})

describe('scoreRep', () => {
  const ex = poseExercise('agachamento')
  it('amplitude completa e tempo controlado = nota alta', () => {
    const nota = scoreRep(
      { amplitude: 85, tempos: { descida: 1.5, pausa: 0.3, subida: 1.2 }, assimetria: 2 }, ex)
    expect(nota).toBeGreaterThanOrEqual(90)
  })
  it('meia amplitude e descida despencando = nota baixa', () => {
    const nota = scoreRep(
      { amplitude: 35, tempos: { descida: 0.3, pausa: 0, subida: 0.4 }, assimetria: 20 }, ex)
    expect(nota).toBeLessThan(50)
  })
  it('sem simetria visível, nota continua 0–100', () => {
    const nota = scoreRep(
      { amplitude: 80, tempos: { descida: 2, pausa: 0, subida: 1 }, assimetria: null }, ex)
    expect(nota).toBeGreaterThanOrEqual(90)
    expect(nota).toBeLessThanOrEqual(100)
  })
})

describe('analyzeFrames', () => {
  it('analisa 3 reps boas de agachamento com altura como régua', () => {
    const r = analyzeFrames(serieReps({ reps: 3 }), 'agachamento', 169)
    expect(r.totalReps).toBe(3)
    expect(r.notaMedia).toBeGreaterThanOrEqual(80)
    expect(r.reps[0].amplitudeGraus).toBeGreaterThan(70)
    expect(r.reps[0].tempos.descida).toBeGreaterThan(0.8)
    expect(r.reps[0].tempos.subida).toBeGreaterThan(0.5)
    expect(r.correcoes.length).toBeGreaterThan(0)
    expect(r.aviso).toMatch(/não substitui/)
  })

  it('aponta amplitude curta e descida rápida', () => {
    const r = analyzeFrames(
      serieReps({ reps: 2, fundo: 130, descida: 0.4, pausa: 0, subida: 0.5 }), 'agachamento', 169)
    expect(r.totalReps).toBe(2)
    expect(r.correcoes.join(' ')).toMatch(/Desça mais/)
    expect(r.correcoes.join(' ')).toMatch(/devagar/)
    expect(r.notaMedia).toBeLessThan(70)
  })

  it('aponta assimetria grande entre lados', () => {
    const r = analyzeFrames(serieReps({ reps: 2, assimetria: 30 }), 'agachamento', 169)
    expect(r.correcoes.join(' ')).toMatch(/Um lado/)
  })

  it('vídeo sem pose não inventa repetição', () => {
    const frames = Array.from({ length: 30 }, (_, i) => ({ t: i / 10, landmarks: [] }))
    const r = analyzeFrames(frames, 'rosca', 169)
    expect(r.totalReps).toBe(0)
    expect(r.notaMedia).toBeNull()
  })

  it('resumo em texto traz reps, correções e aviso', () => {
    const r = analyzeFrames(serieReps({ reps: 1 }), 'agachamento', 169)
    const txt = resumoTexto(r, '30/12/2026')
    expect(txt).toMatch(/Agachamento/)
    expect(txt).toMatch(/Rep 1: nota/)
    expect(txt).toMatch(/não substitui/)
    expect(txt).toMatch(/não saiu do aparelho/)
  })
})
