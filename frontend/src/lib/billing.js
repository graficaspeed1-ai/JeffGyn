// Mensalidades: formatação, status e texto de cobrança (sem enviar nada —
// o botão só abre o WhatsApp com o texto pronto, quem envia é o personal).
export const fmtBRL = cents => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export const monthLabel = month => {
  const [y, m] = String(month || '').split('-').map(Number)
  if (!y || !m) return month || ''
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
}

export const statusLabel = status => ({ paid: 'Pago', pending: 'Pendente', overdue: 'Atrasado' }[status] || '—')
export const statusColor = status => ({ paid: 'var(--green)', pending: 'var(--orange, #ff9500)', overdue: 'var(--red)' }[status] || 'var(--label-3)')

export function chargeText({ studentName, amountCents, dueDay, month }) {
  const first = String(studentName || '').trim().split(/\s+/)[0] || ''
  return `Olá${first ? ', ' + first : ''}! Passando para lembrar da mensalidade de ${monthLabel(month)}: ${fmtBRL(amountCents)}, com vencimento no dia ${dueDay}. Quando puder, me manda o comprovante do Pix por aqui. Obrigado!`
}

// wa.me precisa do código do país; número brasileiro sem 55 ganha o 55.
export function whatsappLink(whatsapp, text) {
  const digits = String(whatsapp || '').replace(/\D/g, '')
  if (digits.length < 10) return null
  const full = digits.startsWith('55') && digits.length >= 12 ? digits : '55' + digits
  return 'https://wa.me/' + full + '?text=' + encodeURIComponent(text)
}

export const shiftMonth = (month, delta) => {
  const [y, m] = String(month).split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}
export const thisMonth = () => {
  const d = new Date()
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}
