import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'
import { PERGUNTAS, TIPOS, OBJETIVO_GUIA, RESSALVAS, resultadoQuiz, tituloResultado } from '../lib/somatotipo.js'

// Quiz de somatotipo (lib/somatotipo.js): teste do punho + aparência +
// objetivo, com as ressalvas do carrossel na tela. O resultado salvo fica
// em S.somatotipoQuiz (conta, sincroniza como o resto do estado) e pode
// ser refeito — não mexe em treinos, semana nem login.
export default function SomatotipoQuiz({ S }) {
  const update = useStore(s => s.update)
  const salvo = S.somatotipoQuiz && resultadoQuiz(S.somatotipoQuiz.respostas)
    ? S.somatotipoQuiz : null
  const [rodando, setRodando] = useState(false)
  const [passo, setPasso] = useState(0)
  const [respostas, setRespostas] = useState({})

  const comecar = () => { setRespostas({}); setPasso(0); setRodando(true) }

  const responder = value => {
    const novas = { ...respostas, [PERGUNTAS[passo].id]: value }
    setRespostas(novas)
    if (passo < PERGUNTAS.length - 1) { setPasso(passo + 1); return }
    const r = resultadoQuiz(novas)
    if (r) {
      update(s => { s.somatotipoQuiz = { respostas: novas, resultado: r, ts: Date.now() } })
      useUI.getState().toast('Quiz de tipo de corpo salvo na sua conta')
    }
    setRodando(false)
  }

  const resultado = salvo ? resultadoQuiz(salvo.respostas) : null

  return <div className="card">
    <h2>Quiz · tipo de corpo <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· somatotipo em {PERGUNTAS.length} perguntas</span></h2>

    {rodando ? (() => {
      const p = PERGUNTAS[passo]
      return <>
        <div className="small dim" style={{ margin: '4px 0 8px' }}>
          Pergunta {passo + 1} de {PERGUNTAS.length}
        </div>
        <div style={{ height: 6, borderRadius: 3, background: 'var(--fill, rgba(120,120,128,.18))', marginBottom: 12 }}>
          <div style={{ height: '100%', borderRadius: 3, background: 'var(--accent, #0a84ff)', width: ((passo + 1) / PERGUNTAS.length * 100) + '%' }} />
        </div>
        <h4 className="sec" style={{ margin: '0 0 4px' }}>{p.titulo}</h4>
        <p className="small dim" style={{ margin: '0 0 12px' }}>{p.ajuda}</p>
        <div style={{ display: 'grid', gap: 8 }}>
          {p.opcoes.map(o =>
            <Button key={o.value} variant={respostas[p.id] === o.value ? 'primary' : 'plain'}
              style={{ justifyContent: 'flex-start', textAlign: 'left', whiteSpace: 'normal', height: 'auto', padding: '10px 14px' }}
              onClick={() => responder(o.value)}>{o.label}</Button>)}
        </div>
        {p.nota && <p className="small dim" style={{ marginTop: 10 }}>{p.nota}</p>}
        <div className="row" style={{ gap: 8, marginTop: 12 }}>
          {passo > 0 && <Button size="sm" variant="ghost" onClick={() => setPasso(passo - 1)}>Voltar</Button>}
          <Button size="sm" variant="ghost" onClick={() => setRodando(false)}>Cancelar</Button>
        </div>
      </>
    })() : resultado ? <>
      <div className="stat-v" style={{ fontSize: 24, marginTop: 6 }}>{tituloResultado(resultado)}</div>
      <p className="small dim" style={{ margin: '4px 0 12px' }}>
        {TIPOS[resultado.predominante].descricao}
        {salvo.ts ? ' · feito em ' + new Date(salvo.ts).toLocaleDateString('pt-BR') : ''}
      </p>
      {Object.keys(TIPOS).map(k =>
        <div key={k} className="row between small" style={{ alignItems: 'center', gap: 12, padding: '4px 0' }}>
          <span style={{ minWidth: 110 }}>{TIPOS[k].nome}</span>
          <span style={{ flex: 1, height: 8, borderRadius: 4, background: 'var(--fill, rgba(120,120,128,.18))' }}>
            <span style={{ display: 'block', height: '100%', borderRadius: 4, background: 'var(--accent, #0a84ff)', width: resultado.distribuicao[k] + '%' }} />
          </span>
          <b>{resultado.distribuicao[k]}%</b>
        </div>)}
      <p className="small" style={{ margin: '12px 0 0' }}><b>{OBJETIVO_GUIA[resultado.objetivo]}</b></p>
      <ul className="small dim" style={{ margin: '10px 0 12px', paddingLeft: 18 }}>
        {RESSALVAS.map(r => <li key={r} style={{ margin: '2px 0' }}>{r}</li>)}
      </ul>
      <Button variant="plain" onClick={comecar}>Refazer o quiz</Button>
    </> : <>
      <p className="small dim" style={{ margin: '4px 0 12px' }}>
        Teste do punho + perguntas de aparência e objetivo. É descrição visual,
        não um tipo fixo: o resultado mostra sua tendência entre ectomorfo,
        mesomorfo e endomorfo — e quem orienta a ficha é o objetivo.
      </p>
      <Button variant="primary" onClick={comecar}>Fazer o quiz</Button>
    </>}
  </div>
}
