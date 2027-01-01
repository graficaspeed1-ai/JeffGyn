import { useEffect, useRef, useState } from 'react'
import { ExercisePlayer } from '../lib/exercise3d/player/index.ts'
import data from '../lib/exercise3d/map.json'
import { t } from '../lib/i18n.js'
import Icon from './Icon.jsx'

// 3D exercise player (TalktoFit 3D library, MIT — see public/LICENSE-exercise-3d.txt;
// the name/logo are not used). This whole module is loaded lazily from Media.jsx only
// when the user taps "View in 3D", so three.js, the mapping and the clip data never
// weigh on app startup. Clips stream on demand from the library's official site.
const DATA = 'https://cihataykas.github.io/talktofit-3d-exercises'

// Muscle names come from the 3D catalogue in English; translate the common ones.
const MUSCLE_PT = {
  Quads: 'Quadríceps', Glutes: 'Glúteos', Hamstrings: 'Posteriores de coxa',
  Adductors: 'Adutores', Abductors: 'Abdutores', Calves: 'Panturrilhas',
  Chest: 'Peitoral', Lats: 'Dorsais', 'Upper Back': 'Costas (parte alta)',
  'Lower Back': 'Lombar', Traps: 'Trapézio', Biceps: 'Bíceps', Triceps: 'Tríceps',
  Forearms: 'Antebraços', 'Front Delts': 'Ombro (frente)', 'Side Delts': 'Ombro (lateral)',
  'Rear Delts': 'Ombro (trás)', Core: 'Core', 'Hip Flexors': 'Flexores do quadril',
  Neck: 'Pescoço',
}

export default function Exercise3D({ ex, onFail }) {
  const canvasRef = useRef(null)
  const playerRef = useRef(null)
  const [state, setState] = useState('loading') // loading | ready | error
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [muscle, setMuscle] = useState(0)
  const [mistake, setMistake] = useState(null)
  // 3D em todos os treinos: sem clip mapeado, usa o clip mais próximo pelo
  // músculo-alvo, marcado como aproximação (nunca como exato).
  const TG_MUSCLE = { abs:'Core', waist:'Core', quads:'Quads', glutes:'Glutes', hamstrings:'Hamstrings',
    calves:'Calves', pectorals:'Chest', lats:'Lats', 'upper back':'Upper Back', spine:'Lower Back',
    traps:'Traps', biceps:'Biceps', triceps:'Triceps', forearms:'Forearms', delts:'Side Delts',
    adductors:'Adductors', abductors:'Abductors', 'cardiovascular system':'Quads', neck:'Neck' }
  let entry = data.map[ex.id]
  if (!entry) {
    const alvo = TG_MUSCLE[ex.tg] || 'Core'
    const achado = Object.entries(data.clips).find(([, c]) => c.muscles[0]?.name === alvo)
      || Object.entries(data.clips).find(([, c]) => c.muscles.some(m => m.name === alvo))
    if (achado) entry = { ttf: achado[0], tipo: 'aproximado', obs: 'Sem 3D exato deste exercício — mostrando movimento do mesmo músculo' }
  }
  const clip = entry ? data.clips[entry.ttf] : null

  useEffect(() => {
    if (!entry || !clip) { onFail && onFail(); return }
    let dead = false
    const player = new ExercisePlayer(canvasRef.current, {
      data: DATA,
      onMuscle: hit => setMuscle(m => {
        const next = hit === m ? 0 : hit
        player.select(next)
        return next
      }),
    })
    playerRef.current = player
    player.load(entry.ttf, 'male', clip.muscles.map(m => m.share))
      .then(ok => { if (!dead && ok !== false) setState('ready') })
      .catch(() => { if (!dead) setState('error') })
    return () => { dead = true; player.dispose(); playerRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ex.id])

  if (!entry || !clip) return null
  const p = () => playerRef.current
  const pickMuscle = i => { const next = muscle === i ? 0 : i; setMuscle(next); p() && p().select(next) }
  const pickMistake = m => { setMistake(m); p() && p().compare(m, true) }
  const goodForm = () => { setMistake(null); p() && p().compare(null) }

  return (
    <div className="ex3d">
      <div className="ex3d-stage">
        <canvas ref={canvasRef} aria-label={t('3D exercise — drag to rotate')} />
        {state === 'loading' && <div className="ex3d-msg">{t('Loading 3D…')}</div>}
        {state === 'error' && (
          <div className="ex3d-msg">
            <div>{t('The 3D did not load. Check your connection.')}</div>
            <button className="chip" onClick={() => onFail && onFail()}>{t('Back to animation')}</button>
          </div>
        )}
        <span className={'ex3d-tag' + (entry.tipo === 'exato' ? '' : ' approx')}>
          {entry.tipo === 'exato' ? t('Exact 3D') : t('No exact 3D — closest match')}
        </span>
      </div>
      {entry.tipo !== 'exato' && (
        <div className="small dim" style={{ margin: '6px 2px 0' }}>
          {entry.obs ? entry.obs + ' · ' : ''}3D: {clip.name}
        </div>
      )}
      <div className="ex3d-controls">
        <button className="chip" aria-pressed={playing} onClick={() => {
          if (!p()) return
          if (playing) p().pause(); else p().play()
          setPlaying(!playing)
        }}>
          <Icon name={playing ? 'pause' : 'play'} />{playing ? t('Pause') : t('Play')}
        </button>
        {[0.25, 0.5, 1].map(s => (
          <button key={s} className={'chip' + (speed === s ? ' on' : '')} aria-pressed={speed === s}
            onClick={() => { setSpeed(s); if (p()) p().speed = s }}>
            {String(s).replace('.', ',')}×
          </button>
        ))}
        <button className={'chip' + (!mistake ? ' on' : '')} aria-pressed={!mistake} onClick={goodForm}>
          {t('Good form')}
        </button>
      </div>
      {clip.mistakes.length > 0 && (
        <div className="ex3d-controls">
          {clip.mistakes.map(m => (
            <button key={m.id} className={'chip' + (mistake && mistake.id === m.id ? ' on' : '')}
              aria-pressed={!!mistake && mistake.id === m.id} onClick={() => pickMistake(m)}>
              {t('Mistake')}: {m.label}
            </button>
          ))}
        </div>
      )}
      {clip.muscles.length > 0 && (
        <div className="ex3d-controls">
          {clip.muscles.map((m, i) => (
            <button key={m.name} className={'chip' + (muscle === i + 1 ? ' on' : '')}
              aria-pressed={muscle === i + 1} onClick={() => pickMuscle(i + 1)}>
              {MUSCLE_PT[m.name] || m.name}
            </button>
          ))}
        </div>
      )}
      <div className="small dim" style={{ margin: '6px 2px 0' }}>
        {t('Drag to rotate. Movement is calculated, not filmed; muscle colour is an indication, not a measurement.')}
      </div>
    </div>
  )
}
