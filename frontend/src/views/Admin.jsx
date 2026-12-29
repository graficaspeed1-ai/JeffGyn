import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { fmtDate, fmtNum, fmtVol, fmtDur } from '../lib/format.js'
import { workoutVolume, setsDone } from '../lib/history.js'
import { confirmSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { SkeletonRows } from '../components/Skeleton.jsx'
import { Button, PasswordField, FieldError } from '../components/ui.jsx'
import { passwordError, moneyError, dueDayError, whatsappError, formatWhatsapp } from '../lib/validate.js'
import { buildWorkoutDelivery } from '../lib/workoutDelivery.js'
import { fmtBRL, monthLabel, statusLabel, statusColor, chargeText, whatsappLink, shiftMonth, thisMonth } from '../lib/billing.js'

// Admin-only operator dashboard (owner passkey + admin flag; guarded again server-side).
// Deliberately English-only — it isn't part of the translated end-user surface, so it stays
// out of the per-language string packs.

const rel = ts => {
  if (!ts) return 'never'
  const s = Math.max(0, (Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return Math.floor(s / 60) + 'm ago'
  if (s < 86400) return Math.floor(s / 3600) + 'h ago'
  return Math.floor(s / 86400) + 'd ago'
}
const dur = ms => { const m = Math.max(0, Math.floor(ms / 60000)); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60) + 'm' }

function UserDetail({ id, onChanged, close }) {
  const [d, setD] = useState(null)
  const [newPassword, setNewPassword] = useState('')
  const [pwTouched, setPwTouched] = useState(false)
  const [pwBusy, setPwBusy] = useState(false)
  const [resetCode, setResetCode] = useState('')
  const nav = useNavigate()
  const toast = useUI(s => s.toast)
  useEffect(() => { api('/api/admin/user?id=' + encodeURIComponent(id)).then(setD).catch(e => toast(e.message, 'error')) }, [id])
  // Hooks acima do retorno antecipado: useState depois do `if (!d)` fazia o
  // React lançar "rendered more hooks" quando os dados chegavam — e como a
  // sheet vive fora do ErrorBoundary, o app inteiro ia para a tela branca.
  if (!d) return <SkeletonRows rows={3} />
  const u = d.user
  const resetPassword = () => {
    setPwTouched(true)
    if (passwordError(newPassword) || pwBusy) return
    setPwBusy(true)
    api('/api/admin/user/reset-password', { method: 'POST', body: JSON.stringify({ id: u.id, newPassword }) })
      .then(r => { setResetCode(r.recoveryCode || ''); setNewPassword(''); setPwTouched(false); toast('Senha redefinida. Passe a senha nova ao aluno fora do app.') })
      .catch(e => toast(e.message, 'error'))
      .finally(() => setPwBusy(false))
  }
  const setDisabled = disabled => {
    api('/api/admin/user/disable', { method: 'POST', body: JSON.stringify({ id: u.id, disabled }) })
      .then(() => { toast(disabled ? 'User disabled' : 'User enabled'); onChanged(); close() })
      .catch(e => toast(e.message, 'error'))
  }
  return <>
    <h3 className="capitalize">{u.name}</h3>
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', margin: '8px 0 12px' }}>
      {u.admin && <span className="tag acc">admin</span>}
      {u.disabled && <span className="tag" style={{ color: 'var(--red)' }}>disabled</span>}
      {u.invitedBy && <span className="tag">invite {u.invitedBy}</span>}
      <span className="tag">joined {u.created ? fmtDate(u.created.slice(0, 10)) : '—'}</span>
    </div>
    <div className="tiles" style={{ textAlign: 'left' }}>
      <div className="tile"><div className="l">Workouts</div><div className="v" style={{ fontSize: '1.1rem' }}>{d.workouts.length}</div></div>
      <div className="tile"><div className="l">Weigh-ins</div><div className="v" style={{ fontSize: '1.1rem' }}>{d.bodyweight.length}</div></div>
      <div className="tile"><div className="l">Routines</div><div className="v" style={{ fontSize: '1.1rem' }}>{d.routines.length}</div></div>
      <div className="tile"><div className="l">Last sync</div><div className="v" style={{ fontSize: '.95rem' }}>{rel(d.lastSync)}</div></div>
    </div>
    <button className="btn primary" style={{ margin: '12px 0 4px' }}
      onClick={() => { close(); nav('/admin/aluno/' + encodeURIComponent(u.id)) }}>
      Administrar treino deste aluno</button>
    {!u.admin && <button className={'btn ' + (u.disabled ? 'primary' : 'danger')} style={{ margin: '12px 0 4px' }}
      onClick={() => u.disabled ? setDisabled(false)
        : confirmSheet({ title: 'Disable ' + u.name + '?', message: 'They are signed out everywhere and can no longer sync or log in until re-enabled.', confirmText: 'Disable', danger: true, onConfirm: () => setDisabled(true) })}>
      {u.disabled ? 'Enable account' : 'Disable account'}</button>}
    <h4 className="sec">Redefinir senha do aluno</h4>
    <div className="dim small" style={{ marginBottom: 8, lineHeight: 1.5 }}>
      Define uma senha nova para este aluno e encerra as sessões dele. Combine a senha fora do app e peça para ele trocar depois.
    </div>
    <PasswordField placeholder="Nova senha do aluno (mín. 8)" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} onBlur={() => setPwTouched(true)} aria-invalid={pwTouched && !!passwordError(newPassword)} />
    {pwTouched && <FieldError>{passwordError(newPassword)}</FieldError>}
    <Button style={{ margin: '10px 0 4px' }} onClick={resetPassword} busy={pwBusy}>{pwBusy ? 'Redefinindo…' : 'Redefinir senha'}</Button>
    {resetCode && <div className="dim small" style={{ marginTop: 8, lineHeight: 1.6 }}>
      Novo código de recuperação do aluno (aparece só agora, passe para ele guardar): <strong style={{ userSelect: 'all' }}>{resetCode}</strong>
    </div>}

    <h4 className="sec">Mensalidade</h4>
    {d.billing ? <div className="small">{fmtBRL(d.billing.amountCents)} · vence dia {d.billing.dueDay} · <b style={{ color: statusColor(d.billing.status) }}>{statusLabel(d.billing.status)}</b> em <span style={{ textTransform: 'capitalize' }}>{monthLabel(d.billing.month)}</span></div>
      : <div className="small muted">Sem mensalidade cadastrada — cadastre no cartão Mensalidades.</div>}
    <h4 className="sec">Anamnese</h4>
    {d.anamnesis ? <div className="small" style={{ lineHeight: 1.7 }}>
      {d.anamnesis.goal && <div><b>Objetivo:</b> {d.anamnesis.goal}</div>}
      {d.anamnesis.injuries && <div><b>Lesões/dores:</b> {d.anamnesis.injuries}</div>}
      {d.anamnesis.conditions && <div><b>Condições de saúde:</b> {d.anamnesis.conditions}</div>}
      {d.anamnesis.medications && <div><b>Medicamentos:</b> {d.anamnesis.medications}</div>}
      {d.anamnesis.experience && <div><b>Experiência:</b> {d.anamnesis.experience}</div>}
      {d.anamnesis.days?.length > 0 && <div><b>Dias disponíveis:</b> {d.anamnesis.days.join(', ')}</div>}
      {(d.anamnesis.weightKg || d.anamnesis.heightCm) && <div><b>Peso/altura:</b> {d.anamnesis.weightKg ? d.anamnesis.weightKg + ' kg' : '—'} · {d.anamnesis.heightCm ? d.anamnesis.heightCm + ' cm' : '—'}</div>}
      {d.anamnesis.notes && <div><b>Observações:</b> {d.anamnesis.notes}</div>}
      <div className="muted">Atualizada em {new Date(d.anamnesis.updatedAt).toLocaleDateString('pt-BR')} · não substitui avaliação médica.</div>
    </div> : <div className="small muted">Aluno ainda não respondeu a anamnese (em Ajustes → Minha mensalidade e anamnese, no app dele).</div>}
    <h4 className="sec">Workout history</h4>
    {d.workouts.length ? <div className="list" style={{ gap: 0 }}>
      {d.workouts.slice(0, 60).map(w => <div key={w.id} className="row between" style={{ padding: '9px 2px', borderBottom: '1px solid var(--sep)' }}>
        <div><div className="small" style={{ fontWeight: 600 }}>{w.name}</div>
          <div className="dim" style={{ fontSize: '.72rem' }}>{fmtDate(w.d, true)} · {fmtDur((w.end || w.start) - w.start)} · {setsDone(w)} sets{w.prs?.length ? ' · ' + w.prs.length + ' PR' : ''}</div></div>
        <span className="small muted">{fmtVol(w.vol ?? workoutVolume(w), d.unit)}</span>
      </div>)}
    </div> : <div className="empty small">No workouts logged.</div>}
  </>
}

function InvitesCard({ invites, reload }) {
  const toast = useUI(s => s.toast)
  const gen = () => api('/api/admin/invites/new', { method: 'POST', body: '{}' })
    .then(({ invite }) => { navigator.clipboard?.writeText(invite.code).catch(() => {}); toast('Code ' + invite.code + ' created & copied'); reload() })
    .catch(e => toast(e.message, 'error'))
  const revoke = code => api('/api/admin/invites/revoke', { method: 'POST', body: JSON.stringify({ code }) })
    .then(() => { toast('Code revoked'); reload() }).catch(e => toast(e.message, 'error'))
  const open = (invites || []).filter(i => !i.usedBy)
  const used = (invites || []).filter(i => i.usedBy)
  return <div className="card">
    <div className="row between"><h2 style={{ margin: 0 }}>Invite codes</h2>
      <Button variant="primary" size="sm" onClick={gen} icon="plus">Generate</Button></div>
    <div className="small muted" style={{ margin: '6px 0 10px' }}>{open.length} unused · {used.length} redeemed</div>
    {open.map(i => <div key={i.code} className="row between" style={{ padding: '7px 2px', borderBottom: '1px solid var(--sep)' }}>
      <span style={{ fontFamily: 'ui-monospace,SFMono-Regular,Menlo,monospace', fontWeight: 500, letterSpacing: '.06em' }}
        onClick={() => { navigator.clipboard?.writeText(i.code).catch(() => {}); toast('Copied ' + i.code) }}>{i.code}</span>
      <button className="iconbtn" style={{ width: 32, height: 30, borderRadius: 8, fontSize: 15, color: 'var(--red)' }} onClick={() => revoke(i.code)} aria-label="revoke"><Icon name="trash" /></button>
    </div>)}
    {used.map(i => <div key={i.code} className="row between dim" style={{ padding: '7px 2px', fontSize: '.8rem' }}>
      <span style={{ fontFamily: 'monospace' }}>{i.code}</span><span>→ {i.usedByName || 'used'}</span>
    </div>)}
    {!open.length && !used.length && <div className="dim small">No codes yet — generate one to invite someone.</div>}
  </div>
}


// Enviar treino pelo app: admin escolhe aluno + ficha/plano semanal dele,
// revisa e envia. O treino fica pendente até o aluno aceitar no app dele.
function SendWorkoutCard({ users }) {
  const myState = useStore(s => s.S)
  const toast = useUI(s => s.toast)
  const [studentId, setStudentId] = useState('')
  const [selection, setSelection] = useState('')
  const [busy, setBusy] = useState(false)
  const students = (users || []).filter(u => !u.disabled)
  const student = students.find(u => u.id === studentId)
  const delivery = selection ? buildWorkoutDelivery(myState, selection) : null
  const send = async () => {
    if (!student || !delivery) return
    setBusy(true)
    try {
      await api('/api/admin/workout/send', { method: 'POST',
        body: JSON.stringify({ studentId: student.id, name: delivery.name, plan: delivery.plan }) })
      toast('Treino enviado para ' + student.name + '. Ele aceita no app dele.')
      setSelection('')
    } catch (e) { toast(e.message || 'Não foi possível enviar o treino.', 'error') }
    finally { setBusy(false) }
  }
  return <div className="card" style={{ marginBottom: 12 }}>
    <h2 style={{ margin: '0 0 6px' }}>Enviar treino para o aluno</h2>
    <div className="small muted" style={{ marginBottom: 10 }}>
      Escolha o aluno e um treino seu. Ele recebe o aviso no app dele e só entra no plano quando aceitar.</div>
    <label className="small">Aluno</label>
    <select className="input" value={studentId} onChange={e => setStudentId(e.target.value)} style={{ margin: '5px 0 10px' }}>
      <option value="">Escolha o aluno…</option>
      {students.map(u => <option key={u.id} value={u.id}>{u.name}{u.email ? ' (' + u.email + ')' : ''}</option>)}
    </select>
    <label className="small">Treino seu para enviar</label>
    <select className="input" value={selection} onChange={e => setSelection(e.target.value)} style={{ margin: '5px 0 10px' }}>
      <option value="">Escolha o treino…</option>
      <option value="week">Meu plano semanal completo</option>
      {(myState.routines || []).map(r => <option key={r.id} value={r.id}>{r.name} ({r.ex.length} ex.)</option>)}
    </select>
    {!(myState.routines || []).length && <div className="small dim" style={{ marginBottom: 8 }}>
      Você ainda não tem fichas no seu plano para enviar.</div>}
    {student && delivery && <div className="small" style={{ marginBottom: 10 }}>
      <b>Revisar:</b> enviar <b>{delivery.name}</b> ({delivery.plan.routines.length} ficha(s)) para <b>{student.name}</b>.
      Nada muda no plano dele até ele aceitar.</div>}
    <Button block variant="primary" icon="check" busy={busy} disabled={!student || !delivery} onClick={send}>
      {busy ? 'Enviando…' : 'Enviar treino'}</Button>
  </div>
}


// Mensalidades: valor/vencimento por aluno, marcar pago, totais do mês e
// cobrança pelo WhatsApp (abre o wa.me com texto pronto; nada é enviado
// sozinho — quem aperta enviar é o personal). Sem número, copia o texto.
function BillingCard() {
  const toast = useUI(s => s.toast)
  const [month, setMonth] = useState(thisMonth())
  const [data, setData] = useState(null)
  const [editing, setEditing] = useState('')
  const [amount, setAmount] = useState('')
  const [dueDay, setDueDay] = useState('10')
  const [whats, setWhats] = useState('')
  const [touched, setTouched] = useState({})
  const [savingId, setSavingId] = useState('')
  const touch = k => setTouched(t => ({ ...t, [k]: true }))
  const load = m => api('/api/admin/billing?month=' + m).then(setData).catch(e => toast(e.message, 'error'))
  useEffect(() => { load(month) }, [month])
  const openEdit = st => {
    setTouched({})
    setEditing(st.id)
    setAmount(st.billing ? String(st.billing.amountCents / 100).replace('.', ',') : '')
    setDueDay(String(st.billing?.dueDay || 10))
    setWhats(st.billing?.whatsapp || '')
  }
  const save = async st => {
    setTouched({ amount: true, dueDay: true, whats: true })
    if (moneyError(amount) || dueDayError(dueDay) || whatsappError(whats) || savingId) return
    setSavingId(st.id)
    try {
      await api('/api/admin/billing', { method: 'PUT',
        body: JSON.stringify({ studentId: st.id, amount, dueDay: Number(dueDay), whatsapp: whats }) })
      toast('Mensalidade de ' + st.name + ' salva.'); setEditing(''); load(month)
    } catch (e) { toast(e.message || 'Não foi possível salvar.', 'error') }
    finally { setSavingId('') }
  }
  const togglePaid = async st => {
    // Interface otimista: marca na hora; se o servidor recusar, volta atrás e avisa.
    const next = st.billing.status === 'paid' ? 'pending' : 'paid'
    const before = data
    setData(d => d && ({ ...d, students: d.students.map(x => x.id === st.id
      ? { ...x, billing: { ...x.billing, status: next } } : x) }))
    try {
      await api('/api/admin/billing/payment', { method: 'POST',
        body: JSON.stringify({ studentId: st.id, month, status: next }) })
      load(month)
    } catch (e) {
      setData(before)
      toast(e.message || 'Não foi possível marcar. Voltou ao que estava.', 'error')
    }
  }
  const charge = st => {
    const text = chargeText({ studentName: st.name, amountCents: st.billing.amountCents, dueDay: st.billing.dueDay, month })
    const link = whatsappLink(st.billing.whatsapp, text)
    if (link) window.open(link, '_blank', 'noopener')
    else { navigator.clipboard?.writeText(text).catch(() => {}); toast('Sem WhatsApp cadastrado: texto de cobrança copiado.') }
  }
  return <div className="card" style={{ marginBottom: 12 }}>
    <div className="row between">
      <h2 style={{ margin: 0 }}>Mensalidades</h2>
      <div className="row" style={{ gap: 6, alignItems: 'center' }}>
        <button className="iconbtn" style={{ width: 30, height: 30 }} onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mês anterior"><Icon name="chevronLeft" /></button>
        <span className="small" style={{ textTransform: 'capitalize', fontWeight: 600 }}>{monthLabel(month)}</span>
        <button className="iconbtn" style={{ width: 30, height: 30, transform: 'scaleX(-1)' }} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Próximo mês"><Icon name="chevronLeft" /></button>
      </div>
    </div>
    {data && <div className="tiles" style={{ margin: '12px 0', textAlign: 'left' }}>
      <div className="tile"><div className="l">A receber</div><div className="v" style={{ fontSize: '1rem' }}>{fmtBRL(data.totals.expectedCents)}</div></div>
      <div className="tile"><div className="l">Recebido</div><div className="v" style={{ fontSize: '1rem', color: 'var(--green)' }}>{fmtBRL(data.totals.receivedCents)}</div></div>
      <div className="tile"><div className="l">Falta</div><div className="v" style={{ fontSize: '1rem' }}>{fmtBRL(data.totals.pendingCents)}</div></div>
    </div>}
    {!data && <SkeletonRows rows={3} />}
    {data && !data.students.length && <div className="small muted">Nenhum aluno cadastrado ainda.</div>}
    {(data?.students || []).map(st => <div key={st.id} style={{ padding: '10px 2px', borderBottom: '1px solid var(--sep)', opacity: st.disabled ? .55 : 1 }}>
      <div className="row between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div className="small" style={{ fontWeight: 600 }}>{st.name}
            {!st.anamnesisFilled && <span className="tag" style={{ marginLeft: 6 }}>sem anamnese</span>}</div>
          <div className="dim" style={{ fontSize: '.75rem' }}>
            {st.billing ? fmtBRL(st.billing.amountCents) + ' · vence dia ' + st.billing.dueDay + ' · ' : 'sem mensalidade · '}
            {st.billing && <b style={{ color: statusColor(st.billing.status) }}>{statusLabel(st.billing.status)}</b>}
          </div>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {st.billing && <Button size="sm" variant={st.billing.status === 'paid' ? 'tinted' : 'primary'} onClick={() => togglePaid(st)}>
            {st.billing.status === 'paid' ? 'Desmarcar pago' : 'Marcar pago'}</Button>}
          {st.billing && st.billing.status !== 'paid' && <Button size="sm" variant="tinted" onClick={() => charge(st)}>Cobrar no WhatsApp</Button>}
          <Button size="sm" variant="tinted" onClick={() => editing === st.id ? setEditing('') : openEdit(st)}>
            {st.billing ? 'Editar' : 'Cadastrar'}</Button>
        </div>
      </div>
      {editing === st.id && <div style={{ marginTop: 10 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <label className="small" style={{ flex: '1 1 110px' }}>Valor (R$)
            <input className="input" inputMode="decimal" placeholder="Ex.: 120,00" value={amount}
              onChange={e => setAmount(e.target.value)} onBlur={() => touch('amount')} aria-invalid={touched.amount && !!moneyError(amount)} style={{ marginTop: 5 }} />
            {touched.amount && <FieldError>{moneyError(amount)}</FieldError>}</label>
          <label className="small" style={{ flex: '0 1 90px' }}>Vence dia
            <input className="input" inputMode="numeric" type="number" min="1" max="31" value={dueDay}
              onChange={e => setDueDay(e.target.value)} onBlur={() => touch('dueDay')} aria-invalid={touched.dueDay && !!dueDayError(dueDay)} style={{ marginTop: 5 }} />
            {touched.dueDay && <FieldError>{dueDayError(dueDay)}</FieldError>}</label>
          <label className="small" style={{ flex: '1 1 150px' }}>WhatsApp (DDD + número)
            <input className="input" inputMode="tel" placeholder="Ex.: 27 99999-8888" value={whats}
              onChange={e => setWhats(formatWhatsapp(e.target.value))} onBlur={() => touch('whats')} aria-invalid={touched.whats && !!whatsappError(whats)} style={{ marginTop: 5 }} />
            {touched.whats && <FieldError>{whatsappError(whats)}</FieldError>}</label>
        </div>
        <Button size="sm" variant="primary" style={{ marginTop: 10 }} busy={savingId === st.id} onClick={() => save(st)}>{savingId === st.id ? 'Salvando…' : 'Salvar mensalidade'}</Button>
      </div>}
      {st.billing?.history?.length > 0 && <div className="dim" style={{ fontSize: '.72rem', marginTop: 6 }}>
        Histórico: {st.billing.history.slice(0, 6).map(h => monthLabel(h.month) + ' ' + statusLabel(h.status).toLowerCase()).join(' · ')}</div>}
    </div>)}
  </div>
}

function AIKeyCard() {
  const providers = [
    { id: 'openai', name: 'OpenAI', model: 'gpt-4o-mini', hint: 'Chave da OpenAI' },
    { id: 'gemini', name: 'Google Gemini', model: 'gemini-3.8-flash', hint: 'Chave do Google AI Studio' },
    { id: 'anthropic', name: 'Anthropic Claude', model: 'claude-3-5-haiku-latest', hint: 'Chave da Anthropic' },
    { id: 'openrouter', name: 'OpenRouter', model: 'openai/gpt-4o-mini', hint: 'Chave do OpenRouter' },
  ]
  const [provider, setProvider] = useState('openai')
  const [model, setModel] = useState('gpt-4o-mini')
  const [key, setKey] = useState('')
  const [configured, setConfigured] = useState({})
  const [activeProvider, setActiveProvider] = useState('openai')
  const [busy, setBusy] = useState(false)
  const toast = useUI(s => s.toast)
  const selected = providers.find(p => p.id === provider) || providers[0]
  const load = () => api('/api/admin/settings/ai-keys').then(r => {
    setConfigured(r.configured || {}); setActiveProvider(r.activeProvider || 'openai')
    setProvider(r.activeProvider || 'openai')
    const active = providers.find(p => p.id === (r.activeProvider || 'openai'))
    setModel(r.models?.[r.activeProvider] || active?.model || 'gpt-4o-mini')
  }).catch(e => toast(e.message, 'error'))
  useEffect(() => { load() }, [])
  const choose = value => {
    setProvider(value)
    const item = providers.find(p => p.id === value)
    setModel(item?.model || '')
    setKey('')
  }
  const save = async () => {
    if (!key.trim()) return toast('Insira a chave da API.')
    setBusy(true)
    try {
      const r = await api('/api/admin/settings/ai-keys', { method: 'PUT', body: JSON.stringify({ provider, apiKey: key.trim(), model: model.trim(), activate: true }) })
      setConfigured(r.configured || {}); setActiveProvider(provider); setKey('')
      toast('Chave salva com segurança e provedor ativado.')
    } catch (e) { toast(e.message || 'Não foi possível salvar a chave.', 'error') }
    finally { setBusy(false) }
  }
  const activate = async () => {
    setBusy(true)
    try {
      const r = await api('/api/admin/settings/ai-keys', { method: 'PUT', body: JSON.stringify({ provider, activate: true, model: model.trim() }) })
      setConfigured(r.configured || {}); setActiveProvider(provider)
      toast('Provedor de IA ativado.')
    } catch (e) { toast(e.message || 'Não foi possível ativar o provedor.', 'error') }
    finally { setBusy(false) }
  }
  const remove = async () => {
    setBusy(true)
    try {
      const r = await api('/api/admin/settings/ai-keys', { method: 'PUT', body: JSON.stringify({ provider, apiKey: '', remove: true }) })
      setConfigured(r.configured || {}); setKey('')
      if (activeProvider === provider) setActiveProvider(r.activeProvider || 'openai')
      toast('Chave removida.')
    } catch (e) { toast(e.message || 'Não foi possível remover a chave.', 'error') }
    finally { setBusy(false) }
  }
  return <div className="card" style={{ marginBottom: 12 }}>
    <h2 style={{ margin: '0 0 6px' }}>Chaves de APIs de inteligência artificial</h2>
    <div className="small muted" style={{ marginBottom: 12 }}>Somente administradores podem cadastrar chaves. A chave fica guardada com segurança e nunca aparece novamente na tela.</div>
    <label className="small">Provedor de IA</label>
    <select className="input" value={provider} onChange={e => choose(e.target.value)} style={{ margin: '5px 0 10px' }}>
      {providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
    <div className="row between small" style={{ marginBottom: 8 }}>
      <span>{selected.name}</span><span className="tag">{configured[provider] ? 'Chave cadastrada' : 'Sem chave'}</span>
    </div>
    <label className="small">Modelo</label>
    <input className="input" value={model} onChange={e => setModel(e.target.value)} placeholder={selected.model} style={{ margin: '5px 0 10px' }} />
    <label className="small">Chave da API</label>
    <PasswordField autoComplete="off" value={key} onChange={e => setKey(e.target.value)} placeholder={selected.hint} showLabel="Mostrar chave da API" hideLabel="Ocultar chave da API" />
    <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
      <Button variant="primary" size="sm" onClick={save} busy={busy} disabled={!key.trim()}>Salvar e ativar</Button>
      {configured[provider] && <Button size="sm" variant="tinted" onClick={activate} busy={busy}>Usar este provedor</Button>}
      {configured[provider] && <Button size="sm" variant="tinted" onClick={remove} busy={busy}>Remover chave</Button>}
    </div>
    <div className="small muted" style={{ marginTop: 10 }}>Provedor em uso: {providers.find(p => p.id === activeProvider)?.name || activeProvider}.</div>
  </div>
}

export default function Admin() {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const toast = useUI(s => s.toast)
  const openSheet = useUI(s => s.openSheet)
  const [users, setUsers] = useState(null)
  const [invites, setInvites] = useState(null)
  const [inviteOnly, setInviteOnly] = useState(false)
  const [search, setSearch] = useState('')

  const loadUsers = () => api('/api/admin/users').then(d => { setUsers(d.users); setInviteOnly(d.invite_only) }).catch(e => toast(e.message || 'Failed to load', 'error'))
  const loadInvites = () => api('/api/admin/invites').then(d => setInvites(d.invites)).catch(() => {})
  // poll every 15s so the "training now" section stays live without a manual refresh
  useEffect(() => { if (!user?.admin) return; loadUsers(); loadInvites(); const iv = setInterval(loadUsers, 15000); return () => clearInterval(iv) }, [])
  if (!user?.admin) return null

  const openUser = id => openSheet(close => <UserDetail id={id} onChanged={loadUsers} close={close} />)
  const liveUsers = (users || []).filter(u => u.live)
  const activeCount = (users || []).filter(u => u.lastSync && Date.now() - u.lastSync < 7 * 86400000).length
  const disabledCount = (users || []).filter(u => u.disabled).length

  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" onClick={() => nav('/settings')} aria-label="Back"><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginLeft: 8 }}><h1 style={{ margin: 0 }}>Admin</h1>
        <div className="sub">{users ? users.length + ' users · ' + activeCount + ' active this week' : 'Loading…'}</div></div>
      <button className="iconbtn" onClick={() => { loadUsers(); loadInvites() }} aria-label="refresh">↻</button>
    </div>

    <div className="tiles" style={{ marginBottom: 12 }}>
      <div className="tile"><div className="l">Users</div><div className="v">{users ? users.length : '—'}</div></div>
      <div className="tile"><div className="l">Training now</div><div className="v" style={{ color: liveUsers.length ? 'var(--acc)' : undefined }}>{users ? liveUsers.length : '—'}</div></div>
      <div className="tile"><div className="l">Active 7d</div><div className="v">{users ? activeCount : '—'}</div></div>
      <div className="tile"><div className="l">Disabled</div><div className="v">{users ? disabledCount : '—'}</div></div>
    </div>

    {!users && <div className="card" style={{ marginBottom: 12 }}><SkeletonRows rows={4} /></div>}
    {liveUsers.length > 0 && <div className="card" style={{ borderColor: 'var(--acc)' }}>
      <h2 className="row" style={{ margin: '0 0 8px', gap: 6 }}><Icon name="dot" style={{ fontSize: 10, color: 'var(--green)' }} />Training now</h2>
      {liveUsers.map(u => <div key={u.id} className="row between" style={{ padding: '8px 2px', borderBottom: '1px solid var(--sep)' }} onClick={() => openUser(u.id)}>
        <div><div className="small" style={{ fontWeight: 600 }}>{u.name}</div>
          <div className="dim" style={{ fontSize: '.72rem' }}>{u.live.name} · ex {u.live.exIdx}/{u.live.exTotal} · {u.live.setsDone}/{u.live.setsTotal} sets</div></div>
        <span className="tag acc">{dur(Date.now() - u.live.startedAt)}</span>
      </div>)}
    </div>}

    <SendWorkoutCard users={users} />

    <BillingCard />

    <AIKeyCard />

    <InvitesCard invites={invites} reload={loadInvites} />

    <h4 className="sec">Alunos — administrar treinos</h4>
    <div className="small muted" style={{ marginBottom: 8 }}>Toque num aluno para abrir e editar as fichas e o plano semanal dele.</div>
    <input className="input" placeholder="Buscar aluno por nome ou e-mail…" value={search}
      onChange={e => setSearch(e.target.value)} style={{ marginBottom: 10 }} />
    <div className="list">
      {(users || [])
        .filter(u => !search.trim() || (u.name + ' ' + (u.email || '')).toLowerCase().includes(search.trim().toLowerCase()))
        .map(u => <div key={u.id} className="item" onClick={() => openUser(u.id)} style={u.disabled ? { opacity: .55 } : null}>
        <div className="grow"><div className="tt">{u.live && <Icon name="dot" style={{ fontSize: 9, color: 'var(--green)', display: 'inline-block', marginRight: 5 }} />}{u.name} {u.admin && <span className="tag acc" style={{ marginLeft: 4 }}>admin</span>}{u.disabled && <span className="tag" style={{ marginLeft: 4, color: 'var(--red)' }}>off</span>}</div>
          <div className="ss">{(u.email ? u.email + ' · ' : '') + (u.routines || 0) + ' ficha(s) · ' + (u.live ? 'training now · ' + u.live.name : u.workouts + ' workouts' + (u.lastWorkout ? ' · last ' + fmtDate(u.lastWorkout) : '') + ' · synced ' + rel(u.lastSync))}</div></div>
        {u.hasPush && <Icon name="bell" title="push enabled" style={{ fontSize: 15, color: 'var(--label-3)' }} />}<Icon name="chevronRight" className="chev" />
      </div>)}
      {users && !users.length && <div className="empty">Nenhum aluno ainda.</div>}
      {users && users.length > 0 && search.trim() && !(users || []).some(u => (u.name + ' ' + (u.email || '')).toLowerCase().includes(search.trim().toLowerCase())) &&
        <div className="empty">Nenhum aluno encontrado.</div>}
    </div>
  </div>
}
