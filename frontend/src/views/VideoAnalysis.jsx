import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button, FieldError } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { SkeletonRows } from '../components/Skeleton.jsx'
import { confirmSheet } from '../sheets.jsx'
import { POSE_EXERCISES, poseExercise, analyzeFrames, resumoTexto } from '../lib/poseAnalysis.js'
import { extractPoseFrames } from '../lib/poseModel.js'
import { MOBILE, shareExport } from '../lib/mobile.js'
import { todayISO, fmtDate } from '../lib/format.js'

// Analisar vídeo: IA de pose do Google (MediaPipe, 33 pontos) rodando no
// próprio aparelho. O vídeo NÃO sobe pra servidor nenhum — a análise é
// local e só o resumo (se ele salvar) entra no estado da conta.
export default function VideoAnalysis() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)

  const [exercicio, setExercicio] = useState('agachamento')
  const [altura, setAltura] = useState(() => S.profile?.heightCm ?? 169)
  const [alturaTocada, setAlturaTocada] = useState(false)
  const [videoUrl, setVideoUrl] = useState(null)
  const [videoNome, setVideoNome] = useState('')
  const [analisando, setAnalisando] = useState(false)
  const [progresso, setProgresso] = useState(0)
  const [resultado, setResultado] = useState(null)
  const [gravando, setGravando] = useState(false)
  const videoRef = useRef(null)
  const cameraRef = useRef(null)
  const recorderRef = useRef(null)
  const streamRef = useRef(null)

  const alturaNum = Number(String(altura).replace(',', '.'))
  const alturaErro = alturaTocada && !(alturaNum >= 100 && alturaNum <= 230)
    ? 'Altura entre 100 e 230 cm — ela é a régua das medidas.' : null
  const ex = poseExercise(exercicio)
  const historico = Array.isArray(S.videoAnalyses) ? S.videoAnalyses : []

  useEffect(() => () => {
    if (videoUrl) URL.revokeObjectURL(videoUrl)
    streamRef.current?.getTracks().forEach(t => t.stop())
  }, [videoUrl])

  const escolherArquivo = file => {
    if (!file) return
    if (!file.type.startsWith('video/')) { toast('Escolha um arquivo de vídeo.', 'error'); return }
    setResultado(null)
    setVideoNome(file.name)
    setVideoUrl(URL.createObjectURL(file))
  }

  const pararCamera = () => {
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
    setGravando(false)
  }

  const gravarCamera = async () => {
    if (gravando) { recorderRef.current?.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }, audio: false
      })
      streamRef.current = stream
      if (cameraRef.current) {
        cameraRef.current.srcObject = stream
        await cameraRef.current.play()
      }
      const pedacos = []
      const rec = new MediaRecorder(stream)
      rec.ondataavailable = e => e.data.size && pedacos.push(e.data)
      rec.onstop = () => {
        pararCamera()
        const blob = new Blob(pedacos, { type: rec.mimeType || 'video/webm' })
        setResultado(null)
        setVideoNome('gravação da câmera')
        setVideoUrl(URL.createObjectURL(blob))
        toast('Vídeo gravado. Toque em Analisar.')
      }
      recorderRef.current = rec
      rec.start()
      setGravando(true)
    } catch (e) {
      toast('Não consegui abrir a câmera. Confira a permissão ou escolha um vídeo do aparelho.', 'error')
    }
  }

  const analisar = async () => {
    const video = videoRef.current
    if (!video || !videoUrl) { toast('Escolha ou grave um vídeo primeiro.', 'error'); return }
    if (alturaErro) { toast(alturaErro, 'error'); return }
    setAnalisando(true)
    setProgresso(0)
    setResultado(null)
    try {
      if (video.readyState < 1) {
        await new Promise((res, rej) => {
          video.onloadedmetadata = res
          video.onerror = () => rej(new Error('Não consegui abrir esse vídeo.'))
        })
      }
      if (video.duration > 180) {
        toast('Vídeo muito longo — use até 3 minutos, só a série.', 'error')
        return
      }
      const frames = await extractPoseFrames(video, { onProgress: setProgresso })
      const r = analyzeFrames(frames, exercicio, alturaNum)
      setResultado(r)
      if (!r.totalReps) {
        toast('Não achei repetições claras. Confira o enquadramento: ' + ex.dicaFilmagem, 'error')
      } else {
        toast(`${r.totalReps} repetições analisadas · nota média ${r.notaMedia}/100`)
      }
    } catch (e) {
      toast('A análise falhou: ' + (e?.message || 'erro inesperado') +
        ' Na primeira vez o modelo baixa da internet — confira a conexão.', 'error')
    } finally {
      setAnalisando(false)
    }
  }

  const salvar = () => {
    if (!resultado?.totalReps) return
    update(s => {
      if (!Array.isArray(s.videoAnalyses)) s.videoAnalyses = []
      s.videoAnalyses.unshift({
        id: Date.now().toString(36), d: todayISO(), ts: Date.now(),
        exercicio: resultado.exercicio, exercicioNome: resultado.exercicioNome,
        alturaCm: resultado.alturaCm, totalReps: resultado.totalReps,
        notaMedia: resultado.notaMedia, melhorNota: resultado.melhorNota,
        reps: resultado.reps, correcoes: resultado.correcoes
      })
      s.videoAnalyses = s.videoAnalyses.slice(0, 50)
    })
    toast('Análise salva no histórico')
  }

  const baixarResumo = async r => {
    const texto = resumoTexto(r, fmtDate(todayISO()))
    const nome = `analise-${r.exercicio}-${todayISO()}.txt`
    try {
      if (MOBILE) { await shareExport(texto, nome); return }
      if (navigator.share) { await navigator.share({ title: nome, text: texto }); return }
      throw new Error('sem compartilhamento')
    } catch (e) {
      if (e?.name === 'AbortError') return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }))
      a.download = nome
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    }
  }

  const apagar = item => confirmSheet({
    title: 'Apagar esta análise?',
    message: `${item.exercicioNome} · ${fmtDate(item.d)} · nota média ${item.notaMedia}/100. Não dá pra desfazer.`,
    confirmText: 'Apagar', danger: true,
    onConfirm: () => {
      update(s => { s.videoAnalyses = (s.videoAnalyses || []).filter(x => x.id !== item.id) })
      toast('Análise apagada')
    }
  })

  return (
    <>
      <div className="hdr"><div><h1>Analisar vídeo</h1>
        <div className="sub">Nota por repetição, no aparelho</div></div>
        <button className="iconbtn" onClick={() => nav('/stats')} aria-label="Voltar para Estatísticas">
          <Icon name="chevronLeft" /></button></div>
      <p className="small dim" style={{ marginTop: 6 }}>
        A IA de pose do Google marca 33 pontos do corpo em cada quadro e avalia
        cada repetição: amplitude, tempo de descida, pausa e subida, e o que corrigir.
        <strong> O vídeo não sai do aparelho</strong> — a análise roda aqui mesmo.
        Medida aproximada pela câmera: não substitui um profissional de educação física.
      </p>

      <div className="card">
        <h2>Exercício</h2>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {POSE_EXERCISES.map(e => (
            <button key={e.id} className={'btn sm ' + (exercicio === e.id ? 'primary' : 'tinted')}
              aria-pressed={exercicio === e.id} onClick={() => { setExercicio(e.id); setResultado(null) }}>
              <span>{e.nome}</span>
            </button>
          ))}
        </div>
        <p className="small dim" style={{ marginTop: 10 }}>{ex.dicaFilmagem}</p>
        <div className="row" style={{ gap: 8, alignItems: 'center', marginTop: 10 }}>
          <span className="small dim">Sua altura (cm)</span>
          <input className="input" type="number" min="100" max="230" step="1" inputMode="numeric"
            style={{ width: 110 }} value={altura} aria-invalid={!!alturaErro}
            onChange={e => { setAltura(e.target.value); setAlturaTocada(true) }} />
        </div>
        <FieldError>{alturaErro}</FieldError>
      </div>

      <div className="card">
        <h2>Vídeo da série</h2>
        {videoUrl ? (
          <video ref={videoRef} src={videoUrl} controls playsInline preload="metadata"
            style={{ width: '100%', borderRadius: 12, background: '#000' }} />
        ) : (
          <div className="small dim" style={{ padding: '18px 0', textAlign: 'center' }}>
            <Icon name="video" /> Nenhum vídeo ainda. Escolha um do aparelho ou grave agora —
            uma série só, corpo inteiro no quadro.
          </div>
        )}
        {videoNome && <p className="small dim" style={{ marginTop: 8 }}>{videoNome}</p>}
        {gravando && (
          <video ref={cameraRef} playsInline muted
            style={{ width: '100%', borderRadius: 12, background: '#000', marginTop: 10 }} />
        )}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          <label className="btn tinted" style={{ cursor: 'pointer' }}>
            <Icon name="upload" /><span>Escolher vídeo</span>
            <input type="file" accept="video/*" hidden
              onChange={e => escolherArquivo(e.target.files?.[0])} />
          </label>
          <Button variant={gravando ? 'danger' : 'tinted'} icon="video" onClick={gravarCamera}>
            {gravando ? 'Parar gravação' : 'Gravar com a câmera'}
          </Button>
          <Button variant="primary" icon="sparkles" busy={analisando}
            disabled={!videoUrl || !!alturaErro} onClick={analisar}>
            {analisando ? `Analisando… ${Math.round(progresso * 100)}%` : 'Analisar'}
          </Button>
        </div>
        {analisando && <div style={{ marginTop: 12 }}><SkeletonRows rows={3} /></div>}
      </div>

      {resultado && (
        <div className="card">
          <h2>Resultado · {resultado.exercicioNome}</h2>
          {resultado.totalReps === 0 ? (
            <p className="small dim">
              Não achei repetições claras nesse vídeo
              ({resultado.quadrosComPose} de {resultado.quadros} quadros com o corpo detectado).
              {ex.dicaFilmagem} Boa luz e roupa que contraste com o fundo ajudam.
            </p>
          ) : (<>
            <div className="row between" style={{ alignItems: 'flex-end' }}>
              <div>
                <div className="stat-v">{resultado.notaMedia}/100</div>
                <div className="small dim">nota média · melhor repetição {resultado.melhorNota}/100</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="stat-v">{resultado.totalReps}</div>
                <div className="small dim">repetições</div>
              </div>
            </div>
            <div style={{ marginTop: 14, display: 'grid', gap: 8 }}>
              {resultado.reps.map(r => (
                <div key={r.numero} className="row between" style={{ alignItems: 'center' }}>
                  <div className="small">
                    <strong>Rep {r.numero}</strong> · amplitude {r.amplitudeGraus}°
                    {r.descidaQuadrilCm != null && <> · quadril desceu ~{r.descidaQuadrilCm} cm</>}
                    <div className="dim">
                      desceu {r.tempos.descida}s · pausa {r.tempos.pausa}s · subiu {r.tempos.subida}s
                      {r.assimetriaGraus != null && <> · lados {r.assimetriaGraus}° de diferença</>}
                    </div>
                  </div>
                  <div className="stat-v" style={{ fontSize: 22 }}>{r.nota}</div>
                </div>
              ))}
            </div>
            <h3 style={{ marginTop: 16 }}>O que corrigir</h3>
            <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>
              {resultado.correcoes.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
            <p className="small dim" style={{ marginTop: 10 }}>{resultado.aviso}</p>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <Button variant="primary" size="sm" icon="check" onClick={salvar}>Salvar no histórico</Button>
              <Button variant="tinted" size="sm" icon="download" onClick={() => baixarResumo(resultado)}>
                Baixar/compartilhar resumo
              </Button>
            </div>
          </>)}
        </div>
      )}

      <div className="card">
        <h2>Análises salvas</h2>
        {historico.length === 0 ? (
          <p className="small dim">Nenhuma análise salva ainda. Analise um vídeo e toque em “Salvar no histórico”.</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {historico.map(item => (
              <div key={item.id} className="row between" style={{ alignItems: 'center' }}>
                <div className="small">
                  <strong>{item.exercicioNome}</strong> · {fmtDate(item.d)}
                  <div className="dim">
                    {item.totalReps} reps · nota média {item.notaMedia}/100 · melhor {item.melhorNota}/100
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <Button variant="tinted" size="sm" icon="download"
                    onClick={() => baixarResumo({ ...item, aviso: 'Medida aproximada pela câmera — não substitui um profissional de educação física.' })} />
                  <Button variant="danger" size="sm" icon="trash" onClick={() => apagar(item)} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
