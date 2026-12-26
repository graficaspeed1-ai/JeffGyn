import { describe, it, expect } from 'vitest'
import { inviteField, inviteMissingMessage, inviteRejectedMessage, accountWhereText, needsTrainerWorkout } from './onboarding.js'

describe('inviteField', () => {
  it('cadastro aberto: campo opcional explicado', () => {
    const f = inviteField(false)
    expect(f.placeholder).toContain('(opcional)')
    expect(f.help).toContain('só se seu treinador te passou um')
    expect(f.help).toContain('deixe em branco')
  })

  it('servidor exigindo convite: campo obrigatório explicado', () => {
    const f = inviteField(true)
    expect(f.placeholder).toContain('(obrigatório)')
    expect(f.help).toContain('precisa te passar um código')
  })

  it('sem saber ainda (config não carregou): não promete opcional nem obrigatório', () => {
    const f = inviteField(null)
    expect(f.placeholder).toBe('Código de convite')
    expect(f.help).toBe('Código de convite: só se seu treinador te passou um.')
  })
})

describe('inviteMissingMessage', () => {
  it('exigido e em branco: mensagem clara pedindo o código ao treinador', () => {
    expect(inviteMissingMessage(true, '')).toContain('Falta o código de convite')
    expect(inviteMissingMessage(true, '   ')).toContain('peça o código ao seu treinador')
  })

  it('opcional, desconhecido ou preenchido: não bloqueia', () => {
    expect(inviteMissingMessage(false, '')).toBeNull()
    expect(inviteMissingMessage(null, '')).toBeNull()
    expect(inviteMissingMessage(true, 'ABC123')).toBeNull()
  })
})

describe('inviteRejectedMessage', () => {
  it('recusa de convite do servidor vira texto simples', () => {
    const e = Object.assign(new Error('É necessário um código de convite válido.'), { status: 403 })
    expect(inviteRejectedMessage(e)).toContain('não foi aceito')
    expect(inviteRejectedMessage(e)).toContain('Confira o código com seu treinador')
  })

  it('outros erros não são mascarados', () => {
    expect(inviteRejectedMessage(Object.assign(new Error('Este e-mail já possui cadastro.'), { status: 409 }))).toBeNull()
    expect(inviteRejectedMessage(null)).toBeNull()
  })
})

describe('accountWhereText', () => {
  it('só neste aparelho: treinador não vê', () => {
    expect(accountWhereText({ local: true })).toContain('só neste aparelho')
    expect(accountWhereText({ local: true })).toContain('seu treinador não vê')
    expect(accountWhereText(null)).toContain('seu treinador não vê')
  })

  it('aluno na conta: treinador vê e entra de outro aparelho', () => {
    const txt = accountWhereText({ id: '1', name: 'Aluno' })
    expect(txt).toContain('salvo na sua conta')
    expect(txt).toContain('seu treinador consegue ver')
    expect(txt).toContain('outro aparelho')
  })

  it('admin na conta: sem falar de treinador dele', () => {
    const txt = accountWhereText({ id: '1', admin: true })
    expect(txt).toContain('salvo na sua conta')
    expect(txt).not.toContain('treinador')
  })

  it('nenhum texto usa jargão técnico', () => {
    for (const u of [null, { local: true }, { id: '1' }, { id: '1', admin: true }]) {
      expect(accountWhereText(u)).not.toMatch(/conta local|servidor|sincroniz/i)
    }
  })
})

describe('needsTrainerWorkout', () => {
  const aluno = { id: '1', name: 'Aluno' }
  const vazio = { routines: [], active: null }

  it('aluno logado sem treino vê o aviso', () => {
    expect(needsTrainerWorkout(aluno, vazio)).toBe(true)
    // ficha criada mas ainda sem exercícios continua sem treino
    expect(needsTrainerWorkout(aluno, { routines: [{ id: 'a', ex: [] }], active: null })).toBe(true)
  })

  it('quem já tem treino ou está treinando não vê', () => {
    expect(needsTrainerWorkout(aluno, { routines: [{ id: 'a', ex: [{ id: 'bench' }] }], active: null })).toBe(false)
    expect(needsTrainerWorkout(aluno, { routines: [], active: { name: 'A' } })).toBe(false)
  })

  it('admin (com ou sem plano), conta só neste aparelho e deslogado não veem', () => {
    expect(needsTrainerWorkout({ id: '1', admin: true }, vazio)).toBe(false)
    expect(needsTrainerWorkout({ id: '1', admin: true }, { routines: [{ id: 'a', ex: [{ id: 'x' }] }], active: null })).toBe(false)
    expect(needsTrainerWorkout({ id: 'l', local: true }, vazio)).toBe(false)
    expect(needsTrainerWorkout(null, vazio)).toBe(false)
    expect(needsTrainerWorkout(aluno, null)).toBe(false)
  })
})
