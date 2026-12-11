/**
 * Regras unificadas de conversão para o Projeto Guerra.
 * Compartilhada entre MeuPainel, Equipe (Líder) e Dashboard.
 */

export interface ConversaoCheckable {
  desfecho?: string | null
  numero_pedido?: string | null
  pedido?: string | null
  pedido_reativacao?: string | null
  reagendado_para?: string | null
  tipo?: string | null
  operador?: string | null
  cliente?: string | null
  expand?: {
    cliente?: {
      id?: string
      estado?: string | null
      operador?: string | null
      operador_reativacao?: string | null
      codigo?: string | null
    } | null
    operador?: {
      id?: string
      name?: string | null
    } | null
  } | null
}

/** Deduplica a representação duplicada do mesmo fechamento, preservando atendimentos distintos. */
export function deduplicarAtendimentos<T extends ConversaoCheckable & { created?: string; id?: string }>(
  itens: T[],
): T[] {
  const ordenados = [...itens]
    .filter((item) => item.tipo === 'formulario')
    .sort((a, b) => new Date(b.created || 0).getTime() - new Date(a.created || 0).getTime())
  const ultimaOcorrencia = new Map<string, number>()
  return ordenados.filter((item) => {
    const clienteId = String(item.cliente || item.expand?.cliente?.id || '')
    const instante = new Date(item.created || 0).getTime()
    if (!clienteId || !Number.isFinite(instante)) return true
    const chave = `${clienteId}|${item.operador || ''}|${item.desfecho || ''}`
    const anterior = ultimaOcorrencia.get(chave)
    if (anterior !== undefined && anterior - instante <= 10000) return false
    ultimaOcorrencia.set(chave, instante)
    return true
  })
}

/**
 * Define se uma interação ou desfecho comercial configura uma CONVERSÃO (Reativação Real com Atendimento).
 *
 * Regra unificada do Projeto Guerra (alinhada a isReativacaoRealCond):
 * Uma conversão só conta se preencher cumulativamente:
 * 1. O cliente está no estado 'reativado' (ou possui histórico confirmado de reativação pelo operador)
 * 2. A reativação teve OPERADOR identificado (interação.operador ou cliente.operador preenchido)
 * 3. Teve atendimento real da equipe:
 *    - Desfecho comercial de reativação ('reativado', 'reativado_com_pedido', 'fechou_pedido')
 *    - OU número de pedido preenchido gerado pelo operador
 *
 * Registros de importação/cruzamento sem operador ou clientes que não estão reativados
 * NÃO são conversões da equipe.
 */
export function isConversao(item?: ConversaoCheckable | null): boolean {
  if (!item) return false
  // Conversão é um resultado de ficha finalizada. Ligações, notas e eventos
  // de faturamento/status não criam conversão por si só.
  if (item.tipo && item.tipo !== 'formulario') return false

  // 1. Operador obrigatório: deve existir operador na interação ou no cliente atendido
  const opId = (
    item.operador ||
    item.expand?.operador?.id ||
    item.expand?.cliente?.operador ||
    item.expand?.cliente?.operador_reativacao ||
    ''
  ).trim()
  if (!opId) {
    return false
  }

  const d = String(item.desfecho || '')
    .trim()
    .toLowerCase()

  // Explicit conversion outcomes are historical events; later client state
  // changes must not erase the conversion from an employee's performance.
  if (d === 'reativado' || d === 'reativado_com_pedido' || d === 'fechou_pedido') {
    return true
  }

  // 2. Estado do cliente associado: se o objeto cliente expandido estiver presente,
  // validar se está no estado 'reativado' (a mesma exigência de isReativacaoRealCond).
  if (item.expand?.cliente) {
    const estadoCliente = (item.expand.cliente.estado || '').trim().toLowerCase()
    if (estadoCliente !== 'reativado') {
      return false
    }
  }

  // 3. Atendimento real com desfecho de reativação ou número de pedido válido
  // If there is no explicit conversion outcome, infer it only from a valid order.
  // Faturamento e outros eventos de status podem carregar o pedido/NF. Eles
  // comprovam faturamento, mas não criam uma segunda conversão.
  // Em finalizações antigas sem desfecho explícito, um pedido válido pode
  // servir como evidência de conversão.
  const numPed = String(item.numero_pedido || item.pedido || item.pedido_reativacao || '').trim()
  if (numPed && numPed !== '0' && numPed !== '-' && numPed.toLowerCase() !== 'null') {
    return true
  }

  return false
}

/**
 * Define se um atendimento é contabilizado como tentativa/chamada comercial efetiva.
 */
export function isLigacaoOuChamada(item?: ConversaoCheckable | null): boolean {
  if (!item) return false
  // Ligação é exclusivamente uma ação de contato iniciada pelos botões
  // Telefone ou WhatsApp. Formulário/desfecho representa atendimento, não ligação.
  return item.tipo === 'ligacao' || item.tipo === 'whatsapp'
}

/**
 * Identifica uma ação de follow-up agendada pelo operador.
 * Transferências podem carregar uma data operacional de prioridade em
 * `reagendado_para`, mas não são reagendamentos comerciais do questionário.
 */
export function isReagendamento(item?: ConversaoCheckable | null): boolean {
  if (!item) return false
  const desfecho = String(item.desfecho || '').trim().toLowerCase()
  if (desfecho === 'reagendado') return true
  return !desfecho && item.tipo === 'formulario' && Boolean(item.reagendado_para)
}

/**
 * Calcula a taxa de conversão percentual unificada (0 a 100).
 */
export function calcularTaxaConversao(conversoes: number, denominadores: number): number {
  if (!denominadores || denominadores <= 0) return 0
  return Math.round((conversoes / denominadores) * 100)
}
