import { Suspense, lazy, useState } from 'react'
import { imgSrc, gifSrc, exName } from '../lib/exercises.js'
import { has3d } from '../lib/exercise3d/ids.js'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import Icon from './Icon.jsx'

// The 3D player (three.js + mapping + clip catalogue) is a lazy chunk: it is only
// downloaded when the user taps "View in 3D". The GIF stays the default and the
// fallback when there is no 3D clip or the 3D fails to load.
const Exercise3D = lazy(() => import('./Exercise3D.jsx'))

// Big autoplaying animation; tap toggles to the still frame. `compact` shrinks it (superset cards).
// Custom exercises have no media — the animation stays blank by design (issue #11).
// `minimizable` (workout view) adds a persistent minimize/expand control so the animation stops
// eating the screen; the chosen size is saved to settings and carries across exercises and
// future workouts (issue #12).
export default function Media({ ex, id, compact, minimizable }) {
  const [playing, setPlaying] = useState(true)
  const [view3d, setView3d] = useState(false)
  const gifSize = useStore(s => s.S.gifSize)
  const update = useStore(s => s.update)
  if (!ex.gif && !has3d(ex.id)) return null
  const mini = minimizable && gifSize === 'mini'
  const toggleSize = e => { e.stopPropagation(); update(s => { s.gifSize = mini ? 'full' : 'mini' }) }
  const show3d = view3d && has3d(ex.id) && !mini
  return (
    <>
      {show3d ? (
        <Suspense fallback={<div className="ex3d"><div className="ex3d-stage"><div className="ex3d-msg">{t('Loading 3D…')}</div></div></div>}>
          <Exercise3D ex={ex} onFail={() => setView3d(false)} />
        </Suspense>
      ) : ex.gif ? (
        <div className={'exmedia' + (compact ? ' compact' : '') + (mini ? ' mini' : '')} id={id} onClick={() => setPlaying(p => !p)}>
          <img decoding="async" src={playing ? gifSrc(ex) : imgSrc(ex)} alt={exName(ex)} />
          {minimizable && (
            <button className="giftoggle" onClick={toggleSize}>
              <Icon name={mini ? 'expand' : 'minimize'} />{mini ? t('Expand') : t('Minimize')}
            </button>
          )}
          {!mini && (
            <span className="gifhint">
              <Icon name={playing ? 'pause' : 'play'} />{playing ? t('tap to pause') : t('tap to play')}
            </span>
          )}
        </div>
      ) : null}
      {has3d(ex.id) && !mini && (
        <div className="ex3d-tabs" role="tablist" aria-label={t('Exercise view')}>
          <button role="tab" aria-selected={!show3d} className={'chip' + (!show3d ? ' on' : '')}
            onClick={() => setView3d(false)}>{t('Animation')}</button>
          <button role="tab" aria-selected={show3d} className={'chip' + (show3d ? ' on' : '')}
            onClick={() => setView3d(true)}>{t('View in 3D')}</button>
        </div>
      )}
    </>
  )
}

export function Thumb({ ex }) {
  if (!ex.img) return <div className="thumb thumb-x"><Icon name="dumbbell" /></div>
  return <img className="thumb" loading="lazy" decoding="async" src={imgSrc(ex)} alt="" />
}
