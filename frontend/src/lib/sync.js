// Interface otimista da sincronização: o dado já está salvo no aparelho e na
// tela; o servidor confirma depois. Estas funções puras decidem o rótulo do
// indicador e o ritmo das novas tentativas quando o envio falha.

// Nova tentativa com espera crescente, teto de 60s: 5, 15, 30, 60, 60…
export const retryDelayMs = attempt => {
  const steps = [5000, 15000, 30000, 60000]
  return steps[Math.min(Math.max(attempt, 0), steps.length - 1)]
}

// status: 'idle' | 'pending' | 'syncing' | 'error'
export const syncLabel = status => ({
  pending: 'Salvo neste aparelho · sincronizando…',
  syncing: 'Sincronizando…',
  error: 'Sem conexão para sincronizar · toque para tentar de novo',
}[status] || '')
