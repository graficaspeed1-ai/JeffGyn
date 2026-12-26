// Textos simples para o aluno (cadastro, onde o treino fica salvo e tela sem
// treino) — puros e testáveis, sem mudar regra nenhuma do servidor.
//
// Código de convite: o servidor só exige quando INVITE_ONLY está ligado
// (GET /api/config devolve invite_only). Hoje o cadastro é aberto
// (invite_only:false), então o campo é opcional; se um dia o servidor passar
// a exigir, o texto e a mensagem ao tentar sem código mudam junto.
// inviteOnly === null significa "ainda não sabemos" (config não carregou ou
// a rede falhou): o texto não promete que é opcional nem que é obrigatório.

export function inviteField(inviteOnly) {
  if (inviteOnly === true) return {
    placeholder: 'Código de convite (obrigatório)',
    help: 'Código de convite: seu treinador precisa te passar um código para você criar a conta. Sem ele, o cadastro não é concluído.',
  }
  if (inviteOnly === false) return {
    placeholder: 'Código de convite (opcional)',
    help: 'Código de convite: só se seu treinador te passou um. Se não recebeu, deixe em branco e crie sua conta normalmente.',
  }
  return {
    placeholder: 'Código de convite',
    help: 'Código de convite: só se seu treinador te passou um.',
  }
}

// Mensagem ao tentar criar a conta sem código quando o servidor exige um.
// Com cadastro aberto (ou sem saber ainda), não bloqueia: quem decide é o
// servidor, e a recusa dele vira inviteRejectedMessage abaixo.
export function inviteMissingMessage(inviteOnly, code) {
  if (inviteOnly !== true || String(code || '').trim()) return null
  return 'Falta o código de convite: peça o código ao seu treinador, digite aqui e tente de novo.'
}

// Recusa do servidor por convite (ex.: config não carregou e o código era
// obrigatório, ou o código digitado não vale) em linguagem simples.
export function inviteRejectedMessage(error) {
  if (!error || error.status !== 403 || !/convite|invite/i.test(error.message || '')) return null
  return 'Esse código de convite não foi aceito. Confira o código com seu treinador e tente de novo.'
}

// Onde o treino fica salvo, do jeito que o aluno entende: neste aparelho
// (treinador não vê) ou na conta (treinador vê e entra de outro aparelho).
export function accountWhereText(user) {
  if (!user || user.local) {
    return 'Seu treino fica salvo só neste aparelho e seu treinador não vê. Se trocar de aparelho, ele não vai junto — exporte uma cópia em Exportar backup, abaixo.'
  }
  if (user.admin) {
    return 'Seu treino fica salvo na sua conta: é só entrar com seu e-mail e senha em outro aparelho para ver tudo igual.'
  }
  return 'Seu treino fica salvo na sua conta e seu treinador consegue ver. É só entrar com seu e-mail e senha em outro aparelho para ver tudo igual.'
}

// Aviso "aguardando seu treinador": só para aluno logado na conta (online,
// não admin) ainda sem nenhum treino com exercícios e sem treino em andamento.
// Conta só neste aparelho não entra: o treinador não vê essa conta, então ele
// não tem como enviar treino para ela. Quem já tem treino nunca vê o aviso.
export function needsTrainerWorkout(user, S) {
  if (!user || user.local || user.admin) return false
  if (!S || S.active) return false
  const routines = Array.isArray(S.routines) ? S.routines : []
  return !routines.some(r => Array.isArray(r?.ex) && r.ex.length > 0)
}
