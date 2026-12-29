import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api, isLocalUser } from '../lib/api.js'
import { Button } from './ui.jsx'
import Icon from './Icon.jsx'

// Aviso "Você recebeu um treino": só para aluno logado online. O treino
// enviado pelo admin fica pendente até Aceitar (mescla no plano, preservando
// histórico/peso/perfil) ou Recusar. "Depois" só esconde nesta sessão.
export default function WorkoutInbox() {
  const user = useStore(s => s.user)
  const pullState = useStore(s => s.pullState)
  const toast = useUI(s => s.toast)
  const [deliveries, setDeliveries] = useState([])
  const [snoozed, setSnoozed] = useState(() => new Set())
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    if (!user || isLocalUser(user)) { setDeliveries([]); return }
    api('/api/workout/inbox').then(d => setDeliveries(d.deliveries || [])).catch(() => {})
  }, [user?.id, user?.local])

  useEffect(() => {
    load()
    const iv = setInterval(load, 30000)
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => { clearInterval(iv); window.removeEventListener('focus', onFocus) }
  }, [load])

  const current = deliveries.find(d => !snoozed.has(d.id))
  if (!current) return null

  const respond = async action => {
    setBusy(true)
    try {
      await api('/api/workout/inbox/respond', { method: 'POST',
        body: JSON.stringify({ id: current.id, action }) })
      setDeliveries(list => list.filter(d => d.id !== current.id))
      if (action === 'accept') { await pullState(); toast('Treino aceito e adicionado ao seu plano.') }
      else toast('Treino recusado. Nada mudou no seu plano.')
    } catch (e) { toast(e.message || 'Não foi possível responder agora.', 'error') }
    finally { setBusy(false) }
  }

  return <div className="narrow" style={{ paddingTop: 12 }}>
    <div className="card" style={{ borderColor: 'var(--acc)', marginBottom: 0 }}>
      <h2 className="row" style={{ margin: '0 0 6px', gap: 8 }}>
        <Icon name="dumbbell" />Você recebeu um treino</h2>
      <div className="small" style={{ marginBottom: 4 }}>
        <b>{current.name}</b> — enviado por {current.fromName}.</div>
      <div className="small muted" style={{ marginBottom: 10 }}>
        {(current.routines || []).map(r => r.name + ' (' + r.count + ' ex.)').join(' · ')}
        {deliveries.length > 1 ? ' · +' + (deliveries.length - 1) + ' aguardando' : ''}</div>
      <div className="small muted" style={{ marginBottom: 12 }}>
        Ao aceitar, o treino entra no seu plano sem apagar seu histórico, peso ou perfil.</div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Button variant="primary" icon="check" disabled={busy} onClick={() => respond('accept')}>
          {busy ? 'Aguarde…' : 'Aceitar treino'}</Button>
        <Button variant="tinted" disabled={busy} onClick={() => respond('decline')}>Recusar</Button>
        <Button variant="tinted" disabled={busy}
          onClick={() => setSnoozed(s => new Set(s).add(current.id))}>Depois</Button>
      </div>
    </div>
  </div>
}
