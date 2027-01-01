import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { TABATA_EXERCICIOS, tabataSequencia, tabataValido, fmtTempo } from '../lib/tabata.js'
import { ALONGAMENTO_ROTINA, mesclarRotina } from '../lib/alongamento.js'
import { beep, vibrate } from '../lib/sound.js'
import { Button } from './ui.jsx'

// Tabata abdômen com temporizador e música do aparelho (arquivo local,
// não sobe pra conta) + botão da rotina de alongamento pré-corrida.
export default function TabataCard({ S }) {
  const update = useStore(s => s.update)
  const [work, setWork] = useState(20), [rest, setRest] = useState(10), [rounds, setRounds] = useState(3)
  const [idx, setIdx] = useState(-1), [left, setLeft] = useState(0), [running, setRunning] = useState(false)
  const [musicName, setMusicName] = useState(''), [volume, setVolume] = useState(0.7)
  const audioRef = useRef(null), seqRef = useRef([])
  const v = tabataValido(work, rest, rounds)
  const seq = v ? tabataSequencia(TABATA_EXERCICIOS, v.work, v.rest, v.rounds) : []
  const atual = idx >= 0 ? seqRef.current[idx] : null
  const jaTemAlong = (S.routines || []).some(r => r.id === ALONGAMENTO_ROTINA.id || r.name === ALONGAMENTO_ROTINA.name)

  useEffect(() => () => { if (audioRef.current) { audioRef.current.pause(); URL.revokeObjectURL(audioRef.current.src) } }, [])
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setLeft(l => {
      if (l > 1) { if (l <= 4) beep(S.sound, 660, 0.12); return l - 1 }
      const next = idx + 1
      if (next >= seqRef.current.length) {
        setRunning(false); setIdx(-1); beep(S.sound, 1320, 0.4); vibrate([200, 100, 200])
        if (audioRef.current) audioRef.current.pause()
        useUI.getState().toast('Tabata concluído 🔥'); return 0
      }
      setIdx(next); beep(S.sound, seqRef.current[next].fase === 'trabalho' ? 990 : 440, 0.25); vibrate(120)
      return seqRef.current[next].segundos
    }), 1000)
    return () => clearInterval(t)
  }, [running, idx, S.sound])

  const iniciar = () => {
    if (!v) { useUI.getState().toast('Confira tempos e voltas'); return }
    seqRef.current = seq; setIdx(0); setLeft(seq[0].segundos); setRunning(true)
    beep(S.sound, 990, 0.25)
    if (audioRef.current) { audioRef.current.volume = volume; audioRef.current.play().catch(() => {}) }
  }
  const pausar = () => { setRunning(r => !r); if (audioRef.current) running ? audioRef.current.pause() : audioRef.current.play().catch(() => {}) }
  const parar = () => { setRunning(false); setIdx(-1); setLeft(0); if (audioRef.current) audioRef.current.pause() }
  const escolherMusica = e => {
    const f = e.target.files?.[0]; if (!f) return
    if (audioRef.current) { audioRef.current.pause(); URL.revokeObjectURL(audioRef.current.src) }
    const a = new Audio(URL.createObjectURL(f)); a.loop = true; a.volume = volume
    audioRef.current = a; setMusicName(f.name)
  }

  return <div className="card">
    <h2>Tabata abdômen <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· temporizador + sua música</span></h2>
    <div className="small dim">{TABATA_EXERCICIOS.join(' → ')}</div>
    <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
      {[['Trabalho (s)', work, setWork], ['Descanso (s)', rest, setRest], ['Voltas', rounds, setRounds]].map(([label, val, set]) =>
        <label key={label} className="small dim" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{label}
          <input className="input" type="number" style={{ width: 84 }} value={val} disabled={idx >= 0}
            onChange={e => set(e.target.value)} /></label>)}
      <div className="small dim" style={{ alignSelf: 'flex-end' }}>
        {v ? seq.filter(s => s.fase === 'trabalho').length + ' intervalos · ' + fmtTempo(seq.reduce((a, s) => a + s.segundos, 0)) : 'tempos inválidos'}</div>
    </div>
    {atual && <div style={{ textAlign: 'center', margin: '14px 0' }}>
      <div className="small dim">Volta {atual.volta}/{v.rounds} · {atual.fase === 'trabalho' ? '🔥 TRABALHA' : '😮‍💨 DESCANSA'}</div>
      <div style={{ fontSize: 28, fontWeight: 700 }}>{atual.nome}</div>
      <div style={{ fontSize: 56, fontWeight: 800, lineHeight: 1.1 }}>{fmtTempo(left)}</div>
      {seqRef.current[idx + 1] && <div className="small dim">Depois: {seqRef.current[idx + 1].nome}</div>}
    </div>}
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
      {idx < 0
        ? <Button variant="primary" onClick={iniciar}>▶ Iniciar Tabata</Button>
        : <><Button variant="primary" onClick={pausar}>{running ? '⏸ Pausar' : '▶ Continuar'}</Button>
          <Button onClick={parar}>Parar</Button></>}
    </div>
    <div style={{ marginTop: 14 }}>
      <div className="small dim" style={{ marginBottom: 6 }}>🎵 Música a personalizar — arquivo do seu aparelho, fica só aqui, não sobe pra conta.</div>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <label className="chip" style={{ cursor: 'pointer' }}>Escolher música
          <input type="file" accept="audio/*" style={{ display: 'none' }} onChange={escolherMusica} /></label>
        {musicName && <span className="small">{musicName}</span>}
        <label className="small dim">Volume <input type="range" min="0" max="1" step="0.1" value={volume}
          onChange={e => { setVolume(+e.target.value); if (audioRef.current) audioRef.current.volume = +e.target.value }} /></label>
      </div>
    </div>
    <div style={{ marginTop: 16, borderTop: 'var(--hair) solid var(--sep)', paddingTop: 12 }}>
      <div className="small"><b>🏃 Alongamento antes de correr — 8 min</b></div>
      <div className="small dim" style={{ margin: '4px 0 8px' }}>6 alongamentos com GIF, dinâmico e sem forçar dor. Entra nas suas rotinas sem mexer na semana.</div>
      <Button size="sm" variant="primary" disabled={jaTemAlong} onClick={() => {
        let ok = false
        update(s => { const r = mesclarRotina(s.routines); s.routines = r.routines; ok = r.adicionou })
        useUI.getState().toast(ok ? 'Rotina de alongamento adicionada' : 'Já está nas suas rotinas')
      }}>{jaTemAlong ? 'Já está nas rotinas ✓' : 'Adicionar rotina de alongamento'}</Button>
    </div>
  </div>
}
