import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { uid } from '../lib/format.js'
import { allExercises, exName } from '../lib/exercises.js'
import { clone, cloneRoutine, pruneWeek, customExUsedBy, newEntry, moveItem } from '../lib/adminPlan.js'
import { confirmSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { SkeletonRows } from '../components/Skeleton.jsx'
import { Button } from '../components/ui.jsx'
import { glyphOf, DEFAULT_GLYPH } from '../lib/glyphs.js'
import { defaultOpenIds, toggleOpenId, readStoredOpen, storeOpen, openAllIds, closeAllIds, routineSets } from '../lib/accordion.js'

// Admin-only: administrar o treino de um aluno (fichas + plano semanal).
// Salva direto no estado sincronizado do aluno (PUT /api/admin/user/plan);
// o aluno recebe na próxima abertura/sincronização do app dele.
const DAYS = [
  { id: 1, name: 'Segunda' }, { id: 2, name: 'Terça' }, { id: 3, name: 'Quarta' },
  { id: 4, name: 'Quinta' }, { id: 5, name: 'Sexta' }, { id: 6, name: 'Sábado' },
  { id: 0, name: 'Domingo' }
]

function Num({ label, value, onChange, step }) {
  return <label className="small" style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 62 }}>
    <span className="dim">{label}</span>
    <input className="input" type="number" inputMode="decimal" min="0" step={step || 1}
      value={value ?? ''} onChange={e => onChange(e.target.value === '' ? 0 : Number(e.target.value))} />
  </label>
}

export default function AdminStudentPlan() {
  const { id } = useParams()
  const nav = useNavigate()
  const me = useStore(s => s.user)
  const myState = useStore(s => s.S)
  const pullState = useStore(s => s.pullState)
  const toast = useUI(s => s.toast)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [routines, setRoutines] = useState([])
  const [week, setWeek] = useState({})
  const [baseTs, setBaseTs] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [pickerFor, setPickerFor] = useState(null)   // routine id com busca aberta
  const [query, setQuery] = useState('')
  const [copyFrom, setCopyFrom] = useState('')
  const [aiText, setAiText] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [pendingCustom, setPendingCustom] = useState([])
  const [openIds, setOpenIds] = useState([])
  const openKey = 'jeffgyn-admin-open-' + id
  const setOpen = next => { setOpenIds(next); storeOpen(openKey, next) }
  const toggleOpen = rid => setOpen(toggleOpenId(openIds, rid))

  const load = () => {
    setError(''); setConflict(false)
    api('/api/admin/user/plan?id=' + encodeURIComponent(id)).then(d => {
      setData(d)
      // Ficha malformada no estado do aluno (sem ex, sem nome) não pode
      // derrubar a tela: normaliza na entrada, o resto da tela assume ex[].
      const routines = (Array.isArray(d.plan?.routines) ? d.plan.routines : [])
        .filter(r => r && typeof r === 'object')
        .map(r => ({ ...r, name: typeof r.name === 'string' ? r.name : 'Treino', ex: Array.isArray(r.ex) ? r.ex.filter(e => e && typeof e === 'object' && e.id) : [] }))
      setRoutines(clone(routines))
      setWeek(clone(d.plan?.week || {}))
      setOpenIds(defaultOpenIds(routines, d.plan?.week || {}, new Date().getDay(), readStoredOpen(openKey)))
      setBaseTs(d.lastSync)
      setDirty(false)
      setPendingCustom([])
    }).catch(e => setError(e.message || 'Não foi possível carregar o aluno.'))
  }
  useEffect(load, [id])
  const catalog = useMemo(() => allExercises({ customEx: data?.plan?.customEx || [] }), [data])
  const exById = useMemo(() => Object.fromEntries(catalog.map(e => [e.id, e])), [catalog])
  if (!me?.admin) return null
  if (error) return <div className="narrow"><div className="empty">{error}</div>
    <Button onClick={() => nav('/admin')}>Voltar aos alunos</Button></div>
  if (!data) return <div className="narrow"><SkeletonRows rows={5} /></div>

  const student = data.user
  const unit = data.unit || 'kg'
  const nameOf = entryId => exById[entryId] ? exName(exById[entryId]) : entryId

  const touch = () => setDirty(true)
  const editRoutine = (rid, fn) => { setRoutines(rs => rs.map(r => r.id === rid ? fn(clone(r)) : r)); touch() }
  const editEntry = (rid, index, patch) => editRoutine(rid, r => { r.ex[index] = { ...r.ex[index], ...patch }; return r })

  const addRoutine = () => {
    const r = { id: uid(), name: 'Novo treino', emoji: DEFAULT_GLYPH, ex: [] }
    setRoutines(rs => [...rs, r]); setOpen([...openIds, r.id]); touch()
  }
  const deleteRoutine = r => confirmSheet({
    title: 'Excluir “' + r.name + '”?',
    message: 'A ficha sai do plano de ' + student.name + ' ao salvar. Treinos já registrados continuam no histórico.',
    confirmText: 'Excluir', danger: true,
    onConfirm: () => {
      setRoutines(rs => { const next = rs.filter(x => x.id !== r.id); setWeek(w => pruneWeek(w, next)); return next })
      touch()
    }
  })
  const duplicateRoutine = r => { const c = cloneRoutine(r, ' (cópia)'); setRoutines(rs => [...rs, c]); setOpen([...openIds, c.id]); touch() }

  const copyMine = () => {
    const mine = (myState.routines || []).find(r => r.id === copyFrom)
    if (!mine) return
    const copied = cloneRoutine(mine)
    setRoutines(rs => [...rs, copied]); setOpen([...openIds, copied.id])
    const extras = customExUsedBy(mine, myState.customEx || [])
    if (extras.length) setPendingCustom(list => [...list, ...extras.filter(x => !list.some(y => y.id === x.id))])
    setCopyFrom(''); touch()
    toast('“' + mine.name + '” copiado para ' + student.name + '. Salve para enviar.')
  }

  const generateAI = async () => {
    if (!aiText.trim()) return
    setAiBusy(true)
    try {
      const result = await api('/api/ai/workout', {
        method: 'POST',
        body: JSON.stringify({
          instructions: aiText,
          days: [],
          profile: data.profile || {},
          catalog: catalog.map(ex => ({ id: ex.id, name: ex.n, muscle: ex.bp, equipment: ex.eq }))
        })
      })
      const r = { id: uid(), name: result.routine.name, emoji: DEFAULT_GLYPH, notes: result.routine.notes || '', ex: result.routine.ex }
      setRoutines(rs => [...rs, r]); setOpen([...openIds, r.id]); touch(); setAiText('')
      toast('Treino de IA criado para ' + student.name + '. Confira e salve.')
    } catch (e) { toast(e.message || 'Não foi possível gerar o treino.', 'error') }
    finally { setAiBusy(false) }
  }

  const save = async () => {
    setBusy(true)
    try {
      const r = await api('/api/admin/user/plan', {
        method: 'PUT',
        body: JSON.stringify({
          id: student.id, baseTs,
          plan: { routines, week: pruneWeek(week, routines), customExAdd: pendingCustom }
        })
      })
      setBaseTs(r.ts); setDirty(false); setPendingCustom([]); setConflict(false)
      if (student.id === me.id) pullState()
      toast('Treino de ' + student.name + ' salvo e sincronizado.')
    } catch (e) {
      if (e.status === 409) setConflict(true)
      toast(e.message || 'Não foi possível salvar.', 'error')
    } finally { setBusy(false) }
  }

  const back = () => {
    if (!dirty) return nav('/admin')
    confirmSheet({
      title: 'Sair sem salvar?',
      message: 'As alterações no treino de ' + student.name + ' ainda não foram salvas.',
      confirmText: 'Sair sem salvar', danger: true, onConfirm: () => nav('/admin')
    })
  }

  const results = query.trim()
    ? catalog.filter(e => exName(e).toLowerCase().includes(query.trim().toLowerCase()) || e.n.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 30)
    : []

  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" onClick={back} aria-label="Voltar"><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginLeft: 8 }}>
        <h1 style={{ margin: 0 }}>Treino de {student.name}</h1>
        <div className="sub">{student.email || 'aluno'}{student.disabled ? ' · conta desativada' : ''} · {dirty ? 'alterações não salvas' : 'salvo e sincronizado'}</div>
      </div>
    </div>

    {conflict && <div className="card" style={{ borderColor: 'var(--red)', marginBottom: 12 }}>
      <div className="small" style={{ marginBottom: 8 }}>O aluno sincronizou dados novos depois que você abriu este plano. Recarregue para não apagar nada dele — suas alterações atuais serão descartadas.</div>
      <Button size="sm" variant="tinted" onClick={load}>Recarregar plano do aluno</Button>
    </div>}

    <h4 className="sec">Plano semanal</h4>
    <div className="card" style={{ marginBottom: 14 }}>
      {DAYS.map(d => <div key={d.id} className="row between" style={{ gap: 10, padding: '6px 0' }}>
        <span className="small" style={{ fontWeight: 600, minWidth: 72 }}>{d.name}</span>
        <select className="input" style={{ flex: 1 }} value={week[d.id] || ''}
          onChange={e => { setWeek(w => { const next = { ...w }; if (e.target.value) next[d.id] = e.target.value; else delete next[d.id]; return next }); touch() }}>
          <option value="">Descanso</option>
          {routines.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </div>)}
    </div>

    <div className="row between" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
      <h4 className="sec" style={{ margin: 0 }}>Fichas de treino</h4>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {routines.length > 1 && <>
          <Button size="sm" variant="tinted" icon="chevronUp" disabled={!openIds.length}
            onClick={() => setOpen(closeAllIds())}>Minimizar todas</Button>
          <Button size="sm" variant="tinted" icon="chevronDown" disabled={openIds.length >= routines.length}
            onClick={() => setOpen(openAllIds(routines))}>Expandir todas</Button>
        </>}
        <Button size="sm" variant="tinted" icon="plus" onClick={addRoutine}>Nova ficha</Button>
      </div>
    </div>

    {!routines.length && <div className="empty">Este aluno ainda não tem fichas. Crie uma, copie um treino seu ou gere com IA.</div>}

    {routines.map(r => { const opened = openIds.includes(r.id); return <div className="card" key={r.id} style={{ marginBottom: 12 }}>
      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
        <input className="input" style={{ flex: 1, fontWeight: 600, minWidth: 0 }} value={r.name} maxLength={60}
          onChange={e => editRoutine(r.id, x => { x.name = e.target.value; return x })} />
        <Button size="sm" variant="tinted" icon={opened ? 'chevronUp' : 'chevronDown'} onClick={() => toggleOpen(r.id)}
          aria-expanded={opened} aria-label={(opened ? 'Minimizar ' : 'Expandir ') + r.name}
          style={{ flexShrink: 0, minHeight: 40 }}>{opened ? 'Minimizar' : 'Expandir'}</Button>
      </div>
      <div className="small dim" style={{ margin: '6px 0 4px', cursor: 'pointer', padding: '4px 0' }} onClick={() => toggleOpen(r.id)}>
        {r.ex.length} exercício(s) · {routineSets(r)} série(s){DAYS.filter(d => week[d.id] === r.id).length ? ' · ' + DAYS.filter(d => week[d.id] === r.id).map(d => d.name).join(', ') : ' · sem dia definido'}{opened ? '' : ' · toque para abrir'}
      </div>
      {opened && <>

      {r.ex.map((e, i) => {
        const ex = exById[e.id]
        const cardio = ex?.bp === 'cardio' || (e.min !== undefined && e.reps === undefined && e.sec === undefined)
        return <div key={i} style={{ padding: '10px 0', borderTop: '1px solid var(--sep)' }}>
          <div className="row between" style={{ gap: 8 }}>
            <div className="tt capitalize" style={{ flex: 1 }}>{i + 1}. {nameOf(e.id)}</div>
            <button className="iconbtn" aria-label="Subir" style={{ width: 30, height: 28 }} onClick={() => editRoutine(r.id, x => { x.ex = moveItem(x.ex, i, -1); return x })}><Icon name="chevronUp" /></button>
            <button className="iconbtn" aria-label="Descer" style={{ width: 30, height: 28 }} onClick={() => editRoutine(r.id, x => { x.ex = moveItem(x.ex, i, 1); return x })}><Icon name="chevronDown" /></button>
            <button className="iconbtn" aria-label="Remover exercício" style={{ width: 30, height: 28, color: 'var(--red)' }}
              onClick={() => editRoutine(r.id, x => { x.ex.splice(i, 1); return x })}><Icon name="trash" /></button>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <Num label="Séries" value={e.sets} onChange={v => editEntry(r.id, i, { sets: v })} />
            {cardio ? <>
              <Num label="Minutos" value={e.min} onChange={v => editEntry(r.id, i, { min: v })} />
              <Num label="Velocidade" value={e.speed} step="0.5" onChange={v => editEntry(r.id, i, { speed: v })} />
            </> : e.mode === 'time' ? <>
              <Num label="Segundos" value={e.sec} onChange={v => editEntry(r.id, i, { sec: v })} />
              <Num label={'Carga (' + unit + ')'} value={e.weight} step="0.5" onChange={v => editEntry(r.id, i, { weight: v })} />
            </> : <>
              <Num label="Repetições" value={e.reps} onChange={v => editEntry(r.id, i, { reps: v })} />
              <Num label={'Carga (' + unit + ')'} value={e.weight} step="0.5" onChange={v => editEntry(r.id, i, { weight: v })} />
            </>}
            <Num label="Descanso (s)" value={e.rest ?? 90} onChange={v => editEntry(r.id, i, { rest: v })} />
          </div>
        </div>
      })}

      {pickerFor === r.id ? <div style={{ marginTop: 10 }}>
        <input className="input" autoFocus placeholder="Buscar exercício…" value={query} onChange={e => setQuery(e.target.value)} />
        <div className="list" style={{ marginTop: 8 }}>
          {results.map(ex => <div key={ex.id} className="item" onClick={() => {
            editRoutine(r.id, x => { x.ex.push(newEntry(ex)); return x })
            setPickerFor(null); setQuery('')
          }}>
            <div className="grow"><div className="tt capitalize">{exName(ex)}</div>
              <div className="ss capitalize">{ex.tg || ex.bp} · {ex.eq}</div></div>
            <Icon name="plus" className="chev" />
          </div>)}
          {query.trim() && !results.length && <div className="empty small">Nenhum exercício encontrado.</div>}
        </div>
        <Button size="sm" variant="tinted" onClick={() => { setPickerFor(null); setQuery('') }}>Cancelar busca</Button>
      </div> : <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <Button size="sm" variant="tinted" icon="plus" onClick={() => setPickerFor(r.id)}>Adicionar exercício</Button>
        <Button size="sm" variant="tinted" onClick={() => duplicateRoutine(r)}>Duplicar ficha</Button>
        <Button size="sm" variant="tinted" icon="trash" onClick={() => deleteRoutine(r)}>Excluir ficha</Button>
        <Button size="sm" variant="tinted" icon="chevronUp" onClick={() => toggleOpen(r.id)}>Minimizar</Button>
      </div>}
      </>}
    </div> })}

    <div className="card" style={{ marginBottom: 12 }}>
      <h3 style={{ marginTop: 0 }}>Copiar um treino meu</h3>
      <div className="small dim" style={{ marginBottom: 8 }}>Envia uma cópia de uma ficha sua para {student.name}. A sua continua igual.</div>
      <div className="row" style={{ gap: 8 }}>
        <select className="input" style={{ flex: 1 }} value={copyFrom} onChange={e => setCopyFrom(e.target.value)}>
          <option value="">Escolha uma ficha sua…</option>
          {(myState.routines || []).map(r => <option key={r.id} value={r.id}>{r.name} ({(r.ex || []).length} ex.)</option>)}
        </select>
        <Button size="sm" variant="primary" disabled={!copyFrom} onClick={copyMine}>Copiar</Button>
      </div>
      {!(myState.routines || []).length && <div className="small dim" style={{ marginTop: 8 }}>Você ainda não tem fichas no seu plano.</div>}
    </div>

    <div className="card" style={{ marginBottom: 16 }}>
      <h3 style={{ marginTop: 0 }}>Criar treino com IA para o aluno</h3>
      <textarea className="input" rows="3" value={aiText} onChange={e => setAiText(e.target.value)}
        placeholder="Ex.: fullbody avançado, segunda, quarta e sexta, foco em força…"
        style={{ width: '100%', resize: 'vertical' }} />
      <Button block variant="primary" icon="sparkles" disabled={aiBusy || !aiText.trim()} onClick={generateAI}>
        {aiBusy ? 'Criando treino…' : 'Gerar treino com IA'}</Button>
    </div>

    <Button block variant="primary" icon="check" busy={busy} disabled={!dirty} onClick={save}>
      {busy ? 'Salvando…' : dirty ? 'Salvar e sincronizar com o aluno' : 'Tudo salvo'}</Button>
    <div className="small dim" style={{ textAlign: 'center', marginTop: 8 }}>
      Ao salvar, o plano novo aparece no app de {student.name} na próxima abertura ou sincronização.
    </div>
  </div>
}
