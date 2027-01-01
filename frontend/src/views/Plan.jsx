import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { DAYN, uid, exCount } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { dayAssignSheet, loadStarterPlan, planToolsSheet, confirmSheet } from '../sheets.jsx'
import { dedupeRoutines, countDuplicates } from '../lib/dedupe.js'
import { groupRoutines } from '../lib/routineGroups.js'
import { useUI } from '../store/useUI.js'
import Icon from '../components/Icon.jsx'
import { Button } from '../components/ui.jsx'
import { glyphOf, DEFAULT_GLYPH } from '../lib/glyphs.js'
import { exOr, exName } from '../lib/exercises.js'
import { exLine } from '../lib/history.js'
import { api } from '../lib/api.js'
import { allExercises } from '../lib/exercises.js'
import { deleteRoutineFromState } from '../lib/routineAdmin.js'
import { defaultOpenIds, toggleOpenId, readStoredOpen, storeOpen, openAllIds, closeAllIds, routineSets } from '../lib/accordion.js'

export default function Plan() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const user = useStore(s => s.user)
  const [section, setSection] = useState('plan')
  const [openIds, setOpenIds] = useState(() => defaultOpenIds(S.routines, S.week, new Date().getDay(), readStoredOpen('jeffgyn-plan-open')))
  const [aiInstructions, setAiInstructions] = useState('')
  const [aiDays, setAiDays] = useState([])
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState('')
  const [aiDraft, setAiDraft] = useState(null)

  const dupCount = countDuplicates(S.routines)
  const grouped = groupRoutines(S.routines)
  const removeDuplicates = () => confirmSheet({
    title: 'Remover treinos duplicados?',
    message: dupCount + ' cópia(s) idêntica(s) serão removidas, mantendo uma de cada treino. Sua semana não muda.',
    confirmText: 'Remover duplicadas', danger: true,
    onConfirm: () => {
      update(s => {
        const out = dedupeRoutines(s.routines)
        s.routines = out.routines
        for (const d of Object.keys(s.week || {})) if (out.remap[s.week[d]]) s.week[d] = out.remap[s.week[d]]
      })
      useUI.getState().toast(dupCount + ' duplicada(s) removida(s)')
    }
  })

  const deleteRoutine = r => confirmSheet({
    title: 'Excluir o treino “' + r.name + '”?',
    message: 'Somente administrador. O treino “' + r.name + '” será excluído da lista. Dias da semana que apontam para ele viram Descanso; histórico e os outros treinos ficam preservados.',
    confirmText: 'Excluir “' + r.name + '”', danger: true,
    onConfirm: () => { update(s => deleteRoutineFromState(s, r.id)); useUI.getState().toast('Treino “' + r.name + '” excluído') }
  })

  const addRoutine = () => {
    const r = { id: uid(), name: t('New routine'), emoji: DEFAULT_GLYPH, ex: [] }
    update(s => { s.routines.push(r) })
    nav('/plan/r/' + r.id)
  }

  const daysFor = id => [1, 2, 3, 4, 5, 6, 0]
    .filter(d => S.week[d] === id)
    .map(d => t(DAYN[d]))
  const togglePreview = id => setOpenIds(current => { const next = toggleOpenId(current, id); storeOpen('jeffgyn-plan-open', next); return next })
  const setAllPreview = next => { setOpenIds(next); storeOpen('jeffgyn-plan-open', next) }
  const weekDays = [{ id: 1, name: 'Segunda' }, { id: 2, name: 'Terça' }, { id: 3, name: 'Quarta' }, { id: 4, name: 'Quinta' }, { id: 5, name: 'Sexta' }, { id: 6, name: 'Sábado' }, { id: 0, name: 'Domingo' }]
  const generateWithAI = async () => {
    setAiLoading(true); setAiError(''); setAiDraft(null)
    try {
      const catalog = allExercises(S).map(ex => ({ id: ex.id, name: ex.n, muscle: ex.bp, equipment: ex.eq }))
      const result = await api('/api/ai/workout', { method: 'POST', body: JSON.stringify({ instructions: aiInstructions, days: aiDays.map(d => weekDays.find(x => x.id === d)?.name), profile: { age: S.profile?.age || null, heightCm: S.profile?.heightCm || null, weightKg: S.profile?.weightKg || (S.bodyweight?.length ? Number((S.bodyweight[S.bodyweight.length - 1].w / (S.unit === 'lb' ? 2.20462 : 1)).toFixed(1)) : null) }, catalog }) })
      setAiDraft(result.routine)
    } catch (e) { setAiError(e.message || 'Não foi possível gerar o treino.') }
    finally { setAiLoading(false) }
  }
  const saveAIDraft = () => {
    if (!aiDraft) return
    const routine = { id: uid(), name: aiDraft.name, emoji: DEFAULT_GLYPH, ex: aiDraft.ex }
    update(s => { s.routines.push(routine); aiDays.forEach(d => { s.week[d] = routine.id }) })
    setAiDraft(null); setAiInstructions(''); setAiDays([]); setSection('ready')
  }

  return <>
    <div className="hdr">
      <div><h1>{t('Plan')}</h1><div className="sub">{t('Your weekly routine')}</div></div>
      <button className="iconbtn" onClick={planToolsSheet} aria-label={t('Share your plan')} title={t('Share your plan')}><Icon name="upload" /></button>
    </div>

    <div className="row" style={{ gap: 8, margin: '0 0 18px' }}>
      <Button size="sm" variant={section === 'plan' ? 'primary' : 'tinted'} onClick={() => setSection('plan')}>Plano semanal</Button>
      <Button size="sm" variant={section === 'ready' ? 'primary' : 'tinted'} onClick={() => setSection('ready')}>Treinos prontos</Button>
    </div>

    {section === 'plan' ? <div className="cols"><div>
      <h4 className="sec">{t('Week schedule')}</h4>
      <div className="list" style={{ display: 'flex', flexDirection: 'column' }}>
        {[1, 2, 3, 4, 5, 6, 0].map(d => {
          const r = S.routines.find(x => x.id === S.week[d])
          return <div key={d} className="item" onClick={() => dayAssignSheet(d)}>
            <div className="grow"><div className="tt">{t(DAYN[d])}</div></div>
            {r ? <span className="tag acc"><Icon name={glyphOf(r.emoji)} />{r.name}</span> : <span className="tag">{t('Rest')}</span>}
            <Icon name="chevronRight" className="chev" /></div>
        })}
      </div>
    </div><div>
      <div className="row between" style={{ marginTop: 22, marginBottom: 10 }}>
        <h4 className="sec" style={{ margin: 0 }}>{t('Routines')} ({S.routines.length})</h4>
        <div className="row" style={{ gap: 8 }}>
          {dupCount > 0 && <Button size="sm" variant="tinted" onClick={removeDuplicates}>Remover {dupCount} duplicadas</Button>}
          <Button size="sm" variant="tinted" icon="plus" onClick={addRoutine}>{t('New')}</Button>
        </div>
      </div>
      {S.routines.length ? grouped.map(({ group, routines }) => <div key={group}>
        <h4 className="sec" style={{ margin: '16px 0 8px' }}>{group} ({routines.length})</h4>
        <div className="list">{routines.map(r => <div key={r.id} className="item" onClick={() => nav('/plan/r/' + r.id)}>
          <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
          <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
          {user?.admin && <button className="iconbtn" style={{ color: 'var(--red)', flexShrink: 0 }} aria-label={'Excluir treino ' + r.name} title={'Excluir treino ' + r.name} onClick={e => { e.stopPropagation(); deleteRoutine(r) }}><Icon name="trash" /></button>}
          <Icon name="chevronRight" className="chev" /></div>)}</div>
      </div>) : <>
        <div className="empty"><div className="ico"><Icon name="clipboard" /></div>{t('No routines yet.')}<br />{t('Create one or load the starter plan.')}</div>
        <Button icon="sparkles" onClick={loadStarterPlan}>{t('Load starter plan (Push / Pull / Legs)')}</Button>
      </>}
    </div></div> : <div className="narrow">
      <div className="row between" style={{ marginBottom: 12 }}>
        <div><h3 style={{ margin: 0 }}>Treinos prontos</h3><div className="sub">Consulte suas fichas sem iniciar um treino</div></div>
        <Button size="sm" variant="tinted" icon="plus" onClick={addRoutine}>Novo treino</Button>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>Criar treino com IA</h3>
        <div className="small dim" style={{ marginBottom: 10 }}>Descreva como deseja o treino. A IA usará os exercícios disponíveis e você poderá revisar antes de salvar.</div>
        <textarea className="input" rows="4" value={aiInstructions} onChange={e => setAiInstructions(e.target.value)} placeholder="Ex.: monte um treino de hipertrofia para iniciantes, com foco em pernas e glúteos, 5 exercícios..." style={{ width: '100%', resize: 'vertical' }} />
        <div className="small" style={{ margin: '12px 0 6px', fontWeight: 600 }}>Dias da semana (opcional)</div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {weekDays.map(d => <label key={d.id} className="tag" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={aiDays.includes(d.id)} onChange={e => setAiDays(current => e.target.checked ? [...current, d.id] : current.filter(x => x !== d.id))} /> {d.name}
          </label>)}
        </div>
        {aiError && <div className="small" style={{ color: 'var(--red)', marginTop: 10 }}>{aiError}</div>}
        <Button block variant="primary" icon="sparkles" onClick={generateWithAI} disabled={aiLoading || !aiInstructions.trim()}>{aiLoading ? 'Criando treino...' : 'Gerar treino com IA'}</Button>
        {aiDraft && <div style={{ marginTop: 14, borderTop: '1px solid var(--sep)', paddingTop: 12 }}>
          <h3 style={{ margin: '0 0 4px' }}>{aiDraft.name}</h3>
          {aiDraft.notes && <div className="small dim" style={{ marginBottom: 8 }}>{aiDraft.notes}</div>}
          {aiDraft.ex.map((entry, index) => <div key={index} className="row between" style={{ padding: '8px 0', borderTop: '1px solid var(--sep)' }}>
            <div className="grow"><div className="tt">{index + 1}. {exName(exOr(entry.id))}</div><div className="ss">{exLine(entry, S.unit)}</div></div>
            <span className="tag">{entry.rest}s</span>
          </div>)}
          <div className="row" style={{ marginTop: 12, gap: 8 }}>
            <Button size="sm" variant="primary" onClick={saveAIDraft}>Salvar treino</Button>
            <Button size="sm" variant="tinted" onClick={() => setAiDraft(null)}>Descartar</Button>
          </div>
        </div>}
      </div>
      {!S.routines.length ? <div className="empty"><div className="ico"><Icon name="clipboard" /></div>Você ainda não tem treinos cadastrados.</div> : <>
        {S.routines.length > 1 && <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
          <Button size="sm" variant="tinted" icon="chevronUp" disabled={!openIds.length}
            onClick={() => setAllPreview(closeAllIds())}>Minimizar todas</Button>
          <Button size="sm" variant="tinted" icon="chevronDown" disabled={openIds.length >= S.routines.length}
            onClick={() => setAllPreview(openAllIds(S.routines))}>Expandir todas</Button>
        </div>}
        {grouped.map(({ group, routines }) => <div key={group}>
          <h4 className="sec" style={{ margin: '16px 0 8px' }}>{group} ({routines.length})</h4>
          <div className="list">{routines.map(r => {
          const days = daysFor(r.id)
          const opened = openIds.includes(r.id)
          return <div className="card" key={r.id} style={{ marginBottom: 10 }}>
            <div className="row between" style={{ gap: 10, cursor: 'pointer' }} onClick={() => togglePreview(r.id)} role="button" aria-expanded={opened} aria-label={(opened ? 'Minimizar ' : 'Expandir ') + r.name}>
              <div className="row" style={{ minWidth: 0, gap: 10 }}>
                <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
                <div className="grow"><div className="tt">{r.name}</div><div className="ss">{r.ex.length} exercício(s) · {routineSets(r)} série(s){days.length ? ' · ' + days.join(', ') : ' · Sem dia definido'}</div></div>
              </div>
              <Button size="sm" variant="tinted" icon={opened ? 'chevronUp' : 'chevronDown'} aria-expanded={opened}
                aria-label={(opened ? 'Minimizar ' : 'Expandir ') + r.name} style={{ flexShrink: 0, minHeight: 40 }}
                onClick={e => { e.stopPropagation(); togglePreview(r.id) }}>{opened ? 'Minimizar' : 'Expandir'}</Button>
            </div>
            {opened && <div style={{ marginTop: 14 }}>
              {r.ex.length ? r.ex.map((entry, index) => {
                const exercise = exOr(entry.id)
                return <div key={index} className="row between" style={{ alignItems: 'flex-start', gap: 10, padding: '10px 0', borderTop: '1px solid var(--sep)' }}>
                  <div className="grow"><div className="tt">{index + 1}. {exName(exercise)}</div><div className="ss">{exLine(entry, S.unit)}</div></div>
                  <span className="tag">{entry.rest ?? S.restSec ?? 90}s descanso</span>
                </div>
              }) : <div className="small dim">Esta ficha ainda não tem exercícios.</div>}
              <div className="row" style={{ marginTop: 10, gap: 8 }}>
                <Button size="sm" variant="tinted" icon="pencil" onClick={() => nav('/plan/r/' + r.id)}>Editar ficha</Button>
                {user?.admin && <Button size="sm" variant="tinted" icon="trash" onClick={() => deleteRoutine(r)}>Excluir treino</Button>}
                <Button size="sm" variant="tinted" icon="chevronUp" onClick={() => togglePreview(r.id)}>Minimizar</Button>
              </div>
            </div>}
          </div>
          })}
          </div>
        </div>)}
      </>}
    </div>}
  </>
}
