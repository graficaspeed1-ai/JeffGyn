// Validação na hora, junto do campo: cada função devolve a mensagem de erro
// (string) ou '' quando está válido. Puras, sem estado — a tela decide quando
// mostrar (ao sair do campo ou ao tentar enviar; enquanto digita, só depois
// que o campo já foi tocado, para não gritar erro em campo ainda vazio).

export const emailError = v => {
  const s = String(v || '').trim()
  if (!s) return 'Informe seu e-mail.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'Confira o e-mail: falta algo como nome@exemplo.com.'
  return ''
}

export const nameError = v => {
  const s = String(v || '').trim()
  if (s.length < 2) return 'Informe seu nome (pelo menos 2 caracteres).'
  return ''
}

export const passwordError = (v, min = 8) => {
  const s = String(v || '')
  if (!s) return 'Informe a senha.'
  if (s.length < min) return `A senha precisa ter pelo menos ${min} caracteres (faltam ${min - s.length}).`
  return ''
}

export const confirmError = (password, confirm) => {
  if (!String(confirm || '')) return 'Confirme a senha.'
  if (password !== confirm) return 'As senhas não conferem.'
  return ''
}

export const requiredError = (v, label) =>
  String(v || '').trim() ? '' : `Informe ${label}.`

// Valor em reais digitado como "120", "120,00" ou "1.200,50".
export const moneyError = v => {
  const s = String(v || '').trim()
  if (!s) return 'Informe o valor.'
  const n = Number(s.replace(/\./g, '').replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return 'Confira o valor: use algo como 120,00.'
  return ''
}

export const dueDayError = v => {
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1 || n > 31) return 'Dia do vencimento: de 1 a 31.'
  return ''
}

// WhatsApp opcional; se preencher, precisa parecer DDD + número.
export const whatsappError = v => {
  const digits = String(v || '').replace(/\D/g, '')
  if (!digits) return ''
  const local = digits.startsWith('55') && digits.length > 11 ? digits.slice(2) : digits
  if (local.length < 10 || local.length > 11) return 'Confira o WhatsApp: DDD + número, ex.: 27 99999-8888.'
  return ''
}

// Formata o WhatsApp enquanto digita: 27 99999-8888 (sem mudar o número).
export const formatWhatsapp = v => {
  let d = String(v || '').replace(/\D/g, '')
  if (d.startsWith('55') && d.length > 11) d = d.slice(2)
  d = d.slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 6) return d.slice(0, 2) + ' ' + d.slice(2)
  if (d.length <= 10) return d.slice(0, 2) + ' ' + d.slice(2, 6) + '-' + d.slice(6)
  return d.slice(0, 2) + ' ' + d.slice(2, 7) + '-' + d.slice(7)
}

// Número opcional dentro de uma faixa (peso/altura da anamnese).
export const rangeError = (v, min, max, label) => {
  const s = String(v ?? '').trim()
  if (!s) return ''
  const n = Number(s.replace(',', '.'))
  if (!Number.isFinite(n) || n < min || n > max) return `Confira ${label}: entre ${min} e ${max}.`
  return ''
}
