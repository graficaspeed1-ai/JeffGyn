// Analisador de vídeo de treino — lógica pura (sem DOM, sem MediaPipe).
//
// Recebe quadros já processados pela IA de pose (33 pontos do MediaPipe Pose,
// coordenadas normalizadas 0..1) e devolve repetições, tempos de
// descida/pausa/subida, nota 0–100 por repetição e o que corrigir, em
// português simples. Tudo aproximado: câmera, ângulo e roupa mudam a medida.
// Não substitui profissional de educação física — a tela mostra esse aviso.
//
// Índices dos pontos (MediaPipe Pose):
// 11 ombro E, 12 ombro D, 13 cotovelo E, 14 cotovelo D, 15 punho E, 16 punho D,
// 23 quadril E, 24 quadril D, 25 joelho E, 26 joelho D, 27 tornozelo E, 28 tornozelo D.
//
// Em todos os exercícios suportados o ângulo principal DIMINUI no fundo do
// movimento (joelho/cotovelo/quadril flexionam), então a repetição é um vale:
// sai do topo, desce ao mínimo e volta ao topo.

export const POSE_EXERCISES = [
  {
    id: 'agachamento', nome: 'Agachamento',
    // ângulo do joelho: quadril–joelho–tornozelo
    joints: { left: [23, 25, 27], right: [24, 26, 28] },
    topAngle: 165, bottomAngle: 85, // referência de amplitude completa
    dicaFilmagem: 'Filme de lado, corpo inteiro no quadro, câmera na altura do quadril.',
    corrigir: {
      amplitude: 'Desça mais um pouco, até a coxa ficar perto de paralela ao chão.',
      descidaRapida: 'Desça mais devagar, controlando — conte 2 segundos descendo.',
      subidaRapida: 'Suba empurrando o chão, sem despencar na volta.',
      assimetria: 'Um lado desce mais que o outro: confira se os pés estão alinhados.'
    }
  },
  {
    id: 'supino', nome: 'Supino',
    // ângulo do cotovelo: ombro–cotovelo–punho
    joints: { left: [11, 13, 15], right: [12, 14, 16] },
    topAngle: 160, bottomAngle: 75,
    dicaFilmagem: 'Filme de lado, na altura do banco, pegando braço e barra inteiros.',
    corrigir: {
      amplitude: 'Desça a barra mais perto do peito, sem bater.',
      descidaRapida: 'Desça controlando, sem deixar a barra cair no peito.',
      subidaRapida: 'Suba firme, mas sem travar o cotovelo com tranco no topo.',
      assimetria: 'Um braço sobe antes do outro: confira a pegada e a carga dos dois lados.'
    }
  },
  {
    id: 'rosca', nome: 'Rosca direta',
    joints: { left: [11, 13, 15], right: [12, 14, 16] },
    topAngle: 160, bottomAngle: 45,
    dicaFilmagem: 'Filme de frente ou de lado, com tronco e braços inteiros no quadro.',
    corrigir: {
      amplitude: 'Estenda mais o braço embaixo e aperte o bíceps em cima.',
      descidaRapida: 'Desça devagar — a descida também treina.',
      subidaRapida: 'Suba sem balançar o tronco pra ajudar.',
      assimetria: 'Um braço trabalha mais que o outro: iguale o ritmo dos dois.'
    }
  },
  {
    id: 'desenvolvimento', nome: 'Desenvolvimento',
    joints: { left: [11, 13, 15], right: [12, 14, 16] },
    topAngle: 165, bottomAngle: 70,
    dicaFilmagem: 'Filme de frente, corpo inteiro, sem cortar as mãos no topo.',
    corrigir: {
      amplitude: 'Desça até a mão ficar perto da altura da orelha e estenda bem em cima.',
      descidaRapida: 'Desça controlando, sem deixar o peso cair.',
      subidaRapida: 'Suba firme, sem arquear demais as costas.',
      assimetria: 'Um lado sobe mais que o outro: confira se os dois halteres estão iguais.'
    }
  },
  {
    id: 'terra-romeno', nome: 'Terra romeno',
    // ângulo do quadril: ombro–quadril–joelho
    joints: { left: [11, 23, 25], right: [12, 24, 26] },
    topAngle: 170, bottomAngle: 80,
    dicaFilmagem: 'Filme de lado, corpo inteiro, câmera na altura do quadril.',
    corrigir: {
      amplitude: 'Empurre mais o quadril pra trás, até sentir alongar atrás da coxa.',
      descidaRapida: 'Desça devagar, com as costas retas e a barra perto da perna.',
      subidaRapida: 'Suba apertando o glúteo, sem jogar as costas pra trás no topo.',
      assimetria: 'Um lado gira mais que o outro: confira se os pés estão paralelos.'
    }
  }
]

export const poseExercise = id => POSE_EXERCISES.find(e => e.id === id) || POSE_EXERCISES[0]

// Ângulo em graus no ponto b, entre a–b e c–b. null se ponto faltando.
export function jointAngle(a, b, c) {
  if (!a || !b || !c) return null
  const v1 = { x: a.x - b.x, y: a.y - b.y }
  const v2 = { x: c.x - b.x, y: c.y - b.y }
  const n1 = Math.hypot(v1.x, v1.y), n2 = Math.hypot(v2.x, v2.y)
  if (!n1 || !n2) return null
  const cos = Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (n1 * n2)))
  return Math.acos(cos) * 180 / Math.PI
}

const visivel = p => p && (p.visibility == null || p.visibility >= 0.4)

// Série do ângulo principal: média dos lados visíveis; guarda também cada
// lado pra simetria. Quadros sem os pontos viram null (buraco), não zero.
export function angleSeries(frames, exercise) {
  return frames.map(f => {
    const lm = f.landmarks || []
    const lado = idx => {
      const [a, b, c] = idx.map(i => lm[i])
      return visivel(a) && visivel(b) && visivel(c) ? jointAngle(a, b, c) : null
    }
    const left = lado(exercise.joints.left)
    const right = lado(exercise.joints.right)
    const vals = [left, right].filter(v => v != null)
    return {
      t: f.t,
      angle: vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null,
      left, right
    }
  })
}

// Suaviza com média móvel curta e preenche buracos pequenos por interpolação.
// Buraco grande (> 0,5 s) continua null: melhor não inventar movimento.
export function smoothSeries(series, janela = 5) {
  const pts = series.map(p => ({ ...p }))
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].angle != null) continue
    let j = i - 1; while (j >= 0 && pts[j].angle == null) j--
    let k = i + 1; while (k < pts.length && pts[k].angle == null) k++
    if (j >= 0 && k < pts.length && pts[k].t - pts[j].t <= 0.5) {
      const f = (pts[i].t - pts[j].t) / (pts[k].t - pts[j].t || 1)
      pts[i].angle = pts[j].angle + (pts[k].angle - pts[j].angle) * f
    }
  }
  const metade = Math.floor(janela / 2)
  return pts.map((p, i) => {
    if (p.angle == null) return p
    const vals = []
    for (let j = Math.max(0, i - metade); j <= Math.min(pts.length - 1, i + metade); j++) {
      if (pts[j].angle != null) vals.push(pts[j].angle)
    }
    return { ...p, angle: vals.reduce((s, v) => s + v, 0) / vals.length }
  })
}

// Detecta repetições como vales do ângulo: precisa descer pelo menos
// `minAmplitude` graus abaixo do topo recente e voltar perto do topo.
// Devolve índices/tempos de início (topo), fundo e fim (topo seguinte).
export function detectReps(series, { minAmplitude = 25 } = {}) {
  const pts = series.filter(p => p.angle != null)
  if (pts.length < 5) return []
  const reps = []
  let topo = pts[0]           // maior ângulo desde o último fundo
  let fundo = null            // menor ângulo da descida atual
  let inicio = pts[0]         // ponto do topo onde a descida começou
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]
    if (!fundo) {
      if (p.angle >= topo.angle) { topo = p; inicio = p }
      else if (topo.angle - p.angle >= minAmplitude) fundo = p
    } else {
      if (p.angle < fundo.angle) fundo = p
      else if (p.angle >= topo.angle - minAmplitude * 0.35 && p.angle - fundo.angle >= minAmplitude) {
        reps.push({ inicio, fundo, fim: p, amplitude: topo.angle - fundo.angle, topoAngle: topo.angle })
        topo = p; inicio = p; fundo = null
      }
    }
  }
  return reps
}

// Tempos da repetição: descida (topo→fundo), pausa (perto do fundo) e
// subida (fundo→topo). Pausa = tempo dentro de 8° do ângulo mínimo.
export function repTempos(series, rep) {
  const dentro = series.filter(p => p.angle != null && p.t >= rep.inicio.t && p.t <= rep.fim.t)
  const limiar = rep.fundo.angle + 8
  const noFundo = dentro.filter(p => p.angle <= limiar)
  const pausa = noFundo.length > 1 ? noFundo[noFundo.length - 1].t - noFundo[0].t : 0
  const descida = Math.max(0, (noFundo[0]?.t ?? rep.fundo.t) - rep.inicio.t)
  const subida = Math.max(0, rep.fim.t - (noFundo[noFundo.length - 1]?.t ?? rep.fundo.t))
  return { descida, pausa, subida, total: rep.fim.t - rep.inicio.t }
}

const clamp01 = v => Math.max(0, Math.min(1, v))

// Nota 0–100: amplitude (50), controle do tempo (30) e simetria (20).
// Sem os dois lados visíveis, a simetria sai da conta e a nota é reescalada.
export function scoreRep({ amplitude, tempos, assimetria }, exercise) {
  const amplitudeAlvo = exercise.topAngle - exercise.bottomAngle
  const notaAmplitude = clamp01(amplitude / amplitudeAlvo)
  // Descida boa: 1–3 s. Abaixo de 0,6 s é despencar; subida boa: 0,7–2,5 s.
  const notaDescida = tempos.descida >= 1 && tempos.descida <= 3 ? 1
    : tempos.descida < 1 ? clamp01(tempos.descida / 1) : clamp01(1 - (tempos.descida - 3) / 3)
  const notaSubida = tempos.subida >= 0.7 && tempos.subida <= 2.5 ? 1
    : tempos.subida < 0.7 ? clamp01(tempos.subida / 0.7) : clamp01(1 - (tempos.subida - 2.5) / 2.5)
  const notaTempo = (notaDescida + notaSubida) / 2
  if (assimetria == null) {
    return Math.round(100 * (0.625 * notaAmplitude + 0.375 * notaTempo))
  }
  const notaSimetria = clamp01(1 - assimetria / 25) // 25° de diferença zera
  return Math.round(100 * (0.5 * notaAmplitude + 0.3 * notaTempo + 0.2 * notaSimetria))
}

// Assimetria média (graus) entre lados durante a repetição; null se um
// dos lados quase nunca esteve visível (filmagem de lado, por exemplo).
export function repAssimetria(series, rep) {
  const diffs = series
    .filter(p => p.t >= rep.inicio.t && p.t <= rep.fim.t && p.left != null && p.right != null)
    .map(p => Math.abs(p.left - p.right))
  return diffs.length >= 3 ? diffs.reduce((s, v) => s + v, 0) / diffs.length : null
}

// Altura como régua: distância cabeça–tornozelo em fração da imagem vira
// cm por unidade; estima quanto o quadril desceu no fundo (cm, aproximado).
export function escalaCm(frames, alturaCm) {
  if (!alturaCm || alturaCm < 100 || alturaCm > 230) return null
  const alturas = []
  for (const f of frames) {
    const lm = f.landmarks || []
    const nariz = lm[0], tornozelo = [lm[27], lm[28]].filter(visivel)
    if (visivel(nariz) && tornozelo.length) {
      const yTornozelo = Math.max(...tornozelo.map(p => p.y))
      if (yTornozelo - nariz.y > 0.3) alturas.push(yTornozelo - nariz.y)
    }
  }
  if (!alturas.length) return null
  alturas.sort((a, b) => a - b)
  const mediana = alturas[Math.floor(alturas.length / 2)]
  return alturaCm / mediana // cm por unidade normalizada
}

function quadrilY(f) {
  const lm = f.landmarks || []
  const qs = [lm[23], lm[24]].filter(visivel)
  return qs.length ? qs.reduce((s, p) => s + p.y, 0) / qs.length : null
}

// Análise completa. frames: [{ t (s), landmarks: [{x,y,visibility}×33] }]
export function analyzeFrames(frames, exerciseId, alturaCm = null) {
  const exercise = poseExercise(exerciseId)
  const series = smoothSeries(angleSeries(frames, exercise))
  const detectadas = detectReps(series)
  const cmPorUnidade = escalaCm(frames, alturaCm)
  const framePorTempo = t => frames.reduce((best, f) =>
    best == null || Math.abs(f.t - t) < Math.abs(best.t - t) ? f : best, null)

  const reps = detectadas.map((rep, i) => {
    const tempos = repTempos(series, rep)
    const assimetria = repAssimetria(series, rep)
    const nota = scoreRep({ amplitude: rep.amplitude, tempos, assimetria }, exercise)
    let descidaQuadrilCm = null
    if (cmPorUnidade) {
      const yTopo = quadrilY(framePorTempo(rep.inicio.t) || {})
      const yFundo = quadrilY(framePorTempo(rep.fundo.t) || {})
      if (yTopo != null && yFundo != null) descidaQuadrilCm = Math.round(Math.abs(yFundo - yTopo) * cmPorUnidade)
    }
    return {
      numero: i + 1,
      inicio: +rep.inicio.t.toFixed(2), fundo: +rep.fundo.t.toFixed(2), fim: +rep.fim.t.toFixed(2),
      amplitudeGraus: Math.round(rep.amplitude),
      anguloFundo: Math.round(rep.fundo.angle),
      tempos: {
        descida: +tempos.descida.toFixed(2), pausa: +tempos.pausa.toFixed(2),
        subida: +tempos.subida.toFixed(2), total: +tempos.total.toFixed(2)
      },
      assimetriaGraus: assimetria == null ? null : Math.round(assimetria),
      descidaQuadrilCm,
      nota
    }
  })

  const media = chave => reps.length
    ? reps.reduce((s, r) => s + chave(r), 0) / reps.length : null
  const notaMedia = media(r => r.nota)
  const amplitudeAlvo = exercise.topAngle - exercise.bottomAngle

  const correcoes = []
  if (reps.length) {
    if (media(r => r.amplitudeGraus) < amplitudeAlvo * 0.75) correcoes.push(exercise.corrigir.amplitude)
    if (media(r => r.tempos.descida) < 0.8) correcoes.push(exercise.corrigir.descidaRapida)
    if (media(r => r.tempos.subida) < 0.6) correcoes.push(exercise.corrigir.subidaRapida)
    const assims = reps.map(r => r.assimetriaGraus).filter(v => v != null)
    if (assims.length && assims.reduce((s, v) => s + v, 0) / assims.length > 12) {
      correcoes.push(exercise.corrigir.assimetria)
    }
    if (!correcoes.length) correcoes.push('Execução consistente. Mantenha esse padrão e suba a carga aos poucos.')
  }

  const quadrosComPose = frames.filter(f => (f.landmarks || []).length >= 33).length
  return {
    exercicio: exercise.id, exercicioNome: exercise.nome,
    alturaCm: alturaCm || null,
    quadros: frames.length, quadrosComPose,
    reps, totalReps: reps.length,
    notaMedia: notaMedia == null ? null : Math.round(notaMedia),
    melhorNota: reps.length ? Math.max(...reps.map(r => r.nota)) : null,
    correcoes,
    aviso: 'Medida aproximada pela câmera — não substitui um profissional de educação física.'
  }
}

// Resumo em texto pra baixar/compartilhar.
export function resumoTexto(resultado, dataISO) {
  const linhas = [
    `Análise de vídeo — ${resultado.exercicioNome}${dataISO ? ' · ' + dataISO : ''}`,
    `Repetições: ${resultado.totalReps} · Nota média: ${resultado.notaMedia ?? '—'}/100 · Melhor: ${resultado.melhorNota ?? '—'}/100`,
    ''
  ]
  for (const r of resultado.reps) {
    linhas.push(
      `Rep ${r.numero}: nota ${r.nota} · amplitude ${r.amplitudeGraus}° · ` +
      `desceu ${r.tempos.descida}s, pausa ${r.tempos.pausa}s, subiu ${r.tempos.subida}s` +
      (r.descidaQuadrilCm != null ? ` · quadril desceu ~${r.descidaQuadrilCm} cm` : '') +
      (r.assimetriaGraus != null ? ` · diferença entre lados ${r.assimetriaGraus}°` : '')
    )
  }
  if (resultado.correcoes.length) {
    linhas.push('', 'O que corrigir:', ...resultado.correcoes.map(c => '- ' + c))
  }
  linhas.push('', resultado.aviso, 'Gerado no JeffGyn — o vídeo não saiu do aparelho.')
  return linhas.join('\n')
}
