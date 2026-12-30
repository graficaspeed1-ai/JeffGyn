// Carrega o MediaPipe Pose (Google, gratuito) da CDN, sob demanda — só
// quando o usuário abre "Analisar vídeo" e pede a análise. O modelo roda
// 100% no aparelho: nenhum quadro do vídeo é enviado pra servidor nenhum.
// A CDN só entrega o código/modelo, igual aos GIFs dos exercícios.

const TASKS_VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs'
const WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'

let landmarkerPromise = null

export function loadPoseLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await import(/* @vite-ignore */ TASKS_VISION)
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_BASE)
      const criar = delegate => vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numPoses: 1
      })
      // GPU nem sempre existe (WebView antiga, aparelho simples): cai pra CPU.
      try { return await criar('GPU') } catch (e) { return criar('CPU') }
    })().catch(err => {
      landmarkerPromise = null // permite tentar de novo (ex.: voltou a internet)
      throw err
    })
  }
  return landmarkerPromise
}

// Processa o vídeo quadro a quadro (amostrando ~10 quadros/s) e devolve
// [{ t, landmarks }] prontos pra lib/poseAnalysis.js. onProgress(0..1).
export async function extractPoseFrames(video, { fps = 10, onProgress } = {}) {
  const landmarker = await loadPoseLandmarker()
  const duracao = video.duration
  if (!isFinite(duracao) || duracao <= 0) throw new Error('Não consegui ler a duração do vídeo.')
  const frames = []
  const passo = 1 / fps
  let ultimoTimestampMs = -1
  for (let t = 0; t <= duracao; t += passo) {
    await seekTo(video, Math.min(t, Math.max(0, duracao - 0.01)))
    // detectForVideo exige timestamp crescente em ms
    const tsMs = Math.max(ultimoTimestampMs + 1, Math.round(t * 1000))
    ultimoTimestampMs = tsMs
    let resultado = null
    try {
      resultado = landmarker.detectForVideo(video, tsMs)
    } catch (e) { /* quadro ruim: segue sem pose nele */ }
    const landmarks = resultado?.landmarks?.[0] || []
    frames.push({
      t: +t.toFixed(2),
      landmarks: landmarks.map(p => ({ x: p.x, y: p.y, visibility: p.visibility }))
    })
    if (onProgress) onProgress(Math.min(1, t / duracao))
  }
  return frames
}

function seekTo(video, t) {
  return new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return resolve()
    const timeout = setTimeout(() => { cleanup(); resolve() }, 3000)
    const onSeeked = () => { cleanup(); resolve() }
    const onError = () => { cleanup(); reject(new Error('Erro ao ler o vídeo.')) }
    const cleanup = () => {
      clearTimeout(timeout)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
    }
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError)
    video.currentTime = t
  })
}
