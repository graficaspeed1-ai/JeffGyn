import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { todayISO } from '../lib/format.js'
import { metaAnualResumo, metaValida } from '../lib/metaAnual.js'
import { Button } from './ui.jsx'

// Pontos da meta anual: grade do ano, ponto acende só com sessão real.
export default function MetaAnualCard({ S }) {
  const update = useStore(s => s.update)
  const hoje = todayISO(), ano = Number(hoje.slice(0, 4))
  const r = metaAnualResumo(S, ano, hoje)
  const [meta, setMeta] = useState(String(r.meta))
  const salvar = () => {
    const m = metaValida(meta)
    if (!m) { useUI.getState().toast('Meta entre 1 e 366 treinos'); return }
    update(s => { s.annualGoal = { meta: m, ts: Date.now() } })
    useUI.getState().toast('Meta anual salva: ' + m + ' treinos')
  }
  return <div className="card">
    <h2>Meta anual em pontos <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· {ano}</span></h2>
    <div className="row between" style={{ alignItems: 'flex-end' }}>
      <div><div className="stat-v">{r.sessoes}/{r.meta}</div>
        <div className="small dim">treinos · {r.pct}% da meta · {r.diasAcesos} dias acesos</div></div>
      <div style={{ textAlign: 'right' }}><div className="stat-v">{r.faltam}</div>
        <div className="small dim">faltam{r.faltam ? ' · ritmo ' + String(r.ritmoSemana).replace('.', ',') + '/semana' : ' · meta fechada 🎉'}</div></div>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,10px)', gap: 3, margin: '12px 0' }} aria-label={'Grade de ' + r.totalDias + ' dias'}>
      {r.grade.map(g => <span key={g.d} title={g.d + (g.sessoes ? ' · ' + g.sessoes + ' treino(s)' : '')}
        style={{ width: 10, height: 10, borderRadius: '50%',
          background: g.treinou ? 'var(--green,#30d158)' : g.futuro ? 'var(--surface-2)' : 'var(--sep)',
          outline: g.hoje ? '2px solid var(--yellow)' : 'none' }} />)}
    </div>
    <div className="small dim">Cada ponto é um dia do ano. Acende só quando você registra treino de verdade — nada inventado. Padrão 156 = 3×/semana.</div>
    <div className="row" style={{ gap: 8, alignItems: 'center', marginTop: 10 }}>
      <span className="small dim">Meta do ano</span>
      <input className="input" type="number" min="1" max="366" style={{ width: 90 }} value={meta}
        onChange={e => setMeta(e.target.value)} />
      <Button size="sm" variant="primary" onClick={salvar}>Salvar meta</Button>
    </div>
  </div>
}
