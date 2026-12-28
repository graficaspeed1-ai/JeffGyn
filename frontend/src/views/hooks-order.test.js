// Regressão da tela branca ao abrir aluno no Admin (28/12/2026): o
// UserDetail chamava useState DEPOIS do retorno antecipado `if (!d)`, então
// quando os dados chegavam o React lançava "rendered more hooks than during
// the previous render" e, com a sheet fora do ErrorBoundary, o app inteiro
// desmontava. Sem DOM no ambiente de teste, a guarda é estrutural: nos
// componentes abaixo, todo hook precisa vir antes do primeiro retorno
// antecipado do corpo do componente.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const read = f => readFileSync(join(here, f), 'utf8')

function assertHooksBeforeEarlyReturn(source, component, earlyReturn) {
  const start = source.indexOf(component)
  expect(start, component + ' não encontrado').toBeGreaterThan(-1)
  const body = source.slice(start)
  const ret = body.indexOf(earlyReturn)
  expect(ret, earlyReturn + ' não encontrado em ' + component).toBeGreaterThan(-1)
  const before = body.slice(0, ret)
  const after = body.slice(ret, ret + 400)
  // nenhum hook novo logo depois do retorno antecipado
  expect(after).not.toMatch(/\buse(State|Effect|Memo|Ref|Callback|Navigate|Params|Store|UI)\s*\(/)
  expect(before).toMatch(/\buseState\s*\(/)
}

describe('ordem dos hooks nas telas do Admin', () => {
  it('UserDetail: hooks antes do retorno de carregamento', () => {
    assertHooksBeforeEarlyReturn(read('Admin.jsx'), 'function UserDetail', 'if (!d) return')
  })
  it('AdminStudentPlan: hooks antes dos retornos antecipados', () => {
    assertHooksBeforeEarlyReturn(read('AdminStudentPlan.jsx'), 'export default function AdminStudentPlan', 'if (!me?.admin) return null')
  })
})
