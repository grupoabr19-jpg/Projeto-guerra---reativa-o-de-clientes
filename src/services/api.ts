import pb from '@/lib/pocketbase/client'
import { calculateRankingData } from './gamificacao'
import { getBrasiliaDateStr, getBrasiliaParts, createBrasiliaDate } from '@/lib/expediente'
import { deduplicarAtendimentos, isConversao, isReagendamento, calcularTaxaConversao } from '@/lib/conversao'
import type {
  Cliente,
  Interacao,
  RespostaFormulario,
  Importacao,
  Configuracao,
  Regiao,
  User,
  MetricasAtivosRemovidos,
  ClienteAtivoRemovidoItem,
} from '@/types'

export async function fetchClientes(params?: {
  page?: number
  perPage?: number
  filter?: string
  sort?: string
  expand?: string
  searchTerm?: string
  regiao?: string
  estado?: string
  categoria?: string
  apenasPedidosEmAberto?: boolean
  allowedRegioes?: string[]
}) {
  const page = params?.page || 1
  const perPage = params?.perPage || 50
  const sort = params?.sort || '-score'

  // Montagem robusta de filtro server-side
  const filterParts: string[] = []

  if (params?.filter) {
    filterParts.push(params.filter)
  }

  // Permissão de região (lider/supervisor com rotas atribuídas)
  if (params?.allowedRegioes && params.allowedRegioes.length > 0) {
    const regConds = params.allowedRegioes.map((r) => {
      const up = r.trim().toUpperCase()
      if (up === 'BRAGANÇA' || up === 'BRAGANCA') {
        return "(regiao = 'BRAGANÇA' || regiao = 'BRAGANCA' || regiao = 'BRAGANÇA PAULISTA' || regiao = 'BRAGANCA PAULISTA')"
      }
      if (up === 'CAMBUÍ' || up === 'CAMBUI') {
        return "(regiao = 'CAMBUÍ' || regiao = 'CAMBUI' || regiao = 'MICRO-REGIÃO' || regiao = 'MICRO REGIAO')"
      }
      if (
        up === 'POÇOS DE CALDAS' ||
        up === 'POCOS DE CALDAS' ||
        up === 'POÇOS CALDAS' ||
        up === 'POCOS CALDAS'
      ) {
        return "(regiao = 'POÇOS DE CALDAS' || regiao = 'POCOS DE CALDAS' || regiao = 'POÇOS CALDAS' || regiao = 'POCOS CALDAS')"
      }
      if (up === 'JUNDIAÍ' || up === 'JUNDIAI') return "(regiao = 'JUNDIAÍ' || regiao = 'JUNDIAI')"
      if (up === 'ITAJUBÁ' || up === 'ITAJUBA') return "(regiao = 'ITAJUBÁ' || regiao = 'ITAJUBA')"
      return `regiao = '${r}'`
    })
    filterParts.push(`(${regConds.join(' || ')})`)
  }

  // Filtro de Região selecionada no dropdown
  if (params?.regiao && params.regiao !== 'todas') {
    const reg = params.regiao.trim()
    const up = reg.toUpperCase()
    if (up === 'SEM REGIÃO' || up === 'SEM REGIAO') {
      filterParts.push("(regiao = '' || regiao = 'Sem Região' || regiao = 'SEM REGIAO')")
    } else if (up === 'BRAGANÇA' || up === 'BRAGANCA') {
      filterParts.push(
        "(regiao = 'BRAGANÇA' || regiao = 'BRAGANCA' || regiao = 'BRAGANÇA PAULISTA' || regiao = 'BRAGANCA PAULISTA')",
      )
    } else if (up === 'CAMBUÍ' || up === 'CAMBUI') {
      filterParts.push(
        "(regiao = 'CAMBUÍ' || regiao = 'CAMBUI' || regiao = 'MICRO-REGIÃO' || regiao = 'MICRO REGIAO')",
      )
    } else if (
      up === 'POÇOS DE CALDAS' ||
      up === 'POCOS DE CALDAS' ||
      up === 'POÇOS CALDAS' ||
      up === 'POCOS CALDAS'
    ) {
      filterParts.push(
        "(regiao = 'POÇOS DE CALDAS' || regiao = 'POCOS DE CALDAS' || regiao = 'POÇOS CALDAS' || regiao = 'POCOS CALDAS')",
      )
    } else if (up === 'JUNDIAÍ' || up === 'JUNDIAI') {
      filterParts.push("(regiao = 'JUNDIAÍ' || regiao = 'JUNDIAI')")
    } else if (up === 'ITAJUBÁ' || up === 'ITAJUBA') {
      filterParts.push("(regiao = 'ITAJUBÁ' || regiao = 'ITAJUBA')")
    } else {
      filterParts.push(`regiao = '${reg}'`)
    }
  }

  // Filtro de Estado/Status
  if (params?.estado && params.estado !== 'todos') {
    if (params.estado === 'pedido_em_aberto') {
      filterParts.push('pedido_em_aberto = true')
    } else {
      filterParts.push(`estado = '${params.estado}'`)
    }
  }

  // Filtro direto de Pedidos em Aberto
  if (params?.apenasPedidosEmAberto) {
    filterParts.push('pedido_em_aberto = true')
  }

  // Filtro de Categoria de Base
  if (params?.categoria && params.categoria !== 'todas') {
    if (params.categoria === 'cliente_final') {
      filterParts.push("base_categoria = 'cliente_final'")
    } else if (params.categoria === 'atacado_fora_mapa') {
      filterParts.push("base_categoria = 'atacado_fora_mapa'")
    } else if (params.categoria === 'sem_dono_equipe') {
      filterParts.push('sem_dono_equipe = true')
    } else if (params.categoria === 'normal') {
      filterParts.push("(base_categoria = 'normal' || base_categoria = '')")
    }
  }

  // Busca textual no servidor (código, nome, telefone, whatsapp, cpf_cnpj)
  if (params?.searchTerm && params.searchTerm.trim()) {
    const rawTerm = params.searchTerm.trim()
    const cleanTerm = rawTerm.replace(/['"\\]/g, '')
    const digitsOnly = cleanTerm.replace(/\D/g, '')

    const orClauses = [
      `codigo ~ '${cleanTerm}'`,
      `nome ~ '${cleanTerm}'`,
      `telefone ~ '${cleanTerm}'`,
      `whatsapp ~ '${cleanTerm}'`,
      `cpf_cnpj ~ '${cleanTerm}'`,
    ]

    if (digitsOnly && digitsOnly.length >= 3 && digitsOnly !== cleanTerm) {
      orClauses.push(`telefone ~ '${digitsOnly}'`)
      orClauses.push(`whatsapp ~ '${digitsOnly}'`)
      orClauses.push(`cpf_cnpj ~ '${digitsOnly}'`)
    }

    filterParts.push(`(${orClauses.join(' || ')})`)
  }

  const finalFilter = filterParts.length > 0 ? filterParts.join(' && ') : undefined

  return pb.collection('clientes').getList<Cliente>(page, perPage, {
    filter: finalFilter,
    sort,
    expand: params?.expand,
  })
}

export async function fetchVendas(options?: { status?: string; pedido?: string; dataInicial?: string; dataFinal?: string }) {
  const params = new URLSearchParams()
  if (options?.status) params.set('status', options.status)
  if (options?.pedido) params.set('pedido', options.pedido)
  if (options?.dataInicial) params.set('data_inicial', options.dataInicial)
  if (options?.dataFinal) params.set('data_final', options.dataFinal)
  const res = await fetch(`${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/vendas?${params}`, {
    headers: { Authorization: pb.authStore.token },
  })
  if (!res.ok) throw new Error('Não foi possível carregar as vendas')
  return res.json() as Promise<{ items: import('@/types').Venda[]; total: number }>
}

export async function createVendaPipeline(data: {
  cliente_id: string
  cotacao: { valor: number; peso_kg: number; preco_kg: number; codigo?: string }
  pedidos: Array<{ numero: string; valor: number; peso_kg: number; preco_kg: number; previsao?: string; observacoes?: string }>
}) {
  const res = await fetch(`${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/vendas`, {
    method: 'POST', headers: { Authorization: pb.authStore.token, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })
  if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || 'Não foi possível registrar a venda') }
  return res.json() as Promise<{ ok: boolean; venda_id: string }>
}

export async function fetchClienteById(id: string) {
  return pb.collection('clientes').getOne<Cliente>(id, {
    expand: 'operador',
  })
}

export async function updateCliente(id: string, data: Partial<Cliente>) {
  return pb.collection('clientes').update<Cliente>(id, data)
}

export async function fetchInteracoesByCliente(clienteId: string) {
  return pb.collection('interacoes').getFullList<Interacao>({
    filter: `cliente = '${clienteId}'`,
    sort: '-created',
    expand: 'operador,respostas_formulario_via_interacao',
  })
}

export async function fetchRespostasFormularioByCliente(clienteId: string) {
  try {
    return await pb.collection('respostas_formulario').getFullList<RespostaFormulario>({
      filter: `cliente = '${clienteId}'`,
      sort: '-created',
    })
  } catch {
    return []
  }
}

export async function createInteracao(data: {
  cliente: string
  operador: string
  tipo: 'ligacao' | 'whatsapp' | 'email' | 'status' | 'nota' | 'formulario'
  conteudo?: string
  desfecho?: string
  motivo?: string
  reagendado_para?: string
  numero_pedido?: string
  estado_anterior?: string
  estado_novo?: string
}) {
  return pb.collection('interacoes').create<Interacao>(data)
}

export async function saveRespostasFormulario(data: {
  cliente: string
  operador: string
  interacao?: string
  respostas: Record<string, unknown>
  desfecho: string
  valor_potencial?: number
  toneladas_potencial?: number
  /** Unidade em que o valor bruto foi digitado (padrão e canônico: kg). */
  unidade_peso?: 'kg' | 'ton'
  anexos?: File[]
}) {
  const formData = new FormData()
  formData.append('cliente', data.cliente)
  formData.append('operador', data.operador)
  if (data.interacao) {
    formData.append('interacao', data.interacao)
  }
  formData.append('desfecho', data.desfecho)
  formData.append('respostas', JSON.stringify(data.respostas || {}))

  if (data.valor_potencial !== undefined && data.valor_potencial !== null) {
    formData.append('valor_potencial', String(data.valor_potencial))
  }
  if (data.toneladas_potencial !== undefined && data.toneladas_potencial !== null) {
    formData.append('toneladas_potencial', String(data.toneladas_potencial))
  }
  if (data.unidade_peso) {
    formData.append('unidade_peso', data.unidade_peso)
  }

  if (data.anexos && data.anexos.length > 0) {
    const limitedFiles = data.anexos.slice(0, 3)
    for (const file of limitedFiles) {
      formData.append('anexos', file)
    }
  }

  return pb.collection('respostas_formulario').create<RespostaFormulario>(formData)
}

export async function vincularRespostaFormulario(respostaId: string, interacaoId: string) {
  return pb.collection('respostas_formulario').update<RespostaFormulario>(respostaId, {
    interacao: interacaoId,
  })
}

export function getFileUrl(collectionName: string, recordId: string, fileName: string): string {
  const basePbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  return `${basePbUrl}/api/files/${collectionName}/${recordId}/${encodeURIComponent(fileName)}`
}

export async function fetchUltimaRespostaFormulario(clienteId: string) {
  try {
    const list = await pb.collection('respostas_formulario').getList<RespostaFormulario>(1, 1, {
      filter: `cliente = '${clienteId}'`,
      sort: '-created',
    })
    return list.items[0] || null
  } catch {
    return null
  }
}

/**
 * Busca todas as fichas de atendimento (respostas_formulario) preenchidas por um operador,
 * com filtro opcional por período e região, com expand de cliente e operador, ordenadas da mais recente para a mais antiga (-created).
 */
export async function fetchFichasAtendimentoPorOperador(options: {
  operadorId: string
  periodo?: import('@/types').PeriodoAtendimentoFiltro
  regiao?: string
}): Promise<RespostaFormulario[]> {
  const { operadorId, periodo = 'total', regiao } = options

  const now = new Date()
  let dateFilter = ''
  if (periodo === 'hoje') {
    const inicioHojeBrt = createBrasiliaDate(
      getBrasiliaParts(now).year,
      getBrasiliaParts(now).month,
      getBrasiliaParts(now).day,
      0,
      0,
    )
    dateFilter = `created >= '${inicioHojeBrt.toISOString().replace('T', ' ').slice(0, 19)}'`
  } else if (periodo === '7dias') {
    const seteDiasAtras = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    dateFilter = `created >= '${getBrasiliaDateStr(seteDiasAtras)} 00:00:00'`
  } else if (periodo === '30dias') {
    const trintaDiasAtras = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
    dateFilter = `created >= '${getBrasiliaDateStr(trintaDiasAtras)} 00:00:00'`
  }

  const filters: string[] = [`operador = '${operadorId}'`]
  if (dateFilter) {
    filters.push(dateFilter)
  }

  try {
    const records = await pb.collection('respostas_formulario').getFullList<RespostaFormulario>({
      filter: filters.join(' && '),
      sort: '-created',
      expand: 'cliente,operador',
    })

    if (!regiao || regiao === 'todas') {
      return records
    }

    const regiaoUpper = regiao.trim().toUpperCase()
    return records.filter((rec) => {
      const cli = rec.expand?.cliente
      const cliRegiao = cli?.regiao ? cli.regiao.trim().toUpperCase() : ''
      if (regiaoUpper === 'SEM REGIÃO' || regiaoUpper === 'SEM REGIAO') {
        return !cliRegiao
      }
      return (
        cliRegiao === regiaoUpper ||
        cliRegiao.includes(regiaoUpper) ||
        regiaoUpper.includes(cliRegiao)
      )
    })
  } catch (err) {
    console.error('Falha ao buscar fichas de atendimento por operador:', err)
    return []
  }
}

export async function fetchImportacoes() {
  return pb.collection('importacoes').getFullList<Importacao>({
    sort: '-created',
    expand: 'criado_por',
  })
}

export async function fetchConfiguracoes() {
  return pb.collection('configuracoes').getFullList<Configuracao>()
}

export async function updateConfiguracao(chave: string, valor: Record<string, unknown>) {
  const existing = await pb
    .collection('configuracoes')
    .getFirstListItem<Configuracao>(`chave = '${chave}'`)
  return pb.collection('configuracoes').update<Configuracao>(existing.id, { valor })
}

/**
 * Busca a configuração de metas operacionais (endpoint com fallback para collection).
 * Acessível a qualquer perfil autenticado (operador, líder, supervisor, admin).
 */
export async function fetchMetasOperacionais(): Promise<import('@/types').MetasOperacionaisConfig> {
  try {
    const res = await fetch(`${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/metas`, {
      headers: {
        Authorization: pb.authStore.token,
      },
    })
    if (res.ok) {
      return (await res.json()) as import('@/types').MetasOperacionaisConfig
    }
  } catch {
    /* intentionally ignored */
  }

  // Fallback direto via SDK
  try {
    const rec = await pb
      .collection('configuracoes')
      .getFirstListItem<Configuracao>("chave = 'metas_operacionais'")
    if (rec && rec.valor) {
      return rec.valor as unknown as import('@/types').MetasOperacionaisConfig
    }
  } catch {
    /* intentionally ignored */
  }

  return {
    global: { contatos_dia: 0, conversoes_semana: 0 },
    por_regiao: {},
  }
}

/**
 * Salva a configuração de metas operacionais (exclusivo ADMIN).
 */
export async function saveMetasOperacionais(
  metas: import('@/types').MetasOperacionaisConfig,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/metas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: pb.authStore.token,
    },
    body: JSON.stringify(metas),
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || err.message || 'Falha ao salvar metas operacionais')
  }

  return res.json()
}

// Regiões de Atendimento
export async function fetchRegioes() {
  return pb.collection('regioes').getFullList<Regiao>({
    sort: 'ordem',
  })
}

export async function updateRegiao(id: string, data: Partial<Regiao>) {
  return pb.collection('regioes').update<Regiao>(id, data)
}

export async function createRegiao(data: Partial<Regiao>) {
  return pb.collection('regioes').create<Regiao>(data)
}

// Queue API calls
export async function reserveNextQueueClient(options?: {
  segmento?: string
  ordenacao?: 'score' | 'antigos' | 'novos'
  devolver_e_proximo?: boolean
  cliente_atual_id?: string
  rascunho_respostas?: Record<string, unknown>
  max_dias_inatividade?: number | null
}) {
  const res = await fetch(`${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/reserve-next`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: pb.authStore.token,
    },
    body: JSON.stringify(options || {}),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    let msg = err.error || err.message || 'Falha ao reservar cliente na fila'
    if (msg === 'Something went wrong while processing your request.') {
      msg =
        'Instabilidade temporária no servidor ao processar a reserva. Tente novamente em instantes.'
    }
    throw new Error(msg)
  }
  return res.json() as Promise<{
    cliente: Cliente | null
    ja_reservado: boolean
    carteira_esgotada?: boolean
    segmento_zerado?: boolean
    filtro_inatividade_zerado?: boolean
    carteira_indisponivel?: boolean
    max_dias_inatividade?: number | null
    total_carteira_sem_filtro?: number
    total_acima_do_corte?: number
    segunda_passada_executada?: boolean
    message: string
  }>
}

export interface ClienteBuscaCarteiraItem {
  id: string
  codigo: string
  nome: string
  regiao: string
  vendedor: string
  segmento: string
  dias_sem_faturar: number
  faixa: string
  score: number
  estado: string
  operador?: string
  lock_timestamp?: string
  ultimo_faturamento_data?: string
  ultimo_contato: string
  telefone?: string
  whatsapp?: string
  standby_ate?: string
  reativado_em?: string
  em_standby?: boolean
  pedido_em_aberto?: boolean
  status_faturamento?: string
  pedido_reativacao?: string
}

/**
 * Busca clientes por nome/código estritamente dentro da carteira do operador logado.
 * Retorna no máximo 20 registros e valida no servidor o vendedor da rota ou DDDs do atacado.
 */
export async function searchClientesCarteira(
  termo: string,
  options?: { max_dias_inatividade?: number | null },
): Promise<{
  items: ClienteBuscaCarteiraItem[]
  total: number
  termo: string
}> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/search-carteira`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify({
        termo,
        max_dias_inatividade: options?.max_dias_inatividade ?? null,
      }),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || err.message || 'Falha ao buscar clientes na carteira')
  }
  return res.json()
}

/**
 * Reserva um cliente específico da carteira do operador logado com lock de 30 min.
 * Permite que o operador abra a ficha de um cliente encontrado na busca para atendê-lo
 * ou eliminá-lo da base como "Cliente Ativo — Fora da Base".
 */
export interface ReserveSpecificError extends Error {
  isStandby?: boolean
  standbyAte?: string
  clienteId?: string
  clienteNome?: string
  clienteCodigo?: string
}

export async function reserveSpecificQueueClient(clienteId: string): Promise<{
  cliente: Cliente
  message: string
}> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/reserve-specific`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify({ cliente_id: clienteId }),
    },
  )
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}))
    let msg = errData.error || errData.message || 'Falha ao reservar cliente'
    if (msg === 'Something went wrong while processing your request.') {
      msg =
        'Instabilidade temporária no servidor ao processar a reserva. Tente novamente em instantes.'
    }
    const error = new Error(msg) as ReserveSpecificError
    if (errData.is_standby) {
      error.isStandby = true
      error.standbyAte = errData.standby_ate
      error.clienteId = errData.cliente_id || clienteId
      error.clienteNome = errData.cliente_nome
      error.clienteCodigo = errData.cliente_codigo
    }
    throw error
  }
  return res.json()
}

/**
 * Destrava um cliente em standby de 60 dias (exclusivo para perfil admin).
 * Remove o standby_ate e reativado_em e, se estava como 'reativado', devolve para 'na_base'.
 * Registra rastro de auditoria no servidor (eventos_log e timeline).
 */
export async function destravarClienteStandby(
  clienteId: string,
  motivo?: string,
): Promise<{ ok: boolean; message: string; cliente: Cliente }> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/destravar-standby`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify({
        cliente_id: clienteId,
        motivo: motivo || 'Destrave manual de standby autorizado por administrador',
      }),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || err.message || 'Falha ao destravar cliente em standby')
  }
  return res.json()
}

/**
 * Superpoder Admin: destrava um cliente fechado como "não quer negociar"
 * (venda perdida) ou outro desfecho fechado, devolvendo-o à fila/carteira
 * para novo trabalho de reativação/follow-up. Opcionalmente reatribui o
 * cliente a qualquer vendedor. Exclusivo do perfil admin (backend retorna 403
 * para operador/líder/supervisor). Histórico e blindagens preservados.
 */
export async function adminDestravarCliente(
  clienteId: string,
  novoVendedor?: string,
  motivo?: string,
): Promise<{ ok: boolean; message: string; cliente: Cliente }> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/admin-destravar-cliente`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify({
        cliente_id: clienteId,
        novo_vendedor: novoVendedor || undefined,
        motivo: motivo || 'Destrava manual autorizada pelo Administrador',
      }),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || err.message || 'Falha ao destravar cliente')
  }
  return res.json()
}

export interface EditarAtendimentoFechadoAdminData {
  cliente_id: string
  respostas: Record<string, unknown>
  desfecho: string
  observacoes?: string
  motivo_edicao: string
  valor_potencial?: number
  toneladas_potencial?: number
  unidade_peso?: string
}

/**
 * Edita a ficha e desfecho de um atendimento já concluído/fechado (exclusivo admin).
 * Preserva o status de standby/fora da fila intacto e grava rastro de auditoria dupla.
 */
export async function editarAtendimentoFechadoAdmin(
  data: EditarAtendimentoFechadoAdminData,
): Promise<{ ok: boolean; message: string; cliente: Cliente }> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/editar-atendimento-fechado`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify(data),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || err.message || 'Falha ao editar atendimento fechado')
  }
  return res.json()
}

export interface EditarPesoAdminData {
  cliente_id: string
  peso: number
  unidade: 'kg' | 't'
  observacao?: string
}

/**
 * Edita o peso/tonelagem de um cliente (exclusivo admin).
 * Envia o valor BRUTO + unidade explícita (kg|t); o backend normaliza para kg canônico,
 * grava em clientes.toneladas_historico e registra auditoria em eventos_log.
 */
export async function editarPesoAdmin(data: EditarPesoAdminData): Promise<{
  ok: boolean
  message: string
  cliente: { id: string; kg_novo: number; kg_anterior: number }
}> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/editar-peso-admin`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify(data),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || err.message || 'Falha ao editar peso')
  }
  return res.json()
}

export async function fetchInteracoesByOperador(operadorId: string) {
  const interacoes = await pb.collection('interacoes').getFullList<Interacao>({
    filter: `operador = '${operadorId}'`,
    sort: '-created',
    expand: 'cliente',
  })

  const respostas = await pb
    .collection('respostas_formulario')
    .getFullList<any>({
      filter: `operador = '${operadorId}'`,
      sort: '-created',
      expand: 'cliente,operador',
    })
    .catch(() => [] as any[])

  return consolidarHistoricoAtendimentos(interacoes, respostas)
}

export function consolidarHistoricoAtendimentos(interacoes: Interacao[], respostas: RespostaFormulario[]): Interacao[] {
  const idsInteracoes = new Set(interacoes.map((interacao) => interacao.id))
  const respostasSemInteracao = respostas.filter((resposta) => {
    if (resposta.interacao && idsInteracoes.has(resposta.interacao)) return false

    // Compatibilidade com finalizações antigas: antes do vínculo entre as
    // coleções, o mesmo fechamento era gravado uma vez em cada coleção.
    // Não removemos o histórico; apenas não o contamos duas vezes no painel.
    const respostaClienteId = String(
      resposta.cliente || '',
    )
    const respostaTs = new Date(resposta.created || 0).getTime()
    return !interacoes.some((interacao) => {
      const interacaoClienteId = String(interacao.cliente || '')
      if (interacao.tipo !== 'formulario' || interacao.operador !== resposta.operador) return false
      if (!respostaClienteId || respostaClienteId !== interacaoClienteId) return false
      if (String(resposta.desfecho || '') !== String(interacao.desfecho || '')) return false
      const interacaoTs = new Date(interacao.created || 0).getTime()
      return Number.isFinite(respostaTs) && Number.isFinite(interacaoTs) && Math.abs(respostaTs - interacaoTs) <= 10000
    })
  })

  // O fluxo novo grava a resposta do questionário separadamente. Consolida as
  // duas fontes e ignora somente a resposta que já aponta para uma interação
  // existente, evitando duplicar ligações e conversões.
  const respostasComoInteracoes = respostasSemInteracao.map((resposta: any) => ({
    id: `resposta_${resposta.id}`,
    collectionId: 'respostas_formulario',
    collectionName: 'respostas_formulario',
    created: resposta.created,
    updated: resposta.updated,
    cliente: resposta.cliente,
    operador: resposta.operador,
    tipo: 'formulario',
    desfecho: resposta.desfecho || '',
    numero_pedido: resposta.numero_pedido || resposta.pedido_reativacao || '',
    conteudo: resposta.observacoes || '',
    expand: resposta.expand,
  })) as Interacao[]

  return [...interacoes, ...respostasComoInteracoes].sort(
    (a, b) => new Date(b.created || 0).getTime() - new Date(a.created || 0).getTime(),
  )
}

/**
 * Busca clientes reagendados atribuídos a um operador.
 * DEFINIÇÃO UNIFICADA (Auditoria de Consistência):
 * Um cliente reagendado pertence à carteira de follow-up do operador se:
 * 1. O operador foi quem agendou o follow-up (`reagendado_operador = operadorId`) OU
 * 2. O cliente foi repassado / atribuído atualmente a ele (`operador = operadorId`),
 * desde que possua data de reagendamento ativa (`reagendado_para != ''`).
 * Esta regra unifica exatamente a visão de "Meu Painel" e "Dashboard/Equipe".
 */
export async function fetchClientesReagendadosOperador(operadorId: string) {
  return pb.collection('clientes').getFullList<Cliente>({
    filter: `(reagendado_operador = '${operadorId}' || operador = '${operadorId}') && reagendado_para != ''`,
    sort: '-prioridade_transferencia,reagendado_para',
  })
}

export async function releaseQueueLock(clienteId: string, rascunho?: Record<string, unknown>) {
  const res = await fetch(`${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/release-lock`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: pb.authStore.token,
    },
    body: JSON.stringify({ cliente_id: clienteId, rascunho_respostas: rascunho }),
  })
  return res.json()
}

export async function transferClienteOperador(data: {
  cliente_id: string
  destino_operador_id: string
  motivo?: string
  rascunho_respostas?: Record<string, unknown>
}) {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/transfer-client`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify(data),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || err.message || 'Falha ao transferir cliente')
  }
  return res.json()
}

export async function fetchUsers() {
  return pb.collection('users').getFullList<User>({ sort: 'name' })
}

export async function updateUserProfile(userId: string, data: Partial<User>) {
  return pb.collection('users').update<User>(userId, data)
}

export async function deleteUser(userId: string) {
  return pb.collection('users').delete(userId)
}

export type AtendimentoTentativa = {
  id: string
  cliente: string
  interacao?: string
  operador: string
  resultado: string
  pessoa_contatada?: string
  cargo_contatado?: string
  canal?: string
  observacao?: string
  melhor_horario?: string
  realizada_em: string
  proxima_tentativa_em?: string
  origem?: string
  created: string
  updated: string
}

export type TarefaAtendimento = {
  id: string
  cliente: string
  interacao?: string
  responsavel: string
  tipo: string
  status: 'aberta' | 'em_andamento' | 'concluida' | 'cancelada'
  prazo: string
  canal?: string
  descricao?: string
  origem?: string
  concluida_em?: string
  created: string
  updated: string
}

export type DocumentoFiscal = {
  id: string
  cliente?: string
  pedido?: string
  numero_nf: string
  data_emissao?: string
  valor_total?: number
  peso_kg?: number
  peso_informado?: boolean
  codigo_cliente_origem?: string
  documento_fiscal_origem?: string
  origem: string
  id_externo?: string
  status_vinculo: 'pendente' | 'validado' | 'divergente' | 'sem_vinculo'
  motivo_divergencia?: string
  importado_em?: string
  created: string
  updated: string
}

export async function fetchAtendimentoTentativas(clienteId: string) {
  return pb.collection('atendimento_tentativas').getFullList<AtendimentoTentativa>({
    filter: `cliente = '${clienteId.replace(/'/g, "\\'")}'`,
    sort: '-realizada_em',
  })
}

export async function createAtendimentoTentativa(
  data: Omit<AtendimentoTentativa, 'id' | 'created' | 'updated'>,
) {
  return pb.collection('atendimento_tentativas').create<AtendimentoTentativa>(data)
}

export async function fetchTarefasAtendimento(options?: {
  clienteId?: string
  responsavel?: string
  status?: TarefaAtendimento['status']
}) {
  const filters: string[] = []
  if (options?.clienteId) filters.push(`cliente = '${options.clienteId.replace(/'/g, "\\'")}'`)
  if (options?.responsavel) filters.push(`responsavel = '${options.responsavel.replace(/'/g, "\\'")}'`)
  if (options?.status) filters.push(`status = '${options.status}'`)
  return pb.collection('tarefas_atendimento').getFullList<TarefaAtendimento>({
    filter: filters.join(' && '),
    sort: 'prazo',
  })
}

export async function createTarefaAtendimento(
  data: Omit<TarefaAtendimento, 'id' | 'created' | 'updated'>,
) {
  return pb.collection('tarefas_atendimento').create<TarefaAtendimento>(data)
}

export async function updateTarefaAtendimento(
  id: string,
  data: Partial<Pick<TarefaAtendimento, 'status' | 'prazo' | 'descricao' | 'responsavel' | 'concluida_em'>>,
) {
  return pb.collection('tarefas_atendimento').update<TarefaAtendimento>(id, data)
}

export async function fetchDocumentosFiscais(clienteId?: string) {
  return pb.collection('documentos_fiscais').getFullList<DocumentoFiscal>({
    filter: clienteId ? `cliente = '${clienteId.replace(/'/g, "\\'")}'` : '',
    sort: '-data_emissao,-created',
  })
}

export interface CarteiraPreviewResult {
  ok: boolean
  origem_id?: string
  origem_nome: string
  destino_id: string
  destino_nome: string
  regiao_filtro: string
  total: number
  por_tipo: {
    por_vendedor: number
    reservados_ou_atendimento: number
    reagendados: number
    reativados: number
  }
  amostra: Array<{
    id: string
    codigo: string
    nome: string
    regiao: string
    estado: string
    vendedor_atual: string
    vendedor_novo: string
    motivo: string
  }>
}

export interface CarteiraTransferResult {
  ok: boolean
  message: string
  origem_nome: string
  destino_nome: string
  total_transferidos: number
  por_tipo: {
    vendedor_reescrito: number
    vinculo_operador: number
    reagendados: number
    reativacoes: number
    locks_liberados: number
  }
  origem_desativada: boolean
}

/**
 * Consulta prévia de transferência de carteira (quantos clientes serão impactados).
 * Exclusivo admin.
 */
export async function previewTransferCarteira(params: {
  origem_id?: string
  origem_nome?: string
  destino_id: string
  regiao?: string
}): Promise<CarteiraPreviewResult> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/admin/carteira-preview`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify(params),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao consultar prévia da carteira')
  }
  return res.json()
}

/**
 * Executa a transferência de carteira completa preservando prefixos do vendedor
 * e transferindo vínculos vivos (exclusivo admin).
 */
export async function executeTransferCarteira(params: {
  origem_id?: string
  origem_nome?: string
  destino_id: string
  regiao?: string
  desativar_origem?: boolean
}): Promise<CarteiraTransferResult> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/admin/transfer-carteira`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify(params),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao executar transferência de carteira')
  }
  return res.json()
}

/**
 * Ativa ou desativa um usuário no sistema (exclusivo admin).
 * Recomendado em substituição à exclusão de conta.
 */
export async function toggleUserStatus(
  userId: string,
  ativo: boolean,
): Promise<{
  ok: boolean
  message: string
  userId: string
  ativo: boolean
  clientes_liberados: number
}> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/admin/toggle-user-status`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify({ userId, ativo }),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao alterar status do colaborador')
  }
  return res.json()
}

/**
 * Redefine a senha de um usuário via endpoint backend protegido (exclusivo admin).
 */
export async function resetUserPassword(
  userId: string,
  newPassword: string,
): Promise<{ ok: boolean; message: string; userId: string; userName: string }> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/admin/reset-password`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify({ userId, newPassword }),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao redefinir senha do usuário')
  }
  return res.json()
}

/**
 * Envia batimento de presença (heartbeat) para o usuário autenticado.
 * Atualiza o last_seen no servidor.
 */
export async function sendPresenceHeartbeat(): Promise<{ ok: boolean; last_seen?: string }> {
  try {
    const res = await fetch(
      `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/presence/heartbeat`,
      {
        method: 'POST',
        headers: {
          Authorization: pb.authStore.token,
        },
      },
    )
    if (!res.ok) {
      return { ok: false }
    }
    return (await res.json()) as { ok: boolean; last_seen?: string }
  } catch {
    return { ok: false }
  }
}

/**
 * Consulta o status de presença de todos os usuários (exclusivo admin / supervisor).
 */
export async function fetchPresenceStatus(): Promise<import('@/types').PresenceStatusResponse> {
  const res = await fetch(`${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/presence/status`, {
    headers: {
      Authorization: pb.authStore.token,
    },
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || 'Falha ao buscar status de presença')
  }
  return res.json()
}

/**
 * Conclui faturamento de um cliente com pedido em aberto.
 * Chamada autenticada para POST /backend/v1/queue/concluir-faturamento
 */
export async function concluirFaturamentoPedido(params: {
  cliente_id: string
  data_faturamento: string
  valor_faturado: number
  numero_nf_fatura?: string
  /** Peso do pedido/NF em QUILOS (unidade canônica). Convertido para toneladas no servidor. */
  peso_kg?: number
  observacoes?: string
}): Promise<{ ok: boolean; message: string; cliente: Cliente }> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/queue/concluir-faturamento`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify(params),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || err.message || 'Falha ao concluir faturamento')
  }
  return res.json()
}

// Process spreadsheet rows
export async function processSpreadsheetRows(data: {
  rows: Record<string, unknown>[]
  fileName: string
  substituicaoTotal: boolean
  modoImportacao?: 'base_mestre' | 'faturamento_reconciliacao' | 'enriquecimento_margem'
}) {
  const res = await fetch(`${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/import/process-rows`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: pb.authStore.token,
    },
    body: JSON.stringify(data),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || 'Falha ao processar planilha no servidor')
  }
  return res.json()
}

export interface ItemImportacaoFormulario {
  linha?: number
  codigoCliente: string
  nomeCliente?: string
  operadorEmail?: string
  operadorNome?: string
  dataInicio?: string
  dataConclusao?: string
  motivoInterrupcao?: string
  avaliacaoGeral?: string | number
  houveErro?: string
  naturezaFalha?: string
  setorFalha?: string
  anexoUrl?: string
  necessarioVoltar?: string
  probabilidadeRetomada?: string
  desfechoCru?: string
  desfechoNormalizado?: string
  valorPotencial?: number
  toneladasPotencial?: number
  observacaoGeral?: string
  numeroPedido?: string
  respostasPayload?: Record<string, unknown>
}

export interface RespostaImportacaoFormularioResultado {
  ok: boolean
  totalLidos: number
  importadas: number
  duplicadas: number
  reativacoesCompletas: number
  clientesNaoEncontrados: string[]
  totalNaoEncontrados: number
  erros: Array<{ linha: number; erro: string }>
  dryRun?: boolean
  prontosParaImportar?: number
}

/**
 * Envia itens normalizados de respostas de formulário para gravação no servidor (exclusivo admin).
 */
export async function importarRespostasFormulario(data: {
  items: ItemImportacaoFormulario[]
  dryRun?: boolean
}): Promise<RespostaImportacaoFormularioResultado> {
  const res = await fetch(
    `${import.meta.env.VITE_POCKETBASE_URL}/backend/v1/import/respostas-formulario`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token,
      },
      body: JSON.stringify(data),
    },
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || err.message || 'Falha ao importar respostas do formulário')
  }
  return res.json()
}

// Bases de Referência (armzenamento de planilhas cruas para definição do mapeamento do banco)
export async function fetchBasesReferencia() {
  return pb.collection('bases_referencia').getFullList<import('@/types').BaseReferencia>({
    sort: '-created',
    expand: 'enviado_por',
  })
}

export async function createBaseReferencia(formData: FormData) {
  return pb.collection('bases_referencia').create<import('@/types').BaseReferencia>(formData, {
    expand: 'enviado_por',
  })
}

export async function updateBaseReferencia(
  id: string,
  data: Partial<import('@/types').BaseReferencia>,
) {
  return pb.collection('bases_referencia').update<import('@/types').BaseReferencia>(id, data, {
    expand: 'enviado_por',
  })
}

export async function deleteBaseReferencia(id: string) {
  return pb.collection('bases_referencia').delete(id)
}

/**
 * Agrega métricas de atendimentos gerais e por operador para o Dashboard.
 * Utiliza EXATAMENTE as mesmas definições de MeuPainel e da Gamificação,
 * aplicando os filtros de período e região selecionados pelo usuário.
 */
export async function fetchMetricasAtendimentosDashboard(options?: {
  periodo?: import('@/types').PeriodoAtendimentoFiltro
  regiao?: string
  segmento?: string
  vendedor?: string
  operador?: string
  faixaInatividade?: string
  faixaScore?: string
  faixaFaturamento?: string
  desfecho?: string
  dataInicial?: string
  dataFinal?: string
}): Promise<import('@/types').MetricasAtendimentosDashboard> {
  const periodo = options?.periodo || 'hoje'
  const regiaoFiltro = options?.regiao && options.regiao !== 'todas' ? options.regiao : null
  const segmentoFiltro = options?.segmento && options.segmento !== 'todos' ? options.segmento : null
  const vendedorFiltro = options?.vendedor && options.vendedor !== 'todos' ? options.vendedor : null
  const operadorFiltro = options?.operador && options.operador !== 'todos' ? options.operador : null
  const faixaInatFiltro =
    options?.faixaInatividade && options.faixaInatividade !== 'todas'
      ? options.faixaInatividade
      : null
  const faixaScoreFiltro =
    options?.faixaScore && options.faixaScore !== 'todas' ? options.faixaScore : null
  const faixaFatFiltro =
    options?.faixaFaturamento && options.faixaFaturamento !== 'todas'
      ? options.faixaFaturamento
      : null
  const desfechoFiltro = options?.desfecho && options.desfecho !== 'todos' ? options.desfecho : null

  // Construir janelas de data alinhadas ao fuso de Brasília (America/Sao_Paulo)
  const now = new Date()
  const hojeStr = getBrasiliaDateStr(now)

  // Filtro de data PocketBase para interações
  let pbInteracoesFilter = ''
  if (periodo === 'hoje') {
    // Início de hoje no fuso de Brasília convertido para UTC
    const inicioHojeBrt = createBrasiliaDate(
      getBrasiliaParts(now).year,
      getBrasiliaParts(now).month,
      getBrasiliaParts(now).day,
      0,
      0,
    )
    pbInteracoesFilter = `created >= '${inicioHojeBrt.toISOString().replace('T', ' ').slice(0, 19)}'`
  } else if (periodo === '7dias') {
    const seteDiasAtras = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    pbInteracoesFilter = `created >= '${getBrasiliaDateStr(seteDiasAtras)} 00:00:00'`
  } else if (periodo === '30dias') {
    const trintaDiasAtras = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
    pbInteracoesFilter = `created >= '${getBrasiliaDateStr(trintaDiasAtras)} 00:00:00'`
  }

  // Janela temporal personalizada (YYYY-MM-DD) prevalece sobre os períodos prontos
  const diCustom = options?.dataInicial?.trim()
  const dfCustom = options?.dataFinal?.trim()
  if (
    diCustom &&
    dfCustom &&
    /^\d{4}-\d{2}-\d{2}$/.test(diCustom) &&
    /^\d{4}-\d{2}-\d{2}$/.test(dfCustom)
  ) {
    pbInteracoesFilter = `created >= '${diCustom} 00:00:00' && created <= '${dfCustom} 23:59:59'`
  } else if (diCustom && /^\d{4}-\d{2}-\d{2}$/.test(diCustom)) {
    pbInteracoesFilter = `created >= '${diCustom} 00:00:00'`
  } else if (dfCustom && /^\d{4}-\d{2}-\d{2}$/.test(dfCustom)) {
    pbInteracoesFilter = `created <= '${dfCustom} 23:59:59'`
  }

  // Buscar em paralelo: usuários, interações do período (com expand cliente), clientes reagendados e clientes marcados como ativo_fora_base
  // Envolvendo cada subchamada em try/catch individual com log de aviso para não rejeitar a promessa inteira
  const [users, interacoes, respostasFormulario, reagendados, rankingData, clientesAtivosRemovidos] = await Promise.all([
    pb
      .collection('users')
      .getFullList<import('@/types').User>({ sort: 'name' })
      .catch((err) => {
        console.warn('Falha ao buscar users em fetchMetricasAtendimentosDashboard:', err)
        return [] as import('@/types').User[]
      }),
    pb
      .collection('interacoes')
      .getFullList<Interacao>({
        filter: pbInteracoesFilter || undefined,
        sort: '-created',
        expand: 'cliente,operador',
      })
      .catch((err) => {
        console.warn('Falha ao buscar interacoes em fetchMetricasAtendimentosDashboard:', err)
        return [] as Interacao[]
      }),
    pb
      .collection('respostas_formulario')
      .getFullList<RespostaFormulario>({
        filter: pbInteracoesFilter || undefined,
        sort: '-created',
        expand: 'cliente,operador',
      })
      .catch((err) => {
        console.warn('Falha ao buscar fichas finalizadas em fetchMetricasAtendimentosDashboard:', err)
        return [] as RespostaFormulario[]
      }),
    pb
      .collection('clientes')
      .getFullList<Cliente>({
        filter: "reagendado_para != '' || estado = 'reagendado'",
      })
      .catch((err) => {
        console.warn(
          'Falha ao buscar clientes reagendados em fetchMetricasAtendimentosDashboard:',
          err,
        )
        return [] as Cliente[]
      }),
    calculateRankingData({ periodo, regiao: regiaoFiltro || undefined }).catch((err) => {
      console.warn('Falha ao calcular rankingData em fetchMetricasAtendimentosDashboard:', err)
      return null
    }),
    pb
      .collection('clientes')
      .getFullList<Cliente>({
        filter: "ativo_fora_base = true || estado = 'ativo_fora_base' || estado = 'cliente_final_cpf'",
        sort: '-updated',
      })
      .catch((err) => {
        console.warn(
          'Falha ao buscar clientes ativos_fora_base em fetchMetricasAtendimentosDashboard:',
          err,
        )
        return [] as Cliente[]
      }),
  ])

  // A resposta salva representa o fechamento da ficha. Interações do tipo
  // formulário são mantidas como compatibilidade para registros históricos.
  // Quando a resposta não tem interação correspondente, incluímos um evento
  // sintético para manter os painéis consistentes com o histórico individual.
  const idsInteracoes = new Set(interacoes.map((it) => it.id))
  const formulariosSemInteracao = respostasFormulario
    .filter((resposta) => {
      if (resposta.interacao && idsInteracoes.has(resposta.interacao)) return false
      const clienteId = String(resposta.cliente || resposta.expand?.cliente?.id || '')
      const criadoEm = new Date(resposta.created || 0).getTime()
      return !interacoes.some((it) => {
        if (it.tipo !== 'formulario' || String(it.cliente || '') !== clienteId) return false
        if (String(it.operador || '') !== String(resposta.operador || '')) return false
        if (String(it.desfecho || '') !== String(resposta.desfecho || '')) return false
        const interacaoEm = new Date(it.created || 0).getTime()
        return Number.isFinite(criadoEm) && Number.isFinite(interacaoEm) && Math.abs(criadoEm - interacaoEm) <= 10000
      })
    })
    .map((resposta) => ({
      id: `resposta_${resposta.id}`,
      cliente: String(resposta.cliente || resposta.expand?.cliente?.id || ''),
      operador: String(resposta.operador || resposta.expand?.operador?.id || ''),
      tipo: 'formulario' as const,
      desfecho: resposta.desfecho || '',
      numero_pedido: String((resposta as RespostaFormulario & { numero_pedido?: string }).numero_pedido || ''),
      created: resposta.created,
      updated: resposta.updated,
      expand: { cliente: resposta.expand?.cliente, operador: resposta.expand?.operador },
    }))
  const interacoesConsolidadas = [...interacoes, ...formulariosSemInteracao]

  // Mapa de operadores e usuários
  const usersMap = new Map<string, import('@/types').User>()
  for (const u of users) {
    usersMap.set(u.id, u)
  }

  const normalizarNomeRegiao = (nome?: string | null): string => {
    if (!nome) return ''
    const upper = nome.trim().toUpperCase()
    if (
      upper === 'BRAGANÇA' ||
      upper === 'BRAGANCA' ||
      upper === 'BRAGANÇA PAULISTA' ||
      upper === 'BRAGANCA PAULISTA'
    )
      return 'BRAGANÇA'
    if (upper === 'JUNDIAÍ' || upper === 'JUNDIAI') return 'JUNDIAÍ'
    if (upper === 'VARGINHA') return 'VARGINHA'
    if (upper === 'POUSO ALEGRE') return 'POUSO ALEGRE'
    if (
      upper === 'POÇOS DE CALDAS' ||
      upper === 'POCOS DE CALDAS' ||
      upper === 'POÇOS CALDAS' ||
      upper === 'POCOS CALDAS'
    )
      return 'POÇOS DE CALDAS'
    if (upper === 'ITAJUBÁ' || upper === 'ITAJUBA') return 'ITAJUBÁ'
    if (upper === 'EXTREMA') return 'EXTREMA'
    if (
      upper === 'CAMBUÍ' ||
      upper === 'CAMBUI' ||
      upper === 'MICRO-REGIÃO' ||
      upper === 'MICRO REGIAO' ||
      upper === 'MICROREGIAO'
    )
      return 'CAMBUÍ'
    if (upper === 'ATACADO') return 'ATACADO'
    if (upper === 'REPESCAGEM') return 'REPESCAGEM'
    if (upper === 'SEM REGIÃO' || upper === 'SEM REGIAO') return 'Sem Região'
    return nome.trim()
  }

  // Normalizador de região para comparação segura
  const matchRegiao = (r1?: string | null, r2?: string | null): boolean => {
    if (!r1 || !r2) return false
    const n1 = normalizarNomeRegiao(r1).toUpperCase()
    const n2 = normalizarNomeRegiao(r2).toUpperCase()
    if (n1 === n2) return true
    if (n1.includes(n2) || n2.includes(n1)) return true
    return false
  }

  // Filtrar usuários por região se selecionado
  const filteredUsers = users.filter((u) => {
    if (!regiaoFiltro || regiaoFiltro === 'todas') return true
    if (u.regioes && u.regioes.length > 0) {
      return u.regioes.some((r) => matchRegiao(r, regiaoFiltro))
    }
    // Usuário sem região atribuída (só inclui se filtro for 'Sem Região')
    const filtroUpper = regiaoFiltro.trim().toUpperCase()
    if (filtroUpper === 'SEM REGIÃO' || filtroUpper === 'SEM REGIAO') {
      return true
    }
    return false
  })

  // Operadores, supervisores e líderes que participam do atendimento
  // (e qualquer usuário que tenha atendimentos computados)
  const operadoresList = filteredUsers.filter(
    (u) => u.role === 'operador' || u.role === 'supervisor' || u.role === 'lider',
  )

  // Mapa de pontos de gamificação e títulos indexados por usuário
  const gamificacaoPorUsuario = new Map<
    string,
    { pontos: number; titulo?: { nome: string; emoji: string } }
  >()
  if (rankingData?.ranking) {
    for (const r of rankingData.ranking) {
      gamificacaoPorUsuario.set(r.usuario.id, {
        pontos: r.pontos,
        titulo: r.tituloAtual
          ? { nome: r.tituloAtual.nome, emoji: r.tituloAtual.emoji }
          : undefined,
      })
    }
  }

  // Verificador se cliente atende a todos os filtros combinados adicionais
  const isClienteMatchingFilters = (c?: Cliente): boolean => {
    if (!c) return true
    // Segmento
    if (
      segmentoFiltro &&
      (c.segmento || '').trim().toUpperCase() !== segmentoFiltro.trim().toUpperCase()
    ) {
      return false
    }
    // Vendedor
    if (
      vendedorFiltro &&
      (c.vendedor || '').trim().toUpperCase() !== vendedorFiltro.trim().toUpperCase()
    ) {
      return false
    }
    // Operador
    if (operadorFiltro && c.operador !== operadorFiltro) {
      return false
    }
    // Faixa Inatividade
    if (faixaInatFiltro) {
      const dias = c.dias_sem_faturar || 0
      if (faixaInatFiltro === '60_89' && (dias < 60 || dias > 89)) return false
      if (faixaInatFiltro === '90_179' && (dias < 90 || dias > 179)) return false
      if (faixaInatFiltro === '180_365' && (dias < 180 || dias > 365)) return false
      if (faixaInatFiltro === '365_plus' && dias <= 365) return false
      if (faixaInatFiltro === 'menos_60' && dias >= 60) return false
    }
    // Faixa Score
    if (faixaScoreFiltro) {
      const s = c.score || 0
      if (faixaScoreFiltro === 'baixo' && s >= 30) return false
      if (faixaScoreFiltro === 'medio' && (s < 30 || s > 60)) return false
      if (faixaScoreFiltro === 'alto' && s <= 60) return false
    }
    // Faixa Faturamento Histórico
    if (faixaFatFiltro) {
      const fat = c.fat_12m_reais || 0
      if (faixaFatFiltro === 'zero' && fat > 0) return false
      if (faixaFatFiltro === 'ate_10k' && fat > 10000) return false
      if (faixaFatFiltro === '10k_50k' && (fat <= 10000 || fat > 50000)) return false
      if (faixaFatFiltro === '50k_150k' && (fat <= 50000 || fat > 150000)) return false
      if (faixaFatFiltro === 'mais_150k' && fat <= 150000) return false
    }
    // Desfecho / Estado
    if (desfechoFiltro) {
      if (desfechoFiltro === 'reativado' && c.estado !== 'reativado') return false
      if (desfechoFiltro === 'reagendado' && c.estado !== 'reagendado') return false
      if (
        desfechoFiltro === 'venda_perdida' &&
        !['compra_terceiros', 'nao_quer_negociar', 'restricao_financeira', 'sem_contato'].includes(
          c.estado || '',
        )
      )
        return false
      if (desfechoFiltro === 'restricao_financeira' && c.estado !== 'restricao_financeira')
        return false
      if (
        desfechoFiltro === 'em_atendimento' &&
        !['em_atendimento', 'reservado'].includes(c.estado || '')
      )
        return false
      if (desfechoFiltro === 'na_base' && c.estado !== 'na_base') return false
      if (desfechoFiltro === 'contatado' && c.estado !== 'contatado') return false
    }
    return true
  }

  // Filtragem de interações por região e filtros combinados
  const isInteracaoMatchingRegion = (it: Interacao): boolean => {
    // Filtro de Operador direto na interação
    if (operadorFiltro && it.operador !== operadorFiltro) {
      return false
    }
    // Filtro de Desfecho direto na interação
    if (desfechoFiltro) {
      const d = it.desfecho || ''
      if (
        desfechoFiltro === 'reativado' &&
        !['reativado', 'reativado_com_pedido', 'fechou_pedido'].includes(d) &&
        !it.numero_pedido
      )
        return false
      if (desfechoFiltro === 'reagendado' && !isReagendamento(it)) return false
      if (
        desfechoFiltro === 'venda_perdida' &&
        !['compra_terceiros', 'nao_quer_negociar', 'restricao_financeira', 'sem_contato'].includes(
          d,
        )
      )
        return false
      if (desfechoFiltro === 'restricao_financeira' && d !== 'restricao_financeira') return false
      if (desfechoFiltro === 'contatado' && d !== 'contatado') return false
    }

    const cliente = it.expand?.cliente
    if (cliente && !isClienteMatchingFilters(cliente)) {
      return false
    }

    if (!regiaoFiltro || regiaoFiltro === 'todas') return true
    const clienteRegiao = cliente?.regiao
    if (clienteRegiao) {
      return matchRegiao(clienteRegiao, regiaoFiltro)
    }
    // Se não tiver região no cliente, checar regiões do operador
    const op = it.operador ? usersMap.get(it.operador) : undefined
    if (op?.regioes && op.regioes.length > 0) {
      return op.regioes.some((r) => matchRegiao(r, regiaoFiltro))
    }
    const filtroUpper = regiaoFiltro.trim().toUpperCase()
    if (filtroUpper === 'SEM REGIÃO' || filtroUpper === 'SEM REGIAO') {
      return !clienteRegiao && (!op?.regioes || op.regioes.length === 0)
    }
    return false
  }

  const interacoesValidas = interacoesConsolidadas.filter(isInteracaoMatchingRegion)
  // Contabiliza uma ficha por fechamento. Registros duplicados do mesmo
  // cliente/operador/desfecho gravados em até 10 segundos contam uma vez.
  const eventosFormulario = deduplicarAtendimentos(interacoesValidas)
  // Follow-ups no período e reagendados
  const isReagendadoMatchingRegion = (c: Cliente): boolean => {
    if (!isClienteMatchingFilters(c)) return false
    if (!regiaoFiltro || regiaoFiltro === 'todas') return true
    if (c.regiao) {
      return matchRegiao(c.regiao, regiaoFiltro)
    }
    const filtroUpper = regiaoFiltro.trim().toUpperCase()
    if (filtroUpper === 'SEM REGIÃO' || filtroUpper === 'SEM REGIAO') {
      return !c.regiao || c.regiao.trim() === ''
    }
    return false
  }

  const reagendadosValidos = reagendados.filter(
    (c) => c.estado === 'reagendado' && !c.prioridade_transferencia && Boolean(c.reagendado_para) && isReagendadoMatchingRegion(c),
  )

  // Follow-ups do dia (reagendados para HOJE no fuso de Brasília)
  const followUpsHojeList = reagendadosValidos.filter((c) => {
    if (!c.reagendado_para) return false
    return getBrasiliaDateStr(new Date(c.reagendado_para)) === hojeStr
  })

  // Follow-ups pendentes (reagendados com data <= hoje que continuam em estado reagendado)
  const followUpsPendentesList = reagendadosValidos.filter((c) => {
    if (!c.reagendado_para) return false
    return getBrasiliaDateStr(new Date(c.reagendado_para)) <= hojeStr
  })
  const followUpsAtrasadosList = reagendadosValidos.filter((c) => {
    if (!c.reagendado_para) return false
    return getBrasiliaDateStr(new Date(c.reagendado_para)) < hojeStr
  })

  // Cálculo por operador
  const opMetricsMap = new Map<
    string,
    {
      atendimentos: number
      conversoes: number
      reagendamentos: number
      followUpsHoje: number
      followUpsPendentes: number
      followUpsAtrasados: number
      vendasPerdidas: number
    }
  >()

  // Inicializar todos os operadores da lista
  for (const op of operadoresList) {
    opMetricsMap.set(op.id, {
      atendimentos: 0,
      conversoes: 0,
      reagendamentos: 0,
      followUpsHoje: 0,
      followUpsPendentes: 0,
      followUpsAtrasados: 0,
      vendasPerdidas: 0,
    })
  }

  // Preencher follow-ups de hoje por operador
  for (const c of followUpsHojeList) {
    const opId = c.reagendado_operador || c.operador
    if (opId && opMetricsMap.has(opId)) {
      opMetricsMap.get(opId)!.followUpsHoje += 1
    }
  }
  for (const c of followUpsPendentesList) {
    const opId = c.reagendado_operador || c.operador
    if (opId && opMetricsMap.has(opId)) opMetricsMap.get(opId)!.followUpsPendentes += 1
  }
  for (const c of followUpsAtrasadosList) {
    const opId = c.reagendado_operador || c.operador
    if (opId && opMetricsMap.has(opId)) opMetricsMap.get(opId)!.followUpsAtrasados += 1
  }

  // Processar fichas finalizadas, não ligações, notas ou eventos de estado.
  for (const it of eventosFormulario) {
    const opId = it.operador
    let m = opId ? opMetricsMap.get(opId) : undefined

    if (!m && opId && usersMap.has(opId)) {
      // Se não estava no filtro de operador mas a interação pertence a um usuário válido
      m = {
        atendimentos: 0,
        conversoes: 0,
        reagendamentos: 0,
        followUpsHoje: 0,
        followUpsPendentes: 0,
        followUpsAtrasados: 0,
        vendasPerdidas: 0,
      }
      opMetricsMap.set(opId, m)
    }

    const isConv = isConversao(it)
    const ehReagendamento = isReagendamento(it)
    const isVendaPerdida =
      it.desfecho === 'compra_terceiros' ||
      it.desfecho === 'nao_quer_negociar' ||
      it.desfecho === 'restricao_financeira' ||
      it.desfecho === 'sem_contato'

    if (m) {
      m.atendimentos += 1
      if (isConv) m.conversoes += 1
      if (ehReagendamento) m.reagendamentos += 1
      if (isVendaPerdida) m.vendasPerdidas += 1
    }
  }

  // Montar lista de operadores
  const operadoresResumo: import('@/types').MetricasAtendimentoOperador[] = []

  for (const op of operadoresList) {
    const m = opMetricsMap.get(op.id) || {
      atendimentos: 0,
      conversoes: 0,
      reagendamentos: 0,
      followUpsHoje: 0,
      followUpsPendentes: 0,
      followUpsAtrasados: 0,
      vendasPerdidas: 0,
    }

    const taxa = calcularTaxaConversao(m.conversoes, m.atendimentos)
    const gam = gamificacaoPorUsuario.get(op.id)

    const regioesStr =
      op.regioes && op.regioes.length > 0 ? op.regioes.join(', ') : 'Sem Região Atribuída'

    operadoresResumo.push({
      operadorId: op.id,
      operadorNome: op.name || op.email,
      operadorEmail: op.email,
      regiao: regioesStr,
      role: op.role,
      atendimentos: m.atendimentos,
      conversoes: m.conversoes,
      reagendamentos: m.reagendamentos,
      followUpsHoje: m.followUpsHoje,
      followUpsPendentes: m.followUpsPendentes,
      followUpsAtrasados: m.followUpsAtrasados,
      vendasPerdidas: m.vendasPerdidas,
      taxaConversao: taxa,
      pontosGamificacao: gam?.pontos || 0,
      tituloGamificacao: gam?.titulo,
    })
  }

  // Ordenação padrão: por conversões desc, depois por atendimentos desc
  operadoresResumo.sort((a, b) => {
    if (b.conversoes !== a.conversoes) return b.conversoes - a.conversoes
    return b.atendimentos - a.atendimentos
  })

  // Totais Gerais (Nível 1)
  const totalGeralAtendimentos = eventosFormulario.length
  const totalGeralConversoes = eventosFormulario.filter((i) => isConversao(i)).length
  const totalGeralReagendamentos = eventosFormulario.filter(isReagendamento).length
  const totalGeralVendasPerdidas = eventosFormulario.filter(
    (i) =>
      i.desfecho === 'compra_terceiros' ||
      i.desfecho === 'nao_quer_negociar' ||
      i.desfecho === 'restricao_financeira' ||
      i.desfecho === 'sem_contato',
  ).length
  const taxaGeral = calcularTaxaConversao(totalGeralConversoes, totalGeralAtendimentos)

  // ==========================================
  // AGREGADOR: CLIENTES ATIVOS REMOVIDOS DA BASE
  // ==========================================
  // Encontrar todas as interações de desfecho 'ativo_fora_base' (completas do banco ou do período)
  // Mapeamos a última interação por cliente para capturar o operador que registrou, observação e data exata
  const interacoesAtivoForaBase = await pb
    .collection('interacoes')
    .getFullList<Interacao>({
      filter: "desfecho = 'ativo_fora_base' || desfecho = 'cliente_final_cpf'",
      sort: '-created',
      expand: 'cliente,operador',
    })
    .catch((err) => {
      console.warn(
        'Falha ao buscar interacoesAtivoForaBase em fetchMetricasAtendimentosDashboard:',
        err,
      )
      return [] as Interacao[]
    })

  // Mapa clienteId -> última interação de ativo_fora_base
  const mapInteracaoPorCliente = new Map<string, Interacao>()
  for (const it of interacoesAtivoForaBase) {
    const cId = it.cliente || it.expand?.cliente?.id
    if (cId && !mapInteracaoPorCliente.has(cId)) {
      mapInteracaoPorCliente.set(cId, it)
    }
  }

  // Filtrar clientes ativos removidos pelo filtro de região e de período
  const ativosRemovidosFiltrados: ClienteAtivoRemovidoItem[] = []
  const breakdownMotivos: Record<string, number> = {
    'Compra por CPF de terceiro': 0,
    'Compra por CNPJ de terceiro / coligada': 0,
    'Acompanhamento periódico do vendedor': 0,
    'Cliente ativo em outro cadastro/filial': 0,
    'Cliente Final — Uso Pessoal': 0,
    'Outros motivos': 0,
  }

  // Função auxiliar de normalização de categoria de motivo
  const categorizarMotivo = (motivoRaw?: string): string => {
    if (!motivoRaw) return 'Outros motivos'
    const lower = motivoRaw.toLowerCase()
    if (
      lower.includes('cliente final') ||
      lower.includes('uso pessoal') ||
      lower.includes('cliente_final')
    ) {
      return 'Cliente Final — Uso Pessoal'
    }
    if (lower.includes('cpf')) return 'Compra por CPF de terceiro'
    if (lower.includes('cnpj') || lower.includes('coligada'))
      return 'Compra por CNPJ de terceiro / coligada'
    if (lower.includes('acompanhamento') || lower.includes('vendedor'))
      return 'Acompanhamento periódico do vendedor'
    if (lower.includes('faturando') || lower.includes('filial') || lower.includes('outro cadastro'))
      return 'Cliente ativo em outro cadastro/filial'
    return 'Outros motivos'
  }

  // Juntar clientes com flag ativo_fora_base e os que têm interação ativo_fora_base
  const clientesIdsProcessados = new Set<string>()

  // Lista combinada de clientes
  const listaCandidatosAtivos = [...clientesAtivosRemovidos]
  for (const it of interacoesAtivoForaBase) {
    if (it.expand?.cliente && !listaCandidatosAtivos.some((c) => c.id === it.expand!.cliente!.id)) {
      listaCandidatosAtivos.push(it.expand.cliente)
    }
  }

  for (const c of listaCandidatosAtivos) {
    if (clientesIdsProcessados.has(c.id)) continue

    // Checar filtro de região
    if (regiaoFiltro && regiaoFiltro !== 'todas') {
      if (!matchRegiao(c.regiao, regiaoFiltro)) {
        continue
      }
    }

    const it = mapInteracaoPorCliente.get(c.id)
    const dataRemocao = it?.created || c.updated || c.created

    // Checar filtro de período com base na data de remoção
    if (periodo === 'hoje') {
      if (getBrasiliaDateStr(new Date(dataRemocao)) !== hojeStr) continue
    } else if (periodo === '7dias') {
      const seteDiasAtrasStr = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()
      if (dataRemocao < seteDiasAtrasStr) continue
    } else if (periodo === '30dias') {
      const trintaDiasAtrasStr = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
      if (dataRemocao < trintaDiasAtrasStr) continue
    }

    clientesIdsProcessados.add(c.id)

    // Validar se cliente atende aos filtros adicionais
    if (!isClienteMatchingFilters(c)) {
      continue
    }

    // Extrair motivo e observação
    const motivoBruto =
      c.motivo_ativo_fora_base || it?.motivo || it?.conteudo || 'Motivo não informado'
    let motivoPrincipal = motivoBruto
    let observacaoExtra = ''

    if (motivoBruto.includes(' — ')) {
      const parts = motivoBruto.split(' — ')
      motivoPrincipal = parts[0].trim()
      observacaoExtra = parts.slice(1).join(' — ').trim()
    }

    const categoria = categorizarMotivo(motivoPrincipal)
    breakdownMotivos[categoria] = (breakdownMotivos[categoria] || 0) + 1

    const opUser = it?.expand?.operador || (c.operador ? usersMap.get(c.operador) : undefined)
    const operadorNome =
      opUser?.name || opUser?.email || (it?.operador ? 'Operador registrado' : 'Sistema / Manual')

    ativosRemovidosFiltrados.push({
      id: c.id,
      codigo: c.codigo || '—',
      nome: c.nome || 'Cliente sem nome',
      regiao: c.regiao || 'Sem Região',
      motivo_completo: motivoBruto,
      motivo_categoria: categoria,
      observacao: observacaoExtra,
      operador_nome: operadorNome,
      operador_id: it?.operador || c.operador,
      data_remocao: dataRemocao,
    })
  }

  // Ordenar mais recentes primeiro
  ativosRemovidosFiltrados.sort((a, b) => (b.data_remocao > a.data_remocao ? 1 : -1))

  const ativosRemovidosMetricas: MetricasAtivosRemovidos = {
    total: ativosRemovidosFiltrados.length,
    breakdown: breakdownMotivos,
    itens: ativosRemovidosFiltrados,
  }

  return {
    gerais: {
      totalAtendimentos: totalGeralAtendimentos,
      conversoes: totalGeralConversoes,
      reagendamentos: totalGeralReagendamentos,
      followUpsHoje: followUpsHojeList.length,
      followUpsPendentes: followUpsPendentesList.length,
      followUpsAtrasados: followUpsAtrasadosList.length,
      vendasPerdidas: totalGeralVendasPerdidas,
      taxaConversao: taxaGeral,
    },
    operadores: operadoresResumo,
    ativosRemovidos: ativosRemovidosMetricas,
  }
}

/**
 * Busca detalhada de clientes ativos removidos da base com paginação/listagem
 * para a tela de Relatórios e Auditoria.
 */
export async function fetchClientesAtivosRemovidos(options?: {
  regiao?: string
  periodo?: import('@/types').PeriodoAtendimentoFiltro
}): Promise<MetricasAtivosRemovidos> {
  const dashData = await fetchMetricasAtendimentosDashboard({
    periodo: options?.periodo || 'total',
    regiao: options?.regiao,
  })
  return (
    dashData.ativosRemovidos || {
      total: 0,
      breakdown: {},
      itens: [],
    }
  )
}

/**
 * Consulta agregações e contagens reais da base de clientes diretamente no servidor (SQLite).
 * Substitui o download de 23k+ registros pelo navegador, entregando contagens e totais em milissegundos.
 */
/**
 * Consulta agregações e cruzamentos de dados avançados da base de clientes
 * com filtros combinados (AND) calculados diretamente no backend SQLite.
 */
export async function fetchMetricasRespostasFormulario(options?: {
  regiao?: string
  segmento?: string
  periodo?: string
  baseCategoria?: string
  dataInicial?: string
  dataFinal?: string
}): Promise<import('@/types').MetricasRespostasFormularioResponse> {
  const params = new URLSearchParams()
  const regiao = options?.regiao?.trim()
  if (regiao && regiao.toLowerCase() !== 'todas') {
    params.set('regiao', regiao)
  }
  const segmento = options?.segmento?.trim()
  if (segmento && segmento.toLowerCase() !== 'todos') {
    params.set('segmento', segmento)
  }
  if (options?.periodo && options.periodo !== 'total') {
    params.set('periodo', options.periodo)
  }
  if (options?.baseCategoria && options.baseCategoria !== 'todas') {
    params.set('baseCategoria', options.baseCategoria)
  }
  // Janela temporal personalizada (YYYY-MM-DD) — prevalece sobre 'periodo' no backend
  if (options?.dataInicial) {
    params.set('data_inicial', options.dataInicial)
  }
  if (options?.dataFinal) {
    params.set('data_final', options.dataFinal)
  }

  const basePbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  const queryStr = params.toString()
  const url = `${basePbUrl}/backend/v1/metrics/respostas-formulario${queryStr ? `?${queryStr}` : ''}`

  const token = pb.authStore.token || ''
  const headers: Record<string, string> = {}
  if (token) {
    headers['Authorization'] = token
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(
      err.error ||
        err.message ||
        `Falha ao buscar métricas da ficha de atendimento (${res.status})`,
    )
  }

  return res.json()
}

/**
 * Consulta série temporal de evolução diária das reativações, contatos, reagendamentos,
 * follow-ups agendados e vendas perdidas diretamente no SQLite do backend.
 */
export async function fetchReportsDailyEvolution(options?: {
  regiao?: string
  operador?: string
  periodo?: string
  mes?: string
  dataInicial?: string
  dataFinal?: string
}): Promise<import('@/types').ReportsDailyEvolutionResponse> {
  const params = new URLSearchParams()
  const regiao = options?.regiao?.trim()
  if (regiao && regiao.toLowerCase() !== 'todas') {
    params.set('regiao', regiao)
  }
  const operador = options?.operador?.trim()
  if (operador && operador.toLowerCase() !== 'todos') {
    params.set('operador', operador)
  }
  if (options?.periodo) {
    params.set('periodo', options.periodo)
  }
  if (options?.mes) {
    params.set('mes', options.mes)
  }
  // Janela temporal personalizada (YYYY-MM-DD) — prevalece sobre 'periodo' no backend
  if (options?.dataInicial) {
    params.set('data_inicial', options.dataInicial)
  }
  if (options?.dataFinal) {
    params.set('data_final', options.dataFinal)
  }

  const basePbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  const queryStr = params.toString()
  const url = `${basePbUrl}/backend/v1/metrics/reports-daily-evolution${queryStr ? `?${queryStr}` : ''}`

  const token = pb.authStore.token || ''
  const headers: Record<string, string> = {}
  if (token) {
    headers['Authorization'] = token
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(
      err.error ||
        err.message ||
        `Falha ao calcular evolução diária de atendimentos (${res.status})`,
    )
  }

  return res.json()
}

export async function fetchReportsAnalytics(
  filtros?: import('@/types').FiltrosRelatoriosAvancados,
): Promise<import('@/types').ReportsAnalyticsResponse> {
  const params = new URLSearchParams()
  if (filtros?.regiao && filtros.regiao !== 'todas') params.set('regiao', filtros.regiao)
  if (filtros?.segmento && filtros.segmento !== 'todos') params.set('segmento', filtros.segmento)
  if (filtros?.vendedor && filtros.vendedor !== 'todos') params.set('vendedor', filtros.vendedor)
  if (filtros?.operador && filtros.operador !== 'todos') params.set('operador', filtros.operador)
  if (filtros?.faixaInatividade && filtros.faixaInatividade !== 'todas')
    params.set('faixaInatividade', filtros.faixaInatividade)
  if (filtros?.faixaScore && filtros.faixaScore !== 'todas')
    params.set('faixaScore', filtros.faixaScore)
  if (filtros?.faixaFaturamento && filtros.faixaFaturamento !== 'todas')
    params.set('faixaFaturamento', filtros.faixaFaturamento)
  if (filtros?.desfecho && filtros.desfecho !== 'todos') params.set('desfecho', filtros.desfecho)
  if (filtros?.periodo) params.set('periodo', filtros.periodo)
  if (filtros?.baseCategoria) params.set('baseCategoria', filtros.baseCategoria)
  if (filtros?.dataInicial) params.set('data_inicial', filtros.dataInicial)
  if (filtros?.dataFinal) params.set('data_final', filtros.dataFinal)

  const basePbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  const queryStr = params.toString()
  const url = `${basePbUrl}/backend/v1/metrics/reports-analytics${queryStr ? `?${queryStr}` : ''}`

  const token = pb.authStore.token || ''
  const headers: Record<string, string> = {}
  if (token) {
    headers['Authorization'] = token
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(
      err.error ||
        err.message ||
        `Falha ao calcular análises e cruzamentos de relatórios (${res.status})`,
    )
  }

  return res.json()
}

export async function fetchMetricasBaseKpis(options?: {
  regiao?: string
  baseCategoria?: string
  dataInicial?: string
  dataFinal?: string
}): Promise<import('@/types').MetricasBaseKpisResponse> {
  const params = new URLSearchParams()
  const regiao = options?.regiao?.trim()
  if (regiao && regiao.toLowerCase() !== 'todas') {
    params.set('regiao', regiao)
  }
  if (options?.baseCategoria) {
    params.set('baseCategoria', options.baseCategoria)
  }
  // Janela temporal personalizada (YYYY-MM-DD) aplicada às métricas datadas (régua intacta)
  if (options?.dataInicial) {
    params.set('data_inicial', options.dataInicial)
  }
  if (options?.dataFinal) {
    params.set('data_final', options.dataFinal)
  }
  const basePbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  const queryStr = params.toString()
  const url = `${basePbUrl}/backend/v1/metrics/base-kpis${queryStr ? `?${queryStr}` : ''}`

  // Garantir token atualizado da authStore (e headers compatíveis com PocketBase)
  const token = pb.authStore.token || ''
  const headers: Record<string, string> = {}
  if (token) {
    headers['Authorization'] = token
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    const statusMsg = res.status === 401 ? 'Não autenticado no servidor (sessão expirada)' : ''
    throw new Error(
      err.error ||
        err.message ||
        statusMsg ||
        `Falha ao buscar KPIs de base no servidor (${res.status})`,
    )
  }

  const data = await res.json()
  // Normalização defensiva da resposta (garante kpis.totalBase e kpis.naFila tanto em camelCase quanto snake_case)
  const kpisRaw = data?.kpis || {}
  const totalBase = Number(
    kpisRaw.totalBase ?? kpisRaw.total_base ?? data.totalBase ?? data.total_base ?? 0,
  )
  const naFila = Number(kpisRaw.naFila ?? kpisRaw.na_fila ?? data.naFila ?? data.na_fila ?? 0)
  const reativados = Number(
    kpisRaw.reativadosReais ??
      kpisRaw.reativados ??
      kpisRaw.reativado ??
      data.reativadosReais ??
      data.reativados ??
      0,
  )
  const taxaReativacao = Number(
    kpisRaw.taxaReativacaoFloat ??
      kpisRaw.taxaReativacao ??
      kpisRaw.taxa_reativacao ??
      data.taxaReativacao ??
      0,
  )
  const valorRecuperado = Number(
    kpisRaw.valorRecuperado ?? kpisRaw.valor_recuperado ?? data.valorRecuperado ?? 0,
  )
  const toneladasRecuperadas = Number(
    kpisRaw.toneladasRecuperadas ?? kpisRaw.toneladas_recuperadas ?? data.toneladasRecuperadas ?? 0,
  )
  const faturamentoRecenteCruzamento = Number(
    kpisRaw.faturamentoRecenteCruzamento ??
      kpisRaw.faturamento_recente_cruzamento ??
      data.faturamentoRecenteCruzamento ??
      data.faturamento_recente_cruzamento ??
      0,
  )
  const valorFaturamentoCruzamento = Number(
    kpisRaw.valorFaturamentoCruzamento ??
      kpisRaw.valor_faturamento_recente_cruzamento ??
      data.valorFaturamentoCruzamento ??
      data.valor_faturamento_recente_cruzamento ??
      0,
  )
  const toneladasFaturamentoCruzamento = Number(
    kpisRaw.toneladasFaturamentoCruzamento ??
      kpisRaw.toneladas_faturamento_recente_cruzamento ??
      data.toneladasFaturamentoCruzamento ??
      data.toneladas_faturamento_recente_cruzamento ??
      0,
  )
  const pedidosEmAberto = Number(
    kpisRaw.pedidosEmAberto ??
      kpisRaw.pedidos_em_aberto ??
      data.pedidosEmAberto ??
      data.pedidos_em_aberto ??
      0,
  )
  const valorPedidosEmAberto = Number(
    kpisRaw.valorPedidosEmAberto ??
      kpisRaw.valor_pedidos_em_aberto ??
      data.valorPedidosEmAberto ??
      data.valor_pedidos_em_aberto ??
      0,
  )
  const toneladasPedidosEmAberto = Number(
    kpisRaw.toneladasPedidosEmAberto ??
      kpisRaw.toneladas_pedidos_em_aberto ??
      data.toneladasPedidosEmAberto ??
      data.toneladas_pedidos_em_aberto ??
      0,
  )

  return {
    kpis: {
      totalBase,
      naFila,
      reativados,
      reativadosReais: reativados,
      taxaReativacao,
      taxaReativacaoFloat: taxaReativacao,
      valorRecuperado,
      toneladasRecuperadas,
      faturamentoRecenteCruzamento,
      valorFaturamentoCruzamento,
      toneladasFaturamentoCruzamento,
      pedidosEmAberto,
      pedidos_em_aberto: pedidosEmAberto,
      valorPedidosEmAberto,
      valor_pedidos_em_aberto: valorPedidosEmAberto,
      toneladasPedidosEmAberto,
      toneladas_pedidos_em_aberto: toneladasPedidosEmAberto,
      reativadosTotalBruto: Number(
        kpisRaw.reativadosTotalBruto ?? kpisRaw.reativado_total ?? data.reativadosTotalBruto ?? 0,
      ),
      valorRecuperadoTotalBruto: Number(
        kpisRaw.valorRecuperadoTotalBruto ?? data.valorRecuperadoTotalBruto ?? 0,
      ),
    },
    estadosContagem: data.estadosContagem || {},
    regioesMap: data.regioesMap || {},
  }
}

/**
 * Exporta dados de relatórios em formato CSV compatível com Excel (sep=; e BOM)
 */
export async function exportarRelatoriosCsv(options: {
  tipo:
    | 'reativados'
    | 'contatos'
    | 'reagendados'
    | 'followups'
    | 'vendas_perdidas'
    | 'resumo_diario'
  periodoInicio?: string
  periodoFim?: string
  regiao?: string
  operador?: string
}): Promise<{ filename: string; csv: string }> {
  const basePbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  const url = `${basePbUrl}/backend/v1/reports/export`

  const token = pb.authStore.token || ''
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (token) {
    headers['Authorization'] = token
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      tipo: options.tipo,
      periodo_inicio: options.periodoInicio,
      periodo_fim: options.periodoFim,
      regiao: options.regiao,
      operador: options.operador,
    }),
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || `Falha ao exportar relatório CSV (${res.status})`)
  }

  return res.json()
}

/**
 * Consulta listas de clientes (reativados, reagendados e follow-ups) conforme o escopo do colaborador
 */
export async function fetchListasColaborador(options?: {
  regiao?: string
  operador?: string
  tipo?: 'todas' | 'reativados' | 'reagendados' | 'followups'
  limit?: number
  dataInicial?: string
  dataFinal?: string
}): Promise<{
  scope: { role: string; userId: string; userName: string; regioes: string[] }
  totais: { reativados: number; reagendados: number; followups: number }
  reativados: Array<{
    id: string
    codigo: string
    nome: string
    cidade: string
    regiao: string
    vendedorOrigem: string
    operadorResponsavel: string
    pedido: string
    valor: number
    volumeKg: number
    data: string
    dataFormatada: string
  }>
  reagendados: Array<{
    id: string
    codigo: string
    nome: string
    cidade: string
    regiao: string
    vendedorOrigem: string
    operadorResponsavel: string
    dataAtendimento: string
    dataAtendimentoFormatada: string
    reagendadoPara: string
    reagendadoParaFormatada: string
    motivo: string
  }>
  followups: Array<{
    id: string
    codigo: string
    nome: string
    cidade: string
    regiao: string
    vendedorOrigem: string
    telefone: string
    operadorResponsavel: string
    dataRetorno: string
    dataRetornoFormatada: string
    estado: string
  }>
}> {
  const params = new URLSearchParams()
  if (options?.regiao && options.regiao !== 'todas') params.set('regiao', options.regiao)
  if (options?.operador && options.operador !== 'todos') params.set('operador', options.operador)
  if (options?.tipo) params.set('tipo', options.tipo)
  if (options?.limit) params.set('limit', String(options.limit))
  // Janela temporal personalizada (YYYY-MM-DD) — aplica-se às listas datadas
  if (options?.dataInicial) params.set('data_inicial', options.dataInicial)
  if (options?.dataFinal) params.set('data_final', options.dataFinal)

  const basePbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  const queryStr = params.toString()
  const url = `${basePbUrl}/backend/v1/metrics/listas-colaborador${queryStr ? `?${queryStr}` : ''}`

  const token = pb.authStore.token || ''
  const headers: Record<string, string> = {}
  if (token) {
    headers['Authorization'] = token
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || `Falha ao carregar listas do colaborador (${res.status})`)
  }

  return res.json()
}

/**
 * Busca a lista de clientes para drill-down de um KPI do Dashboard.
 * Endpoint autenticado: /backend/v1/metrics/drilldown
 */
export async function fetchMetricsDrilldown(options: {
  tipo: string
  regiao?: string
  segmento?: string
  periodo?: import('@/types').PeriodoAtendimentoFiltro
  baseCategoria?: string
  dataInicial?: string
  dataFinal?: string
  desfecho?: string
  canal?: string
}): Promise<import('@/types').MetricsDrilldownResponse> {
  const params = new URLSearchParams()
  params.set('tipo', options.tipo)
  if (options.regiao && options.regiao !== 'todas') {
    params.set('regiao', options.regiao)
  }
  if (options.segmento && options.segmento !== 'todos') {
    params.set('segmento', options.segmento)
  }
  if (options.periodo) {
    params.set('periodo', options.periodo)
  }
  if (options.baseCategoria && options.baseCategoria !== 'todas') {
    params.set('base_categoria', options.baseCategoria)
  }
  if (options.dataInicial) {
    params.set('data_inicial', options.dataInicial)
  }
  if (options.dataFinal) {
    params.set('data_final', options.dataFinal)
  }
  if (options.desfecho) {
    params.set('desfecho', options.desfecho)
  }
  if (options.canal) {
    params.set('canal', options.canal)
  }

  const basePbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  const queryStr = params.toString()
  const url = `${basePbUrl}/backend/v1/metrics/drilldown${queryStr ? `?${queryStr}` : ''}`

  const token = pb.authStore.token || ''
  const headers: Record<string, string> = {}
  if (token) {
    headers['Authorization'] = token
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || `Falha ao carregar drill-down de clientes (${res.status})`)
  }

  const data = (await res.json()) as import('@/types').MetricsDrilldownResponse
  if (options.tipo === 'ativos_fora_base' && (!data.items || data.items.length === 0)) {
    const filtros = ["(ativo_fora_base = true || estado = 'ativo_fora_base' || estado = 'cliente_final_cpf')"]
    if (options.regiao && options.regiao !== 'todas') {
      filtros.push(`regiao = '${options.regiao.replace(/'/g, "\\'")}'`)
    }
    const clientes = await pb.collection('clientes').getFullList<any>({
      filter: filtros.join(' && '),
      sort: '-updated',
    })
    data.items = clientes.map((c) => ({
      id: c.id,
      codigo: c.codigo || '',
      nome: c.nome || '',
      regiao: c.regiao || 'Sem Região',
      operador: c.operador || '—',
      valor: Number(c.valor_ultima_compra || 0),
      toneladas: Number(c.peso_nf_tonelagem || 0) * 1000,
      estado: c.estado || 'ativo_fora_base',
      data_evento: c.updated || c.created || '',
      desfecho: c.estado === 'cliente_final_cpf' ? 'cliente_final_cpf' : 'ativo_fora_base',
      canal: '',
    }))
    data.total = data.items.length
  }
  return data
}

// Re-export diagnóstico e gamificação APIs
export * from './diagnostico'
export * from './gamificacao'

/**
 * Auditoria de peso (somente ADMIN).
 * Endpoint autenticado: /backend/v1/metrics/auditoria-peso
 * Lista clientes reativados (mesma régua do card "Real Equipe") com valor,
 * peso em kg (ERP vence ficha) e origem. A correção é feita via editarPesoAdmin.
 */
export async function fetchAuditoriaPeso(options: {
  regiao?: string
  baseCategoria?: string
  dataInicial?: string
  dataFinal?: string
}): Promise<import('@/types').AuditoriaPesoResponse> {
  const params = new URLSearchParams()
  if (options.regiao && options.regiao !== 'todas') {
    params.set('regiao', options.regiao)
  }
  if (options.baseCategoria && options.baseCategoria !== 'todas') {
    params.set('base_categoria', options.baseCategoria)
  }
  if (options.dataInicial) {
    params.set('data_inicial', options.dataInicial)
  }
  if (options.dataFinal) {
    params.set('data_final', options.dataFinal)
  }

  const basePbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  const queryStr = params.toString()
  const url = `${basePbUrl}/backend/v1/metrics/auditoria-peso${queryStr ? `?${queryStr}` : ''}`

  const token = pb.authStore.token || ''
  const headers: Record<string, string> = {}
  if (token) {
    headers['Authorization'] = token
  }

  const res = await fetch(url, { method: 'GET', headers })

  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || `Falha ao carregar auditoria de peso (${res.status})`)
  }

  return res.json()
}
