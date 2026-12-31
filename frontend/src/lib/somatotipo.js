// Quiz de somatotipo (tipo de corpo), pedido pelo dono a partir do carrossel
// do @meutreinador ("Entenda seu tipo de corpo", 31/12/2026): teste do punho
// + perguntas de aparência + objetivo. O próprio carrossel faz as ressalvas
// que o resultado repete na tela:
//   - é descrição visual, não um tipo fixo;
//   - o teste do punho não determina o somatotipo;
//   - aparência não mede metabolismo nem define o treino;
//   - "atlético" é descrição de aparência, não um quarto somatotipo;
//   - treine pelo objetivo: o objetivo orienta a ficha.
// Por isso o quiz devolve uma tendência (distribuição entre os três), nunca
// um rótulo fechado, e a orientação final é pelo objetivo escolhido.

export const PERGUNTAS = [
  {
    id: 'punho',
    titulo: 'O teste do punho',
    ajuda: 'Envolva um punho com o polegar e o dedo médio da outra mão. O que acontece?',
    nota: 'O teste do punho não determina seu somatotipo — ele entra como uma pista entre outras.',
    opcoes: [
      { value: 'sobrepoe', label: 'Os dedos se sobrepõem', tipo: 'ecto' },
      { value: 'encosta', label: 'Os dedos só se encostam', tipo: 'meso' },
      { value: 'nao-alcanca', label: 'Os dedos não se alcançam', tipo: 'endo' }
    ]
  },
  {
    id: 'contorno',
    titulo: 'Seu contorno hoje',
    ajuda: 'Olhando no espelho, qual descrição chega mais perto?',
    opcoes: [
      { value: 'linear', label: 'Contorno mais linear, membros longilíneos', tipo: 'ecto' },
      { value: 'ombros', label: 'Ombros mais largos, contraste entre tronco e cintura', tipo: 'meso' },
      { value: 'arredondado', label: 'Contornos arredondados, cintura menos marcada', tipo: 'endo' }
    ]
  },
  {
    id: 'volume',
    titulo: 'Volume aparente',
    ajuda: 'Como o volume do corpo aparece hoje?',
    opcoes: [
      { value: 'menor', label: 'Menor volume muscular aparente', tipo: 'ecto' },
      { value: 'relevo', label: 'Maior relevo muscular', tipo: 'meso' },
      { value: 'maior', label: 'Maior volume corporal aparente', tipo: 'endo' }
    ]
  },
  {
    id: 'tendencia',
    titulo: 'Sua tendência com o peso',
    ajuda: 'Na sua experiência, o que costuma acontecer?',
    nota: 'Percepção não é medida de metabolismo — aparência não mede metabolismo.',
    opcoes: [
      { value: 'dificil-ganhar', label: 'Tenho dificuldade de ganhar peso', tipo: 'ecto' },
      { value: 'responde', label: 'Respondo bem ao treino e mantenho com facilidade', tipo: 'meso' },
      { value: 'facil-ganhar', label: 'Ganho peso com facilidade e custa perder', tipo: 'endo' }
    ]
  },
  {
    id: 'atletico',
    titulo: 'Aparência atlética',
    ajuda: 'Hoje sua musculatura está aparente, com contornos definidos?',
    nota: 'Aparência atlética não é um quarto somatotipo — é uma descrição de aparência.',
    opcoes: [
      { value: 'sim', label: 'Sim, musculatura aparente e contornos definidos', tipo: null },
      { value: 'nao', label: 'Ainda não', tipo: null }
    ]
  },
  {
    id: 'objetivo',
    titulo: 'Treine pelo objetivo',
    ajuda: 'Qual é seu objetivo agora? É ele que orienta a ficha, não o tipo de corpo.',
    opcoes: [
      { value: 'forca', label: 'Ganhar força', tipo: null },
      { value: 'massa', label: 'Ganhar massa', tipo: null },
      { value: 'gordura', label: 'Reduzir gordura', tipo: null }
    ]
  }
]

export const TIPOS = {
  ecto: {
    nome: 'Ectomorfo',
    apelido: 'esguio',
    descricao: 'Contorno mais linear, membros longilíneos e menor volume muscular aparente.'
  },
  meso: {
    nome: 'Mesomorfo',
    apelido: 'musculoso',
    descricao: 'Ombros mais largos, maior relevo muscular e contraste entre tronco e cintura.'
  },
  endo: {
    nome: 'Endomorfo',
    apelido: 'arredondado',
    descricao: 'Contornos arredondados, cintura menos marcada e maior volume corporal aparente.'
  }
}

export const OBJETIVO_GUIA = {
  forca: 'Ganhar força: pratique os movimentos e progrida a carga.',
  massa: 'Ganhar massa: ajuste séries, esforço e recuperação.',
  gordura: 'Reduzir gordura: mantenha a musculação e a atividade regular.'
}

export const RESSALVAS = [
  'É descrição visual, não um tipo fixo — a maioria das pessoas é mistura dos três.',
  'O teste do punho não determina seu somatotipo.',
  'Aparência não mede metabolismo nem define seu treino.',
  'Atlético é descrição de aparência, não um quarto somatotipo.',
  'Treine pelo objetivo: o objetivo orienta a ficha.'
]

// respostas: { [perguntaId]: value }. Devolve null se faltar alguma resposta
// válida; senão { pontos, distribuicao (%), predominante, atletico, objetivo }.
export function resultadoQuiz(respostas) {
  if (!respostas || typeof respostas !== 'object') return null
  const pontos = { ecto: 0, meso: 0, endo: 0 }
  let pontuadas = 0
  for (const p of PERGUNTAS) {
    const op = p.opcoes.find(o => o.value === respostas[p.id])
    if (!op) return null
    if (op.tipo) { pontos[op.tipo]++; pontuadas++ }
  }
  const distribuicao = {}
  for (const k of Object.keys(pontos)) distribuicao[k] = Math.round(pontos[k] / pontuadas * 100)
  const predominante = Object.keys(pontos).sort((a, b) => pontos[b] - pontos[a])[0]
  return {
    pontos,
    distribuicao,
    predominante,
    atletico: respostas.atletico === 'sim',
    objetivo: respostas.objetivo
  }
}

export function tituloResultado(r) {
  if (!r) return ''
  const base = TIPOS[r.predominante].nome + ' (' + TIPOS[r.predominante].apelido + ')'
  return r.atletico ? 'Atlético · tendência ' + base.toLowerCase() : 'Tendência ' + base.toLowerCase()
}
