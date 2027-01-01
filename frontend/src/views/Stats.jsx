import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { EXIDX, exName } from '../lib/exercises.js'
import { lastBW, streakWeeks, setLabel, modeOf, effortOf } from '../lib/history.js'
import { fmtNum, fmtDate, fmtVol, todayISO, weekKey } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { bwSheet, goalSheet, calendarSheet, workoutDetailSheet, WorkoutRow, bwDeltaColor } from '../sheets.jsx'
import LineChart from '../components/LineChart.jsx'
import Heatmap from '../components/Heatmap.jsx'
import Icon from '../components/Icon.jsx'
import BodyMap, { BodyMapLegend } from '../components/BodyMap.jsx'
import { loadOfWorkouts, rankOf, MUSCLE_NAME } from '../lib/muscles.js'
import { e1rmSeries, best1RM } from '../lib/onerm.js'
import {
  hasEffort, displayScale, scaleName, toScale, avgRir, effortSummary, effortWeeks,
  effortHistogram, isHardSet, HARD_RIR
} from '../lib/effort.js'
import { Button, Segmented, SelectRow } from '../components/ui.jsx'
import { calcMacros, formulaTexto, OBJETIVOS } from '../lib/macros.js'
import { relacaoCinturaAltura, taxaMetabolicaBasal, umRepMax, gastoCaminhada, ATIVIDADES } from '../lib/contas.js'
import { useUI } from '../store/useUI.js'
import { painelResumo, validarRegistroDia } from '../lib/painel.js'
import SomatotipoQuiz from '../components/SomatotipoQuiz.jsx'
import MetaAnualCard from '../components/MetaAnualCard.jsx'
import TabataCard from '../components/TabataCard.jsx'

// Painel de dados do treino (lib/painel.js): volume por grupo, planejado ×
// realizado, constância, evolução de carga, peso rumo à meta, recuperação
// estimada por grupo e registro opcional de sono/prontidão do dia. Só dados
// que o JeffGyn já registra — sem relógio, sem número inventado.
function PainelCard({ S }) {
  const update = useStore(s => s.update)
  const [semanas, setSemanas] = useState('30d')
  const p = painelResumo(S, semanas)
  const hoje = p.prontidao.hoje
  const [sono, setSono] = useState(() => hoje?.sono ?? '')
  const [prontidao, setProntidao] = useState(() => hoje?.prontidao ?? '')
  const [erros, setErros] = useState({})
  const maxGrupo = Math.max(1, ...p.volume.grupos.map(g => g.series))
  const maxSem = Math.max(1, ...p.plano.porSemana.flatMap(s => [s.planejado, s.realizado]))
  const statusTxt = { pronto: 'pronto', recuperando: 'recuperando', recente: 'recém-treinado', 'sem-registro': 'sem registro' }
  const statusCor = { pronto: 'var(--green, #30d158)', recuperando: 'var(--yellow)', recente: 'var(--label-3)', 'sem-registro': 'var(--label-3)' }
  const num = v => String(v).replace('.', ',')

  const salvarDia = () => {
    const v = validarRegistroDia(sono, prontidao)
    setErros(v.erros)
    if (!v.ok) return
    const d = todayISO()
    update(s => {
      s.readiness = [...(s.readiness || []).filter(r => r.d !== d),
        { d, sono: v.sono, prontidao: v.prontidao, ts: Date.now() }]
        .sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-365)
    })
    useUI.getState().toast('Sono e prontidão de hoje salvos')
  }

  return <div className="card">
    <h2>Painel <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· seus dados de treino juntos</span></h2>
    <Segmented className="seg-range" value={semanas} onChange={setSemanas}
      options={[{ value: '30d', label: '30 dias' }, { value: 4, label: '4 semanas' },
        { value: 12, label: '12 semanas' }, { value: 0, label: 'Tudo' }]} />

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(118px, 1fr))', gap: 10, marginTop: 12 }}>
      <div>
        <div className="stat-v">{p.prontidaoDash.scoreHoje !== null ? p.prontidaoDash.scoreHoje : '—'}
          <span className="small dim">/100</span></div>
        <div className="small dim">prontidão de hoje{p.prontidaoDash.scoreHoje === null
          ? ' · registre sono/prontidão abaixo' : ' · do seu registro'}</div>
      </div>
      <div>
        <div className="stat-v">{p.prontidaoDash.mediaSono !== null ? num(p.prontidaoDash.mediaSono) + ' h' : '—'}</div>
        <div className="small dim">sono médio no período
          {p.prontidaoDash.tendenciaSono !== null && <> · {p.prontidaoDash.tendenciaSono > 0 ? '+' : ''}
            {num(p.prontidaoDash.tendenciaSono)} h na semana</>}</div>
      </div>
      <div>
        <div className="stat-v">{p.recuperacaoResumo.pct !== null ? p.recuperacaoResumo.pct + '%' : '—'}</div>
        <div className="small dim">recuperação muscular estimada · {p.recuperacaoResumo.prontos} grupos prontos</div>
      </div>
      <div>
        <div className="stat-v">{p.plano.temPlano ? p.plano.pct + '%' : '—'}</div>
        <div className="small dim">planejado cumprido · {p.plano.realizado}/{p.plano.planejado} sessões</div>
      </div>
    </div>

    <div className="row between" style={{ alignItems: 'flex-end', gap: 12, marginTop: 12 }}>
      <div>
        <div className="stat-v">{p.constancia.sessoes}</div>
        <div className="small dim">sessões no período · {num(p.constancia.mediaSemana)}/semana</div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div className="stat-v">{p.plano.temPlano ? p.plano.realizado + '/' + p.plano.planejado : '—'}</div>
        <div className="small dim">{p.plano.temPlano
          ? 'planejado × realizado · ' + p.plano.pct + '%'
          : 'semana sem treino planejado'}</div>
      </div>
    </div>
    <div className="small dim" style={{ marginTop: 4 }}>
      Treinou em {p.constancia.semanasAtivas} de {p.constancia.semanas} semanas
      {p.constancia.pctSemanas !== null && <> ({p.constancia.pctSemanas}%)</>}.
      {p.plano.temPlano
        ? ' Planejado conta os dias da sua semana atual no Plano.'
        : ' Monte a semana no Plano pra comparar planejado × realizado.'}
    </div>

    {p.plano.porSemana.length > 1 && <>
      <h4 className="sec" style={{ marginTop: 12 }}>Semana a semana · planejado × realizado</h4>
      {p.plano.porSemana.map(s => <div key={s.inicio} className="mrow">
        <span className="nm">{fmtDate(s.inicio)}</span>
        <span className="bar"><i style={{ width: Math.round(s.realizado / maxSem * 100) + '%' }} /></span>
        <span className="v">{s.realizado}/{s.planejado}</span>
      </div>)}
    </>}

    <h4 className="sec" style={{ marginTop: 12 }}>Volume por grupo muscular</h4>
    {p.volume.grupos.length ? p.volume.grupos.slice(0, 10).map(g => <div key={g.grupo} className="mrow">
      <span className="nm">{t(MUSCLE_NAME[g.grupo])}</span>
      <span className="bar"><i style={{ width: Math.round(g.series / maxGrupo * 100) + '%' }} /></span>
      <span className="v">{num(g.series)} séries · {num(g.porSemana)}/sem</span>
    </div>) : <div className="muted small">Nenhum treino registrado no período ainda.</div>}

    <h4 className="sec" style={{ marginTop: 12 }}>Evolução de carga</h4>
    {p.carga.length ? p.carga.map(e => <div key={e.id} className="mrow">
      <span className="nm">{EXIDX[e.id] ? exName(EXIDX[e.id]) : e.id}</span>
      <span className="small dim">{e.sessoes} sessões · melhor {fmtNum(e.melhor)} {S.unit}</span>
      <span className="v"><b>{fmtNum(e.primeira)} → {fmtNum(e.ultima)} {S.unit}</b>
        {e.delta !== 0 && <span style={{ color: e.delta > 0 ? 'var(--green, #30d158)' : 'var(--red, #ff453a)' }}>
          {' '}({e.delta > 0 ? '+' : ''}{num(e.delta)})</span>}</span>
    </div>) : <div className="muted small">Treine o mesmo exercício 2 vezes ou mais no período pra ver a carga evoluir.</div>}

    <h4 className="sec" style={{ marginTop: 12 }}>Peso rumo à meta</h4>
    {p.peso ? <>
      <div className="row between" style={{ alignItems: 'flex-end' }}>
        <div>
          <div className="stat-v">{fmtNum(p.peso.atual)} {S.unit}</div>
          <div className="small dim">última pesagem · {fmtDate(p.peso.dataAtual, true)} ·
            variação no período {p.peso.variacao > 0 ? '+' : ''}{num(p.peso.variacao)} {S.unit}</div>
        </div>
        {p.peso.meta && <div style={{ textAlign: 'right' }}>
          <div className="stat-v">{fmtNum(p.peso.meta)} {S.unit}</div>
          <div className="small dim">meta · faltam {num(Math.abs(p.peso.falta))} {S.unit}</div>
        </div>}
      </div>
      {p.peso.pctCaminho !== null && <div className="mrow" style={{ marginTop: 8 }}>
        <span className="bar" style={{ flex: 1, width: 'auto' }}><i style={{ width: p.peso.pctCaminho + '%' }} /></span>
        <span className="v">{p.peso.pctCaminho}% do caminho</span></div>}
      {!p.peso.meta && <div className="small dim" style={{ marginTop: 4 }}>
        Defina a meta no cartão Peso corporal, aqui embaixo.</div>}
    </> : <div className="muted small">Nenhuma pesagem registrada ainda — registre no cartão Peso corporal.</div>}

    <h4 className="sec" style={{ marginTop: 12 }}>Recuperação estimada por grupo</h4>
    <div className="small dim" style={{ marginBottom: 6 }}>
      Pelos dias desde o último treino de cada grupo — estimativa, não mede seu corpo.
    </div>
    {p.recuperacao.filter(g => g.status !== 'sem-registro').slice(0, 12).map(g => <div key={g.grupo} className="mrow">
      <span className="nm">{t(MUSCLE_NAME[g.grupo])}</span>
      <span className="bar"><i style={{ width: g.pct + '%', background: statusCor[g.status] }} /></span>
      <span className="small dim">{g.dias === 0 ? 'treinou hoje' : g.dias === 1 ? 'ontem' : 'há ' + g.dias + ' dias'}</span>
      <span className="v" style={{ color: statusCor[g.status] }}><b>{g.pct}% · {statusTxt[g.status]}</b></span>
    </div>)}
    {p.recuperacao.every(g => g.status === 'sem-registro') &&
      <div className="muted small">Sem treino registrado ainda pra estimar.</div>}

    <h4 className="sec" style={{ marginTop: 12 }}>Evolução do sono e da prontidão</h4>
    {p.prontidaoDash.serie.some(r => r.sono !== null) ? <>
      <div className="chart"><LineChart h={130} unit="h" color="var(--blue)"
        points={p.prontidaoDash.serie.filter(r => r.sono !== null)
          .map(r => ({ t: new Date(r.d + 'T12:00:00').getTime(), y: r.sono, d: r.d,
            note: r.prontidao !== null ? 'prontidão ' + r.prontidao + '/5' : undefined }))} /></div>
      <div className="small dim" style={{ marginTop: 4 }}>
        {p.prontidaoDash.registros} dias registrados no período · {p.prontidaoDash.noites7h} de{' '}
        {p.prontidaoDash.noitesRegistradas} noites com 7 h ou mais
        {p.prontidaoDash.mediaProntidao !== null && <> · prontidão média {num(p.prontidaoDash.mediaProntidao)}/5</>}
        {p.prontidaoDash.correlacao !== null && <> · relação sono × prontidão:{' '}
          {p.prontidaoDash.correlacao >= 0.5 ? 'dormir mais, prontidão maior'
            : p.prontidaoDash.correlacao <= -0.5 ? 'inversa no período' : 'fraca no período'}</>}.
      </div>
    </> : <div className="muted small">Registre o sono abaixo por alguns dias pra ver a evolução aqui.</div>}

    <h4 className="sec" style={{ marginTop: 12 }}>Corrida e cardio</h4>
    {p.cardio.sessoes ? <>
      <div className="row between" style={{ alignItems: 'flex-end', gap: 12 }}>
        <div>
          <div className="stat-v">{num(p.cardio.totalKm)} km</div>
          <div className="small dim">{p.cardio.sessoes} sessões · {p.cardio.totalMin} min no período</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="stat-v">{p.cardio.paceMedio !== null ? num(p.cardio.paceMedio) : '—'}
            <span className="small dim"> min/km</span></div>
          <div className="small dim">pace médio · maior sessão {num(p.cardio.maiorKm)} km</div>
        </div>
      </div>
      {p.cardio.modalidades.map(m => <div key={m.modalidade} className="mrow">
        <span className="nm" style={{ textTransform: 'capitalize' }}>{m.modalidade}</span>
        <span className="bar"><i style={{ width: Math.round(m.min / Math.max(1, p.cardio.totalMin) * 100) + '%' }} /></span>
        <span className="v">{m.min} min · {num(m.km)} km</span>
      </div>)}
    </> : <div className="muted small">Nenhum cardio registrado no período — corrida, caminhada e bike entram aqui
      pelos minutos e velocidade que você registrar no treino.</div>}

    <h4 className="sec" style={{ marginTop: 12 }}>Zonas de intensidade</h4>
    <div className="small dim" style={{ marginBottom: 6 }}>
      Sem relógio: força pelo esforço que você registra (RIR/RPE) e cardio pela velocidade.
    </div>
    {p.zonas.forca.avaliadas > 0 ? <>
      <div className="small dim">Força · {p.zonas.forca.avaliadas} séries avaliadas de {p.zonas.forca.total}</div>
      {p.zonas.forca.zonas.map(z => <div key={z.zona} className="mrow">
        <span className="nm" style={{ textTransform: 'capitalize' }}>{z.zona}</span>
        <span className="bar"><i style={{ width: z.pct + '%' }} /></span>
        <span className="v">{z.valor} séries · {z.pct}%</span>
      </div>)}
    </> : <div className="muted small">Ative RIR ou RPE nas configurações e avalie as séries pra ver as zonas de força.</div>}
    {p.zonas.cardio.min > 0 && <>
      <div className="small dim" style={{ marginTop: 6 }}>Cardio · {p.zonas.cardio.min} min com velocidade</div>
      {p.zonas.cardio.zonas.map(z => <div key={z.zona} className="mrow">
        <span className="nm" style={{ textTransform: 'capitalize' }}>{z.zona}</span>
        <span className="bar"><i style={{ width: z.pct + '%' }} /></span>
        <span className="v">{z.valor} min · {z.pct}%</span>
      </div>)}
    </>}

    <h4 className="sec" style={{ marginTop: 12 }}>Sono e prontidão de hoje</h4>
    <div className="small dim" style={{ marginBottom: 8 }}>
      {p.prontidao.registros
        ? <>Média de 7 dias: sono {p.prontidao.mediaSono7d !== null ? num(p.prontidao.mediaSono7d) + ' h' : '—'} ·
            prontidão {p.prontidao.mediaProntidao7d !== null ? num(p.prontidao.mediaProntidao7d) + '/5' : '—'}.</>
        : 'Opcional: registre como dormiu e como está pra treinar. Fica salvo na sua conta.'}
    </div>
    <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
      <label className="small dim" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        Sono (horas)
        <input className="input" type="number" inputMode="decimal" min="0" max="16" step="0.5"
          placeholder="Ex.: 7,5" style={{ width: 100 }} value={sono}
          onChange={e => { setSono(e.target.value); setErros(x => ({ ...x, sono: undefined, geral: undefined })) }} />
      </label>
      <label className="small dim" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        Prontidão (1–5)
        <Segmented value={prontidao === '' ? null : Number(prontidao)}
          onChange={v => { setProntidao(v); setErros(x => ({ ...x, prontidao: undefined, geral: undefined })) }}
          options={[1, 2, 3, 4, 5].map(n => ({ value: n, label: String(n) }))} />
      </label>
      <Button size="sm" variant="primary" onClick={salvarDia}>Salvar hoje</Button>
    </div>
    {(erros.sono || erros.prontidao || erros.geral) &&
      <div className="small" style={{ color: 'var(--red, #ff453a)', marginTop: 6 }}>
        {erros.sono || erros.prontidao || erros.geral}</div>}
  </div>
}

// Calculadora de calorias/macros pelo peso (lib/macros.js): ganho de massa,
// recomposição (fórmula do @romeusantana) e perda de gordura. O peso vem
// pré-preenchido do perfil/última pesagem; salvar grava S.macroGoal, que
// reabre preenchido. Não mexe em treino nem semana — é só a meta do dia.
function MacrosCard({ S }) {
  const update = useStore(s => s.update)
  const saved = S.macroGoal && typeof S.macroGoal === 'object' ? S.macroGoal : null
  const bwKg = S.bodyweight.length
    ? Number((S.bodyweight[S.bodyweight.length - 1].w / (S.unit === 'lb' ? 2.20462 : 1)).toFixed(1))
    : null
  const [peso, setPeso] = useState(() => saved?.pesoKg ?? S.profile?.weightKg ?? bwKg ?? '')
  const [objetivo, setObjetivo] = useState(() => saved?.objetivo || 'recomposicao')
  const m = calcMacros(peso, objetivo)
  const linhas = m ? [
    ['Proteína', m.proteina + ' g', 'proteina'],
    ['Carboidrato', m.carboidrato + ' g', 'carboidrato'],
    ['Gordura', m.gordura + ' g', 'gordura'],
    ['Fibra', m.fibra + ' g', 'fibra']
  ] : []

  return <div className="card">
    <h2>Calculadora de macros <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· calorias e macros pelo peso</span></h2>
    <Segmented className="seg-range" value={objetivo} onChange={setObjetivo} options={OBJETIVOS} />
    <div className="row" style={{ gap: 8, alignItems: 'center', marginTop: 10 }}>
      <span className="small dim">Seu peso (kg)</span>
      <input className="input" type="number" min="30" max="250" step="0.1" placeholder="Ex.: 80"
        style={{ width: 110 }} value={peso} onChange={e => setPeso(e.target.value)} />
    </div>
    {m ? <>
      <div className="row between" style={{ alignItems: 'flex-end', marginTop: 12 }}>
        <div>
          <div className="stat-v">{fmtNum(m.kcal)} kcal</div>
          <div className="small dim">por dia · {formulaTexto(objetivo, 'kcal')}</div>
        </div>
        <Button size="sm" variant="primary" icon="target" onClick={() => {
          update(s => { s.macroGoal = { objetivo, pesoKg: Number(peso), ...m, ts: Date.now() } })
          useUI.getState().toast('Meta de macros salva')
        }}>Salvar como meta</Button>
      </div>
      <div style={{ marginTop: 8 }}>
        {linhas.map(([nome, valor, campo]) => <div key={campo} className="mrow">
          <span className="nm">{nome}</span>
          <span className="small dim">{formulaTexto(objetivo, campo)}</span>
          <span className="v"><b>{valor}</b></span>
        </div>)}
      </div>
      {saved && <div className="small dim" style={{ marginTop: 8 }}>
        Meta salva: {OBJETIVOS.find(o => o.value === saved.objetivo)?.label || saved.objetivo} · {fmtNum(saved.kcal)} kcal · proteína {saved.proteina} g · carboidrato {saved.carboidrato} g · gordura {saved.gordura} g · fibra {saved.fibra} g
      </div>}
    </> : <div className="muted small" style={{ marginTop: 10 }}>Informe um peso entre 30 e 250 kg para calcular.</div>}
    <div className="small dim" style={{ marginTop: 8 }}>
      Estimativa inicial — ajuste pela balança e pelo espelho em 2–3 semanas. Não substitui nutricionista.
    </div>
  </div>
}

// As "4 contas de quem treina" (lib/contas.js): cintura/altura, TMB de
// Mifflin-St Jeor, 1RM de Epley e gasto na caminhada. Peso/altura/idade vêm
// do perfil e da última pesagem; salvar grava idade/altura/peso de volta no
// perfil (campos que já existem). Cintura e sexo não têm campo no perfil,
// então ficam só na tela, sem persistência nova.
function ContasCard({ S }) {
  const update = useStore(s => s.update)
  const bwKg = S.bodyweight.length
    ? Number((S.bodyweight[S.bodyweight.length - 1].w / (S.unit === 'lb' ? 2.20462 : 1)).toFixed(1))
    : null
  const [peso, setPeso] = useState(() => S.macroGoal?.pesoKg ?? S.profile?.weightKg ?? bwKg ?? '')
  const [altura, setAltura] = useState(() => S.profile?.heightCm ?? '')
  const [idade, setIdade] = useState(() => S.profile?.age ?? '')
  const [cintura, setCintura] = useState('')
  const [sexo, setSexo] = useState('homem')
  const [atividade, setAtividade] = useState('moderado')
  const [carga, setCarga] = useState('')
  const [reps, setReps] = useState('')
  const [distancia, setDistancia] = useState('')

  const rca = relacaoCinturaAltura(cintura, altura)
  const tmb = taxaMetabolicaBasal(peso, altura, idade, sexo, atividade)
  const rm = umRepMax(carga, reps)
  const gasto = gastoCaminhada(peso, distancia)
  const campo = (label, value, set, ph, w = 90) => <label className="small dim" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
    {label}
    <input className="input" type="number" inputMode="decimal" placeholder={ph}
      style={{ width: w }} value={value} onChange={e => set(e.target.value)} />
  </label>
  const linha = (nome, valor, formula) => <div className="mrow">
    <span className="nm">{nome}</span>
    <span className="small dim">{formula}</span>
    <span className="v"><b>{valor}</b></span>
  </div>

  return <div className="card">
    <h2>Contas de quem treina <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· cintura, metabolismo, 1RM e caminhada</span></h2>
    <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
      {campo('Peso (kg)', peso, setPeso, 'Ex.: 80')}
      {campo('Altura (cm)', altura, setAltura, 'Ex.: 169')}
      {campo('Idade', idade, setIdade, 'Ex.: 51', 70)}
      {campo('Cintura (cm)', cintura, setCintura, 'Ex.: 85')}
      <Button size="sm" variant="tinted" onClick={() => {
        update(s => {
          s.profile = { ...(s.profile || {}),
            age: idade === '' ? s.profile?.age ?? null : Number(idade),
            heightCm: altura === '' ? s.profile?.heightCm ?? null : Number(altura),
            weightKg: peso === '' ? s.profile?.weightKg ?? null : Number(peso) }
        })
        useUI.getState().toast('Perfil atualizado')
      }}>Salvar no perfil</Button>
    </div>

    <div style={{ marginTop: 10 }}>
      {linha('Relação cintura/altura',
        rca ? rca.valor.toFixed(2).replace('.', ',') + (rca.ideal ? ' · dentro do ideal' : ' · atenção') : '—',
        'cintura ÷ altura · ideal abaixo de 0,50')}
    </div>

    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
      <Segmented value={sexo} onChange={setSexo}
        options={[{ value: 'homem', label: 'Homem' }, { value: 'mulher', label: 'Mulher' }]} />
      <Segmented value={atividade} onChange={setAtividade}
        options={ATIVIDADES.map(a => ({ value: a.value, label: a.label }))} />
    </div>
    <div style={{ marginTop: 6 }}>
      {linha('Taxa metabólica basal', tmb ? fmtNum(tmb.tmb) + ' kcal/dia' : '—',
        'Mifflin-St Jeor · gasto parado')}
      {linha('Gasto total estimado', tmb ? fmtNum(tmb.total) + ' kcal/dia' : '—',
        'TMB × ' + String(tmb?.fator ?? '').replace('.', ','))}
    </div>

    <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 12 }}>
      {campo('Carga (kg)', carga, setCarga, 'Ex.: 70')}
      {campo('Repetições', reps, setReps, 'Ex.: 12', 90)}
      {campo('Distância (km)', distancia, setDistancia, 'Ex.: 5')}
    </div>
    <div style={{ marginTop: 6 }}>
      {linha('1RM estimado', rm ? fmtNum(rm.rm) + ' kg' : '—',
        rm ? 'Epley · 90% = ' + fmtNum(rm.p90) + ' kg · 80% = ' + fmtNum(rm.p80) + ' kg' : 'Epley · até 12 reps')}
      {linha('Gasto na caminhada/corrida', gasto !== null ? fmtNum(gasto) + ' kcal' : '—',
        'peso × distância × 0,5')}
    </div>

    <div className="small dim" style={{ marginTop: 8 }}>
      Estimativas por fórmula — não substituem avaliação individual.
    </div>
  </div>
}

// Which muscles the training in a window actually hit — and, the point of the card,
// which ones it keeps missing. Shading is relative within the window (lib/muscles.js).
function MuscleBalance({ S }) {
  const [win, setWin] = useState(7)
  const [hard, setHard] = useState(false)
  const [sel, setSel] = useState(null)
  const now = Date.now()
  const inWin = S.workouts.filter(w =>
    win === 0 ? true
      : win === 7 ? weekKey(w.d) === weekKey(todayISO())
        : (w.start || new Date(w.d).getTime()) > now - win * 86400000)
  // Counting only the sets taken near failure turns the map from "where did the volume go"
  // into "where did the stimulus go" — a muscle can lead on sets and still never be trained
  // hard. Offered only when the window holds ratings at all, since with none the hard map
  // would just be empty and read as "you trained nothing".
  const rated = inWin.some(w => w.entries.some(e => e.sets.some(s => s.done && isHardSet(s))))
  const on = hard && rated
  const load = loadOfWorkouts(inWin, on ? isHardSet : null)
  const { worked, missed } = rankOf(load)
  const top = worked.slice(0, 4)
  const max = worked.length ? load[worked[0]] : 0
  const sets = m => Math.round((load[m] || 0) * 10) / 10

  return <div className="card">
    <div className="row between" style={{ marginBottom: 8 }}>
      <h2 style={{ margin: 0 }}>{t('Muscle balance')} <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· {on ? t('by hard sets') : t('by sets worked')}</span></h2>
      {rated && <Button size="sm" icon="flame" style={on ? { color: 'var(--yellow)' } : undefined}
        onClick={() => { setHard(h => !h); setSel(null) }}>{on ? t('Hard') : t('All')}</Button>}
    </div>
    <Segmented className="seg-range" value={win} onChange={v => { setWin(v); setSel(null) }}
      options={[{ value: 7, label: t('Week') }, { value: 30, label: '30d' }, { value: 90, label: '90d' }, { value: 0, label: t('All') }]} />
    {inWin.length ? <>
      <BodyMap className="tappable" load={load} body={S.body} selected={sel}
        onMuscle={m => setSel(s => (s === m ? null : m))} />
      <BodyMapLegend />
      {sel && <div className="mrow" style={{ borderTop: 'var(--hair) solid var(--sep)', marginTop: 4, paddingTop: 10 }}>
        <span className="nm"><b>{t(MUSCLE_NAME[sel])}</b></span>
        <span className="v">{sets(sel) ? t('{0} sets', sets(sel)) : on ? t('no hard sets') : t('not trained')}</span>
      </div>}
      {!sel && top.map(m => <div key={m} className="mrow">
        <span className="nm">{t(MUSCLE_NAME[m])}</span>
        <span className="bar"><i style={{ width: Math.round(load[m] / max * 100) + '%', background: on ? 'var(--yellow)' : undefined }} /></span>
        <span className="v">{t('{0} sets', sets(m))}</span>
      </div>)}
      {missed.length > 0 && <>
        <h4 className="sec" style={{ marginTop: 12 }}>{on ? t('No hard sets in this period') : t('Not trained in this period')}</h4>
        <div className="mchips">{missed.map(m => <span key={m} className="mchip miss">{t(MUSCLE_NAME[m])}</span>)}</div>
      </>}
      {!missed.length && worked.length > 0 &&
        <div className="muted small" style={{ marginTop: 10 }}>{on
          ? t('Every muscle group got at least one hard set in this period.')
          : t('Every muscle group got some work in this period.')}</div>}
    </> : <div className="muted small">{t('No workouts in this period yet.')}</div>}
  </div>
}

// How hard the training was — the half of the picture a volume chart cannot show. Everything
// is computed in RIR (lib/effort.js) and converted to whichever scale this profile reads.
// Every number carries how much of the training it speaks for: rating is optional and off by
// default, so a partly rated history is the normal case, and an average without its
// denominator would quietly speak for sets that were never rated.
function EffortCard({ S }) {
  const [win, setWin] = useState(90)
  const kind = displayScale(S)
  const hd = scaleName(kind)
  const sum = effortSummary(S, win)
  const weeks = effortWeeks(S, win)
  const hist = effortHistogram(S, win)
  const maxBin = Math.max(1, ...hist.map(b => b.n))
  // The week's set count rides along in the tooltip, because the pair is the reading:
  // volume up with effort up is fatigue piling up, volume up with effort flat is adaptation.
  const pts = weeks.map(w => ({ t: w.t, y: toScale(kind, w.rir), note: t('{0} sets', w.sets) }))
  // Bins run hardest-first in both scales: RIR 0 and RPE 10 are the same set.
  const binLabel = b => kind === 'rpe' ? (b.tail ? '≤ 6' : String(10 - b.rir)) : (b.tail ? b.rir + '+' : String(b.rir))

  return <div className="card">
    <h2>{t('Effort')} <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· {t('how close to failure')}</span></h2>
    <Segmented className="seg-range" value={win} onChange={setWin}
      options={[{ value: 30, label: '30d' }, { value: 90, label: '90d' }, { value: 365, label: '1Y' }, { value: 0, label: t('All') }]} />
    {sum.rated === 0 ? <div className="muted small">{t('No rated sets in this period.')}</div> : <>
      <div className="row between" style={{ alignItems: 'flex-end', gap: 12 }}>
        <div>
          <div className="stat-v">{sum.avg == null ? '—' : fmtNum(toScale(kind, sum.avg)) + ' ' + hd}</div>
          <div className="small dim">{t('average effort')}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="stat-v" style={{ color: 'var(--yellow)' }}>{sum.hardPct == null ? '—' : Math.round(sum.hardPct * 100) + '%'}</div>
          <div className="small dim">{t('at {0} {1} or harder', hd, fmtNum(toScale(kind, HARD_RIR)))}</div>
        </div>
      </div>
      <div className="small dim" style={{ marginTop: 8 }}>{t('{0} of {1} finished sets rated', sum.rated, sum.done)}</div>
      {effortOf(S) === 'none' && <div className="small" style={{ color: 'var(--yellow)', marginTop: 4 }}>
        {t('Effort per set is switched off — turn it on in Settings to keep rating.')}
      </div>}
      {pts.length > 1 && <>
        <h4 className="sec" style={{ marginTop: 12 }}>{t('Week by week')}</h4>
        <div className="chart"><LineChart points={pts} h={140} unit={hd} color="var(--yellow)" invert={kind === 'rir'} /></div>
      </>}
      <h4 className="sec" style={{ marginTop: 12 }}>{t('Where the sets land')}</h4>
      {hist.map(b => <div key={b.rir} className="mrow">
        <span className="nm">{hd} {binLabel(b)}</span>
        <span className="bar"><i style={{ width: Math.round(b.n / maxBin * 100) + '%', background: b.rir <= HARD_RIR ? 'var(--yellow)' : 'var(--label-3)' }} /></span>
        <span className="v">{b.n ? b.n + ' · ' + Math.round(b.pct * 100) + '%' : '—'}</span>
      </div>)}
      <div className="small dim" style={{ marginTop: 8 }}>
        {t('Most working sets belong close to failure without living there — half at the floor and half at the top average out to a healthy-looking middle.')}
      </div>
    </>}
  </div>
}

// Stats = the analytics hub: all charts, progress and history live here.
export default function Stats() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const [range, setRange] = useState(90)
  const [exId, setExId] = useState(null)
  const [exMetric, setExMetric] = useState('top')
  const now = Date.now()
  const anyEffort = hasEffort(S)
  const kind = displayScale(S)
  const hd = scaleName(kind)

  const bwPts = S.bodyweight.filter(b => range === 0 || (b.t || new Date(b.d).getTime()) > now - range * 86400000)
    .map(b => ({ t: b.t || new Date(b.d).getTime(), y: b.w, d: b.d }))
  const bw30 = S.bodyweight.filter(b => (b.t || new Date(b.d).getTime()) > now - 30 * 86400000)
  const bwDelta30 = bw30.length > 1 ? bw30[bw30.length - 1].w - bw30[0].w : null
  const monthW = S.workouts.filter(w => w.d.slice(0, 7) === todayISO().slice(0, 7)).length

  const exHist = [...new Set(S.workouts.flatMap(w => w.entries.map(e => e.id)))].filter(id => EXIDX[id]).sort((a, b) => EXIDX[a].n < EXIDX[b].n ? -1 : 1)
  const curEx = exId && exHist.includes(exId) ? exId : exHist[0] || null
  // How this exercise was logged most recently decides what the curve means: top weight,
  // longest hold or top speed. Sets logged in another mode lack the field and score 0, so a
  // switched exercise drops its old points instead of mixing seconds into a weight chart.
  const curMode = curEx ? (() => {
    for (let i = S.workouts.length - 1; i >= 0; i--) {
      const en = S.workouts[i].entries.find(e => e.id === curEx)
      if (en) return modeOf({ ...(en.target || {}), id: curEx })
    }
    return modeOf({ id: curEx })
  })() : 'reps'
  const curCardio = curMode === 'cardio'
  const curTimed = curMode === 'time'
  const metric = s => curCardio ? (s.speed || 0) : curTimed ? (s.sec || 0) : (s.w || 0)
  const exUnit = curCardio ? 'km/h' : curTimed ? 's' : S.unit
  let exPts = [], exList = [], exBest = 0
  if (curEx) {
    S.workouts.forEach(w => {
      const en = w.entries.find(e => e.id === curEx)
      if (en) { const mx = Math.max(0, ...en.sets.filter(s => s.done).map(metric), curCardio || curTimed ? 0 : (en.topW || 0)); if (mx > 0) { exPts.push({ t: w.start, y: mx, d: w.d, sets: en.sets.filter(s => s.done), target: en.target }); if (mx > exBest) exBest = mx } }
    })
    exList = exPts.slice(-5).reverse()
  }
  // Estimated 1RM (issue #18) — only reps-mode training produces one, so cardio and timed
  // work simply have no points and the toggle stays hidden.
  const e1Pts = curEx ? e1rmSeries(S, curEx) : []
  const e1Best = curEx ? best1RM(S, curEx) : null
  const showE1 = e1Pts.length > 0
  // Effort on this exercise, per session. It rides on the top-set curve as well as having a
  // curve of its own, because the two only mean something together: the same weight moved
  // with more left in the tank is progress a weight-only chart draws as a flat line.
  const exRir = exPts.map(p => avgRir(p.sets))
  const showEff = exRir.filter(v => v != null).length >= 3
  const effPts = exPts.map((p, i) => (exRir[i] == null ? null : { t: p.t, y: toScale(kind, exRir[i]), d: p.d })).filter(Boolean)
  const onE1 = showE1 && exMetric === 'e1rm'
  const onEff = showEff && exMetric === 'effort'
  const topPts = exPts.map((p, i) => ({
    t: p.t, y: p.y, d: p.d,
    // 0 RIR (nothing left) is a full dot, 4+ a faint one; unrated sessions keep the plain line.
    m: exRir[i] == null ? null : 1 - Math.min(4, Math.max(0, exRir[i])) / 4,
    note: exRir[i] == null ? undefined : hd + ' ' + fmtNum(toScale(kind, exRir[i]))
  }))
  const exOpts = [{ value: 'top', label: t('Top set') }]
  if (showE1) exOpts.push({ value: 'e1rm', label: t('Est. 1RM') })
  if (showEff) exOpts.push({ value: 'effort', label: t('Effort') })

  return <>
    <div className="hdr"><div><h1>{t('Stats')}</h1><div className="sub">{t('Progress & history')}</div></div>
      <button className="iconbtn" onClick={() => nav('/history')} aria-label={t('History')}><Icon name="history" /></button></div>

    <div className="tiles">
      <div className="tile"><div className="l"><Icon name="dumbbell" />{t('Workouts')}</div><div className="v">{S.workouts.length}</div></div>
      <div className="tile"><div className="l"><Icon name="calendar" />{t('This month')}</div><div className="v">{monthW}</div></div>
      <div className="tile"><div className="l"><Icon name="flame" />{t('Week streak')}</div><div className="v">{streakWeeks(S)}</div></div>
      <div className="tile"><div className="l"><Icon name="scale" />{t('Weight 30d')}</div><div className="v" style={{ fontSize: 22, color: bwDelta30 === null ? 'inherit' : bwDeltaColor(bwDelta30, (lastBW(S) || {}).w || 0) }}>{bwDelta30 === null ? '—' : (bwDelta30 > 0 ? '+' : '') + fmtNum(bwDelta30) + ' ' + S.unit}</div></div>
    </div>

    <MetaAnualCard S={S} />

    <TabataCard S={S} />

    <PainelCard S={S} />

    <div className="card">
      <h2>{t('Activity — last 12 months')} <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· {t('by time trained')}</span></h2>
      <Heatmap S={S} onDay={iso => { const ws = S.workouts.filter(w => w.d === iso); if (ws.length === 1) workoutDetailSheet(ws[0]); else if (ws.length) calendarSheet(iso) }} />
    </div>

    <MacrosCard S={S} />

    <ContasCard S={S} />

    <SomatotipoQuiz S={S} />

    <div className="card">
      <h2>Analisar vídeo <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· nota por repetição</span></h2>
      <p className="small dim" style={{ margin: '4px 0 12px' }}>
        Filme uma série e a IA de pose avalia amplitude, tempo de descida, pausa e subida,
        com o que corrigir. O vídeo não sai do aparelho.
        {Array.isArray(S.videoAnalyses) && S.videoAnalyses.length > 0 &&
          <> Última: {S.videoAnalyses[0].exercicioNome}, nota média {S.videoAnalyses[0].notaMedia}/100.</>}
      </p>
      <Button variant="primary" icon="video" onClick={() => nav('/analisar')}>Analisar um vídeo</Button>
    </div>

    {S.workouts.length > 0 && <MuscleBalance S={S} />}
    {anyEffort && <EffortCard S={S} />}

    <div className="cols">
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>{t('Body weight')}</h2>
          <div className="row" style={{ gap: 8 }}>
            <Button size="sm" icon="target" style={S.targetW ? { color: 'var(--yellow)' } : undefined} onClick={goalSheet}>{S.targetW ? fmtNum(S.targetW) : t('Goal')}</Button>
            <Button size="sm" icon="plus" onClick={() => bwSheet()}>{t('Log')}</Button>
          </div>
        </div>
        <Segmented className="seg-range" value={range} onChange={setRange}
          options={[{ value: 30, label: '1M' }, { value: 90, label: '3M' }, { value: 365, label: '1Y' }, { value: 0, label: t('All') }]} />
        <div className="chart"><LineChart points={bwPts} h={160} unit={S.unit} goal={S.targetW} /></div>
      </div>

      <div className="card">
        <h2>{t('Exercise progress')}</h2>
        {exHist.length ? <>
          <div className="sect-b" style={{ marginBottom: 10 }}>
            <SelectRow title={t('Exercise')} sheetTitle={t('Exercise progress')} value={curEx} onChange={setExId}
              options={exHist.map(id => ({ value: id, label: exName(EXIDX[id]) }))} />
          </div>
          {exOpts.length > 1 && <Segmented className="seg-range" value={onEff ? 'effort' : onE1 ? 'e1rm' : 'top'} onChange={setExMetric} options={exOpts} />}
          <div className="chart">
            {onEff
              ? <LineChart points={effPts} h={150} unit={hd} color="var(--yellow)" invert={kind === 'rir'} />
              : <LineChart points={onE1 ? e1Pts.map(p => ({ t: p.t, y: p.y, d: p.d })) : topPts} h={150} unit={exUnit} color="var(--blue)" />}
          </div>
          <div style={{ marginTop: 8 }}>{exList.map((p, i) => <div key={i} className="row between small" style={{ padding: '6px 0', borderBottom: 'var(--hair) solid var(--sep)' }}>
            <span className="muted">{fmtDate(p.d, true)}</span><span>{p.sets.map(s => setLabel(curEx, s, p.target)).join('  ')}</span></div>)}</div>
          <div className="small dim" style={{ marginTop: 8 }}>
            {onEff ? t('Average effort per workout') : onE1 ? t('Estimated 1RM per workout') : curCardio ? t('Top speed per workout') : curTimed ? t('Longest hold per workout') : t('Best set weight per workout')}
            {onEff ? '' : <> · {t('Best:')}{' '}<b className="accent">{fmtNum(onE1 ? e1Best.est : exBest)} {onE1 ? S.unit : exUnit}</b></>}
          </div>
          {onE1 && <div className="small dim" style={{ marginTop: 4 }}>
            {t('Best estimate from {0} on {1} — an estimate, not a tested max.', fmtNum(e1Best.w) + ' ' + S.unit + ' × ' + e1Best.r, fmtDate(e1Best.d, true))}
          </div>}
          {!onEff && !onE1 && showEff && <div className="small dim" style={{ marginTop: 4 }}>
            {t('A fuller dot means less left in the tank — the same weight at a lower {0} is progress the line alone does not show.', hd)}
          </div>}
        </> : <div className="muted small">{t('Finish your first workout to see progress curves here.')}</div>}
      </div>
    </div>

    {S.workouts.length > 0 && <>
      <div className="row between" style={{ marginBottom: 10 }}>
        <h4 className="sec" style={{ margin: 0 }}>{t('Recent workouts')}</h4>
        <Button size="sm" variant="ghost" trailingIcon="chevronRight" onClick={() => nav('/history')}>{t('All')} {S.workouts.length}</Button>
      </div>
      <div className="list">{[...S.workouts].reverse().slice(0, 6).map(w => <WorkoutRow key={w.id} w={w} onClick={() => workoutDetailSheet(w)} />)}</div>
    </>}
  </>
}
