import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { fmtBRL, monthLabel, statusLabel, statusColor } from '../lib/billing.js'
import Icon from '../components/Icon.jsx'
import { SkeletonRows } from '../components/Skeleton.jsx'
import { Button, FieldError } from '../components/ui.jsx'
import { rangeError } from '../lib/validate.js'

// Tela do aluno: a própria mensalidade (valor, vencimento, status, histórico)
// e a anamnese que ele responde pelo celular. O personal vê os dois no Admin.
const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo']
const EMPTY = { goal: '', injuries: '', medications: '', conditions: '', experience: '', days: [], weightKg: '', heightCm: '', notes: '' }

export default function MinhaConta() {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const toast = useUI(s => s.toast)
  const [billing, setBilling] = useState(undefined)
  const [form, setForm] = useState(EMPTY)
  const [savedAt, setSavedAt] = useState('')
  const [busy, setBusy] = useState(false)
  const [touched, setTouched] = useState({})
  const touch = k => setTouched(t => ({ ...t, [k]: true }))

  useEffect(() => {
    if (!user || user.local) { setBilling(null); return }
    api('/api/me/billing').then(r => setBilling(r.billing)).catch(() => setBilling(null))
    api('/api/me/anamnesis').then(r => {
      if (r.anamnesis) {
        setForm({ ...EMPTY, ...r.anamnesis, weightKg: r.anamnesis.weightKg ?? '', heightCm: r.anamnesis.heightCm ?? '' })
        setSavedAt(r.anamnesis.updatedAt || '')
      }
    }).catch(() => {})
  }, [])

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const toggleDay = d => setForm(f => ({ ...f, days: f.days.includes(d) ? f.days.filter(x => x !== d) : [...f.days, d] }))
  const save = async () => {
    setTouched({ weightKg: true, heightCm: true })
    if (rangeError(form.weightKg, 30, 300, 'o peso') || rangeError(form.heightCm, 100, 250, 'a altura')) return
    setBusy(true)
    const before = savedAt
    setSavedAt(new Date().toISOString()) // otimista: mostra salva na hora
    try {
      const r = await api('/api/me/anamnesis', { method: 'PUT', body: JSON.stringify(form) })
      setSavedAt(r.anamnesis.updatedAt)
      toast('Anamnese salva. Seu personal já consegue ver.')
    } catch (e) {
      setSavedAt(before)
      toast(e.message || 'Não foi possível salvar a anamnese.', 'error')
    }
    finally { setBusy(false) }
  }

  const field = (label, key, placeholder, area) => <div style={{ marginBottom: 10 }}>
    <label className="small">{label}</label>
    {area
      ? <textarea className="input" rows={2} value={form[key]} placeholder={placeholder}
          onChange={e => set(key, e.target.value)} style={{ marginTop: 5, resize: 'vertical' }} />
      : <input className="input" value={form[key]} placeholder={placeholder}
          onChange={e => set(key, e.target.value)} style={{ marginTop: 5 }} />}
  </div>

  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" onClick={() => nav('/settings')} aria-label="Voltar"><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginLeft: 8 }}><h1 style={{ margin: 0 }}>Minha mensalidade e anamnese</h1></div>
    </div>

    <div className="card" style={{ marginBottom: 12 }}>
      <h2 style={{ margin: '0 0 6px' }}>Mensalidade</h2>
      {billing === undefined && <SkeletonRows rows={2} />}
      {billing === null && <div className="small muted">
        {user?.local ? 'Entre na sua conta online para ver sua mensalidade.' : 'Seu personal ainda não cadastrou sua mensalidade.'}</div>}
      {billing && <>
        <div className="row between" style={{ alignItems: 'baseline' }}>
          <span style={{ fontSize: '1.4rem', fontWeight: 700 }}>{fmtBRL(billing.amountCents)}</span>
          <span className="tag" style={{ color: statusColor(billing.status), fontWeight: 700 }}>{statusLabel(billing.status)}</span>
        </div>
        <div className="small muted" style={{ marginTop: 4 }}>
          {monthLabel(billing.month)} · vence todo dia {billing.dueDay}
          {billing.status === 'paid' && billing.paidAt ? ' · pago em ' + new Date(billing.paidAt).toLocaleDateString('pt-BR') : ''}
        </div>
        {billing.history?.length > 0 && <>
          <h4 className="sec">Histórico</h4>
          {billing.history.map(h => <div key={h.month} className="row between small"
            style={{ padding: '7px 2px', borderBottom: '1px solid var(--sep)' }}>
            <span style={{ textTransform: 'capitalize' }}>{monthLabel(h.month)}</span>
            <span>{fmtBRL(h.amountCents)} · <b style={{ color: statusColor(h.status) }}>{statusLabel(h.status)}</b></span>
          </div>)}
        </>}
      </>}
    </div>

    <div className="card">
      <h2 style={{ margin: '0 0 6px' }}>Minha anamnese</h2>
      <div className="small muted" style={{ marginBottom: 12 }}>
        Conte como você está para o treino ser montado com segurança. Todos os campos são opcionais.
        Isto não substitui avaliação médica — se algo doer ou mudar, avise seu personal e procure um médico.
        {savedAt ? ' Última atualização: ' + new Date(savedAt).toLocaleDateString('pt-BR') + '.' : ''}
      </div>
      {field('Seu objetivo', 'goal', 'Ex.: perder peso, ganhar força, saúde')}
      {field('Lesões ou dores', 'injuries', 'Ex.: joelho direito, lombar…', true)}
      {field('Doenças ou condições de saúde', 'conditions', 'Ex.: pressão alta, diabetes…', true)}
      {field('Medicamentos que usa', 'medications', 'Ex.: nome e dose, se quiser informar', true)}
      <div style={{ marginBottom: 10 }}>
        <label className="small">Experiência com treino</label>
        <select className="input" value={form.experience} onChange={e => set('experience', e.target.value)} style={{ marginTop: 5 }}>
          <option value="">Escolha…</option>
          <option>Nunca treinei</option><option>Iniciante</option>
          <option>Intermediário</option><option>Avançado</option>
        </select>
      </div>
      <div style={{ marginBottom: 10 }}>
        <label className="small">Dias disponíveis para treinar</label>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
          {DIAS.map(d => <button key={d} className={'tag' + (form.days.includes(d) ? ' acc' : '')}
            style={{ padding: '7px 11px', cursor: 'pointer' }} onClick={() => toggleDay(d)}>{d}</button>)}
        </div>
      </div>
      <div className="row" style={{ gap: 10 }}>
        <div style={{ flex: 1 }}>
          <label className="small">Peso (kg)</label>
          <input className="input" inputMode="decimal" value={form.weightKg} placeholder="Ex.: 80,5"
            onChange={e => set('weightKg', e.target.value)} onBlur={() => touch('weightKg')}
            aria-invalid={touched.weightKg && !!rangeError(form.weightKg, 30, 300, 'o peso')} style={{ marginTop: 5 }} />
          {touched.weightKg && <FieldError>{rangeError(form.weightKg, 30, 300, 'o peso')}</FieldError>}
        </div>
        <div style={{ flex: 1 }}>
          <label className="small">Altura (cm)</label>
          <input className="input" inputMode="numeric" value={form.heightCm} placeholder="Ex.: 169"
            onChange={e => set('heightCm', e.target.value)} onBlur={() => touch('heightCm')}
            aria-invalid={touched.heightCm && !!rangeError(form.heightCm, 100, 250, 'a altura')} style={{ marginTop: 5 }} />
          {touched.heightCm && <FieldError>{rangeError(form.heightCm, 100, 250, 'a altura')}</FieldError>}
        </div>
      </div>
      {field('Algo mais que seu personal deva saber', 'notes', 'Opcional', true)}
      <Button block variant="primary" icon="check" busy={busy} disabled={user?.local} onClick={save}>
        {busy ? 'Salvando…' : 'Salvar anamnese'}</Button>
      {user?.local && <div className="small muted" style={{ marginTop: 8 }}>
        Entre na sua conta online para salvar a anamnese para o seu personal ver.</div>}
    </div>
  </div>
}
