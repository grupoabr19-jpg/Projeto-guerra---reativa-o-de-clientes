export type UserRole = 'operador' | 'supervisor' | 'admin' | 'lider'

export type VendaStatus =
  | 'cotacao'
  | 'pedido_parcial'
  | 'pedido_completo'
  | 'faturamento_parcial'
  | 'faturado'
  | 'cancelado'
  | 'perdido'

export interface Venda {
  id: string
  cliente: string
  responsavel: string
  codigo_cotacao?: string
  data_cotacao?: string
  status: VendaStatus
  valor_cotado: number
  peso_cotado_kg: number
  preco_medio_kg: number
  valor_pedido: number
  peso_pedido_kg: number
  valor_faturado: number
  peso_faturado_kg: number
  expand?: { cliente?: Cliente; responsavel?: User }
  pedidos?: VendaPedido[]
  created: string
  updated: string
}

export interface VendaPedido {
  id: string
  venda: string
  numero_pedido: string
  data_pedido?: string
  status: 'aberto' | 'parcialmente_faturado' | 'faturado' | 'cancelado'
  valor: number
  peso_kg: number
  preco_kg: number
  valor_faturado: number
  peso_faturado_kg: number
  faturamentos?: VendaFaturamento[]
}

export interface VendaFaturamento {
  id: string
  pedido: string
  numero_nf?: string
  data_faturamento?: string
  valor: number
  peso_kg: number
  origem?: string
}
export type UserFuncao = 'VARE' | 'VAREXT' | 'VARC' | 'VCORP' | 'ESPECIALISTA' | 'VENDEDOR_EXTERNO' | 'ATACADO'

export interface User {
  id: string
  email: string
  name: string
  role: UserRole
  funcao?: UserFuncao
  ativo?: boolean
  regioes?: string[]
  telefone?: string
  avatar?: string
  last_seen?: string | null
  created: string
  updated: string
}

export type PresenceStatusType = 'online' | 'today' | 'offline'

export interface UserPresenceItem {
  id: string
  name: string
  email: string
  role: UserRole
  regioes?: string[]
  last_seen: string | null
  status: PresenceStatusType
  status_label: string
}

export interface PresenceSummary {
  total: number
  online: number
  today: number
  offline: number
}

export interface PresenceStatusResponse {
  summary: PresenceSummary
  users: UserPresenceItem[]
  checked_at: string
}

export type ClienteEstado =
  | 'na_base'
  | 'reservado'
  | 'em_atendimento'
  | 'reativado'
  | 'reagendado'
  | 'contatado'
  | 'compra_terceiros'
  | 'nao_quer_negociar'
  | 'restricao_financeira'
  | 'duplicado'
  | 'sem_contato'
  | 'suspenso'
  | 'ativo_fora_base'
  | 'cliente_final_cpf'

export type FaixaInatividade = 'recente' | '60_89' | '90_plus'

export interface Cliente {
  id: string
  codigo: string
  nome: string
  cpf_cnpj?: string
  tipo_cadastro?: 'empresa' | 'pessoa_fisica' | 'indefinido'
  cnpj_status?: 'confirmado' | 'pendente_validacao' | 'nao_informado'
  cnpj_informado_por?: string
  cnpj_informado_em?: string
  telefone?: string
  whatsapp?: string
  telefone_invalido?: boolean
  email?: string
  regiao: string
  vendedor?: string
  segmento?: string
  endereco?: string
  ultima_compra?: string
  valor_ultima_compra?: number
  toneladas_historico?: number
  valor_historico?: number
  compras_count?: number
  dias_sem_faturar?: number
  faixa: FaixaInatividade
  score: number
  estado: ClienteEstado
  operador?: string
  expand?: {
    operador?: User
  }
  lock_timestamp?: string
  reagendado_para?: string
  reagendado_operador?: string
  retomada_servida_em?: string
  prioridade_transferencia?: boolean
  tentativas_sem_contato?: number
  ciclos_followup?: number
  quarentena_ate?: string
  pedido_reativacao?: string
  pedido_confirmado?: boolean
  origem?: 'importacao' | 'manual'
  duplicado_de_codigo?: string
  notas?: string
  rascunho_respostas?: Record<string, unknown>
  ativo_fora_base?: boolean
  motivo_ativo_fora_base?: string
  base_categoria?: 'normal' | 'cliente_final' | 'atacado_fora_mapa'
  sem_dono_equipe?: boolean
  ddd_telefone?: string
  // Gatilhos de fechamento / cruzamento de planilhas
  ultimo_faturamento_data?: string
  fat_12m_reais?: number
  peso_nf_tonelagem?: number
  ultimo_pedido_numero?: string
  ultimo_pedido_data?: string
  canal?: string
  margem_media_perc?: number
  margem_reais?: number
  frequencia_compras_12m?: number
  tipo_vendedor?: string
  gatilhos_fechamento?: Record<string, unknown>
  reativado_em?: string
  standby_ate?: string
  pedido_em_aberto?: boolean
  status_faturamento?: 'nenhum' | 'pendente' | 'faturado'
  data_faturamento?: string
  valor_faturado?: number
  numero_nf_fatura?: string
  operador_reativacao?: string
  created: string
  updated: string
}

export interface Interacao {
  id: string
  cliente: string
  operador: string
  expand?: {
    operador?: User
    cliente?: Cliente
    respostas_formulario_via_interacao?: RespostaFormulario | RespostaFormulario[]
  }
  tipo: 'ligacao' | 'whatsapp' | 'email' | 'status' | 'nota' | 'formulario'
  conteudo?: string
  desfecho?: string
  motivo?: string
  reagendado_para?: string
  numero_pedido?: string
  estado_anterior?: string
  estado_novo?: string
  created: string
  updated: string
}

export interface RespostaFormulario {
  id: string
  cliente: string
  interacao?: string
  operador: string
  respostas: Record<string, unknown>
  desfecho: string
  valor_potencial?: number
  toneladas_potencial?: number
  q3_arquivo?: string
  anexos?: string[]
  created: string
  updated?: string
  expand?: {
    cliente?: Cliente
    operador?: User
    interacao?: Interacao
  }
}

export type ModoImportacao = 'base_mestre' | 'faturamento_reconciliacao' | 'enriquecimento_margem'

export interface Importacao {
  id: string
  nome_arquivo: string
  modo_importacao?: ModoImportacao
  linhas_total: number
  linhas_importadas: number
  linhas_atualizadas: number
  linhas_inalteradas?: number
  linhas_rejeitadas: number
  matches_nome?: number
  sem_correspondencia?: number
  reconciliados_faturaram: number
  pedidos_validados: number
  pedidos_divergentes: number
  linhas_puladas_ativo_fora_base?: number
  status: 'processando' | 'concluida' | 'erro'
  detalhes_erro?: Array<{ linha: number; codigo: string; erro: string }>
  divergencias_pedidos?: Array<{
    codigo: string
    nome: string
    pedidoEsperado: string
    pedidoPlanilha: string
  }>
  substituicao_total?: boolean
  criado_por?: string
  expand?: {
    criado_por?: User
  }
  created: string
}

export interface Configuracao {
  id: string
  chave: string
  valor: Record<string, unknown>
  descricao?: string
  created: string
  updated: string
}

export type RegiaoTipo = 'comercial' | 'repescagem'

export interface Regiao {
  id: string
  nome: string
  ordem?: number
  ativo?: boolean
  tipo?: RegiaoTipo
  vendedor_externo?: string
  especialista?: string
  corporativo?: string
  construcao_civil?: string
  cidades_rota?: string[]
  atacado_lider?: string
  atacado_agentes?: string[]
  atacado_ddds?: string[]
  atacado_equipes?: AtacadoEquipe[]
  municipios_potenciais?: string
  observacao?: string
  created: string
  updated: string
}

export interface AtacadoEquipe {
  nome: string
  gerente: string
  tipo_vendedor: 'INTERNO' | 'HOME_OFFICE' | 'REPRESENTANTE'
  vendedores: string[]
  ddds: string[]
  estados: string[]
  cidades: string[]
  ativo?: boolean
}

export type BaseClassificacao = 'margem' | 'clientes' | 'faturamento' | 'outra'

export interface AbaReferencia {
  nome: string
  total_linhas: number
  colunas: string[]
  amostra: Record<string, unknown>[]
  is_pivot?: boolean
  tipo_aba?: 'dados' | 'tabela_dinamica' | 'referencia' | 'resumo'
}

export interface BaseReferencia {
  id: string
  nome_arquivo: string
  arquivo?: string
  enviado_por?: string
  expand?: {
    enviado_por?: User
  }
  total_linhas: number
  colunas_detectadas: string[]
  amostra_linhas: Record<string, unknown>[]
  analise_abas?: AbaReferencia[]
  status: 'aguardando_analise' | 'em_analise' | 'mapeado' | 'arquivado'
  classificacao?: BaseClassificacao
  tamanho_bytes?: number
  notas?: string
  created: string
  updated: string
}

export const REGIOES_PADRAO: readonly string[] = [
  'BRAGANÇA',
  'JUNDIAÍ',
  'VARGINHA',
  'POUSO ALEGRE',
  'POÇOS DE CALDAS',
  'ITAJUBÁ',
  'EXTREMA',
  'CAMBUÍ',
  'ATACADO',
] as const

export const TODAS_REGIOES_FILTRO: readonly string[] = [...REGIOES_PADRAO, 'REPESCAGEM'] as const

export type TituloNivel = 'bronze' | 'prata' | 'ouro' | 'platina' | 'diamante'

export interface TituloCatalogo {
  id: string
  codigo: string
  nome: string
  emoji: string
  nivel: TituloNivel
  ordem: number
  pontos_necessarios: number
  descricao?: string
  categoria?: string
  cor_hex?: string
  created: string
  updated: string
}

export interface ConquistaUsuario {
  id: string
  usuario: string
  titulo: string
  pontos_no_momento?: number
  data_conquista?: string
  expand?: {
    usuario?: User
    titulo?: TituloCatalogo
  }
  created: string
  updated: string
}

export type ConcursoMetricaTipo = 'conversoes' | 'toneladas' | 'atendimentos' | 'pontos'
export type ConcursoStatus = 'ativo' | 'encerrado' | 'planejado'

export interface ConcursoSazonal {
  id: string
  titulo: string
  descricao?: string
  data_inicio: string
  data_fim: string
  metrica_tipo: ConcursoMetricaTipo
  meta_quantidade: number
  premio_descricao: string
  badge_exclusiva_nome?: string
  badge_exclusiva_emoji?: string
  status: ConcursoStatus
  vencedor?: string
  resultado_vencedor?: string
  criado_por?: string
  expand?: {
    vencedor?: User
    criado_por?: User
  }
  created: string
  updated: string
}

export interface MetaValores {
  contatos_dia?: number
  conversoes_semana?: number
}

export interface MetasOperacionaisConfig {
  global: MetaValores
  por_regiao?: Record<string, MetaValores>
  por_usuario?: Record<string, MetaValores>
  atualizado_em?: string
  atualizado_por?: string
}

export interface PesosGamificacao {
  atendimento_ligacao: number
  atendimento_formulario: number
  conversao_reativacao: number
  reagendamento_qualificado: number
  venda_perdida_com_motivo: number
  pontos_por_tonelada: number
}

export interface RankingUserRow {
  posicao: number
  usuario: User
  pontos: number
  atendimentos: number
  conversoes: number
  reagendados: number
  toneladas: number
  tituloAtual: TituloCatalogo
  proximoTitulo?: TituloCatalogo
  progressoProximoPerc: number
  totalTitulosDesbloqueados: number
  isCurrentUser: boolean
}

export type PeriodoAtendimentoFiltro = 'hoje' | '7dias' | '30dias' | 'total'

export interface MetricasAtendimentoOperador {
  operadorId: string
  operadorNome: string
  operadorEmail: string
  regiao: string
  role: UserRole
  atendimentos: number
  conversoes: number
  reagendamentos: number
  followUpsHoje: number
  followUpsPendentes: number
  followUpsAtrasados: number
  vendasPerdidas: number
  taxaConversao: number
  pontosGamificacao: number
  tituloGamificacao?: {
    nome: string
    emoji: string
  }
}

export interface MetricasAtendimentosDashboard {
  gerais: {
    totalAtendimentos: number
    conversoes: number
    reagendamentos: number
    followUpsHoje: number
    followUpsPendentes: number
    followUpsAtrasados: number
    vendasPerdidas: number
    taxaConversao: number
  }
  operadores: MetricasAtendimentoOperador[]
  ativosRemovidos?: MetricasAtivosRemovidos
}

export interface ClienteAtivoRemovidoItem {
  id: string
  codigo: string
  nome: string
  regiao: string
  motivo_completo: string
  motivo_categoria: string
  observacao: string
  operador_nome: string
  operador_id?: string
  data_remocao: string
}

export interface MetricasAtivosRemovidos {
  total: number
  breakdown: Record<string, number>
  itens: ClienteAtivoRemovidoItem[]
}

// Categoria diagnóstica para "Por que o cliente não está comprando?"
export type CategoriaDiagnostico =
  | 'preco_condicoes'
  | 'concorrencia'
  | 'credito_capital'
  | 'sem_necessidade_obra'
  | 'frete_prazo'
  | 'qualidade_operacional'
  | 'relacionamento_vendedor'
  | 'nao_localizado_telefone'
  | 'recusa_formal'
  | 'ativo_outro_cadastro'
  | 'cliente_final'
  | 'outros'

export interface DiagnosticoItemMotivo {
  id: string
  categoria: CategoriaDiagnostico
  titulo: string
  descricao: string
  corBadge: string
  icone: string
  totalOcorrencias: number
  percentual: number
  // Distribuições
  porRegiao: Record<string, number>
  porVendedorOrigem: Record<string, number>
  porPeriodo: {
    hoje: number
    ultimos7dias: number
    ultimos30dias: number
    anterior30dias: number
  }
  // Amostra de clientes para drill-down
  clientes: Array<{
    id: string
    codigo: string
    nome: string
    regiao: string
    vendedorOrigem?: string
    operadorNome: string
    dataRegistro: string
    desfecho: string
    perguntaOrigem: string
    respostaBruta: string
    observacao?: string
    valorPotencial?: number
    toneladasPotencial?: number
  }>
}

export interface RelatorioDiagnosticoCompleto {
  totalRespondidos: number
  totalClientesAnalisados: number
  rankingMotivos: DiagnosticoItemMotivo[]
  distribuicaoPorRegiao: Record<string, number>
  distribuicaoPorVendedorOrigem: Record<string, number>
  evolucaoTemporal: {
    hoje: number
    ultimos7dias: number
    ultimos30dias: number
    total: number
  }
}

export interface MetricasBaseKpisResponse {
  atendimento?: {
    finalizacoes: number
    porDesfecho: Record<string, number>
    canais?: Record<string, number>
    faturamentoConcluido?: number
  }
  kpis: {
    totalBase: number
    naFila: number
    reativados: number
    reativadosReais?: number
    taxaReativacao: number
    taxaReativacaoFloat?: number
    valorRecuperado: number
    toneladasRecuperadas: number
    faturamentoRecenteCruzamento?: number
    valorFaturamentoCruzamento?: number
    toneladasFaturamentoCruzamento?: number
    pedidosEmAberto?: number
    pedidos_em_aberto?: number
    valorPedidosEmAberto?: number
    valor_pedidos_em_aberto?: number
    toneladasPedidosEmAberto?: number
    toneladas_pedidos_em_aberto?: number
    reativadosTotalBruto?: number
    valorRecuperadoTotalBruto?: number
  }
  estadosContagem: {
    na_base: number
    em_atendimento: number
    reagendado: number
    contatado: number
    reativado: number
    reativado_total?: number
    reativado_cruzamento?: number
    compra_terceiros: number
    nao_quer_negociar: number
    restricao_financeira?: number
    sem_contato: number
  }
  regioesMap: Record<
    string,
    {
      total: number
      scoreSum: number
      avgScore?: number
    }
  >
}

// Filtros Combinados Avançados de Relatórios
export interface FiltrosRelatoriosAvancados {
  periodo: PeriodoAtendimentoFiltro
  regiao: string
  baseCategoria?: string
  /** Janela temporal personalizada (YYYY-MM-DD) — quando presente, prevalece sobre 'periodo' */
  dataInicial?: string
  dataFinal?: string
  categoria?: string
  segmento?: string
  vendedor?: string
  operador?: string
  faixaInatividade?: string
  faixaScore?: string
  faixaFaturamento?: string
  desfecho?: string
}

// Cruzamento Comercial: Conversão por Segmento
export interface CruzamentoConversaoSegmento {
  segmento: string
  totalClientes: number
  reativados: number
  taxaConversao: number
  valorRecuperado: number
  toneladasRecuperadas: number
  perdidos: number
  reagendados: number
}

// Cruzamento Comercial: Conversão por Faixa de Inatividade
export interface CruzamentoConversaoInatividade {
  faixa: string
  totalClientes: number
  reativados: number
  taxaConversao: number
  valorRecuperado: number
  perdidos: number
}

// Cruzamento Comercial: Conversão por Score vs. Resultado
export interface CruzamentoConversaoScore {
  faixaScore: string
  scoreMedio: number
  totalClientes: number
  reativados: number
  taxaConversao: number
  valorRecuperado: number
}

// Cruzamento Comercial: Ticket & Volume por Região
export interface CruzamentoRecuperacaoRegiao {
  regiao: string
  totalClientes: number
  reativados: number
  taxaConversao: number
  valorRecuperado: number
  toneladasRecuperadas: number
  ticketMedio: number
}

// Cruzamento Cadastro/Marketing: Top Vendedores com Carteira Morta
export interface CruzamentoCarteiraMorta {
  vendedor: string
  totalCarteira: number
  inativos90NaBase: number
  percentualMorto: number
  reativados: number
  emTrabalho: number
}

// Resposta do Endpoint de Analytics
export interface ReportsAnalyticsResponse {
  kpis: {
    totalBase: number
    naFila: number
    reativados: number
    reativadosReais?: number
    taxaReativacao: number
    taxaReativacaoFloat?: number
    valorRecuperado: number
    toneladasRecuperadas: number
    faturamentoRecenteCruzamento?: number
    valorFaturamentoCruzamento?: number
    toneladasFaturamentoCruzamento?: number
    pedidosEmAberto?: number
    pedidos_em_aberto?: number
    valorPedidosEmAberto?: number
    valor_pedidos_em_aberto?: number
    toneladasPedidosEmAberto?: number
    toneladas_pedidos_em_aberto?: number
    reativadosTotalBruto?: number
    valorRecuperadoTotalBruto?: number
  }
  estadosContagem: {
    na_base: number
    em_atendimento: number
    reagendado: number
    contatado: number
    reativado: number
    reativado_total?: number
    reativado_cruzamento?: number
    compra_terceiros: number
    nao_quer_negociar: number
    restricao_financeira?: number
    sem_contato: number
  }
  cruzamentos: {
    conversaoPorSegmento: CruzamentoConversaoSegmento[]
    conversaoPorFaixaInatividade: CruzamentoConversaoInatividade[]
    conversaoPorScore: CruzamentoConversaoScore[]
    recuperacaoPorRegiao: CruzamentoRecuperacaoRegiao[]
    rankingCarteiraMorta: CruzamentoCarteiraMorta[]
  }
  opcoesFiltros: {
    segmentos: string[]
    vendedores: string[]
  }
}

// Item retornado pelo endpoint de drill-down de clientes (/backend/v1/metrics/drilldown)
export interface MetricsDrilldownItem {
  id: string
  codigo: string
  nome: string
  regiao: string
  operador: string
  valor: number
  toneladas: number // kg canônico
  estado: string
  data_evento?: string
  desfecho?: string
  canal?: string
  numero_pedido?: string
}

export interface MetricsDrilldownResponse {
  tipo: string
  total: number
  items: MetricsDrilldownItem[]
  error?: string
}

// Auditoria de peso (somente admin) — /backend/v1/metrics/auditoria-peso
export type AuditoriaPesoOrigem = 'esteira_erp' | 'nf_erp' | 'manual_admin' | 'ausente' | string

export interface AuditoriaPesoItem {
  id: string
  codigo: string
  nome: string
  regiao: string
  operador: string
  valor: number // R$ faturado
  peso_kg: number // kg canônico (toneladas_historico, fallback peso_nf_tonelagem × 1000)
  origem: AuditoriaPesoOrigem
  peso_nf_tonelagem?: number
}

export interface AuditoriaPesoResponse {
  itens: AuditoriaPesoItem[]
  total: number
  error?: string
}

// Chat Interno
export type ChatConversaTipo = 'geral' | 'canal_rota' | 'dm'
export type ChatMensagemTipo = 'normal' | 'aviso' | 'notificacao'

export interface ChatMensagemMetadata {
  tipo_evento?:
    | 'followup_dia'
    | 'followup_atrasado'
    | 'resumo_matinal'
    | 'ranking_conquista'
    | 'ranking_subida_geral'
    | 'cliente_devolvido'
    | 'transferencia_recebida'
  cliente_id?: string
  cliente_codigo?: string
  cliente_nome?: string
  regiao?: string
  horario?: string
  data_agendada?: string
  data_original?: string
  data_referencia?: string
  atendimentos_ontem?: number
  conversoes_ontem?: number
  followups_hoje?: number
  titulo_id?: string
  titulo_nome?: string
  titulo_emoji?: string
  titulo_nivel?: string
  pontos?: number
  usuario_id?: string
  usuario_nome?: string
  motivo?: string
}

export interface ChatConversa {
  id: string
  tipo: ChatConversaTipo
  titulo?: string
  regiao_nome?: string
  regiao?: string
  participantes?: string[]
  chave_dm?: string
  ultimo_autor_nome?: string
  ultima_mensagem_texto?: string
  ultima_mensagem_tipo?: string
  ultima_mensagem_data?: string
  total_mensagens?: number
  cliente_id?: string
  responsavel_id?: string
  status_sdr?: 'novo_lead' | 'transferido' | 're_superficie'
  transferido_em?: string
  created: string
  updated: string
  // Campos expandidos opcionais
  expand?: {
    participantes?: User[]
    regiao?: Regiao
  }
}

export interface ChatMensagem {
  id: string
  conversa: string
  autor: string
  autor_nome: string
  autor_role: string
  texto: string
  tipo: ChatMensagemTipo
  metadata?: ChatMensagemMetadata
  direcao?: 'entrada' | 'saida'
  created: string
  updated: string
  expand?: {
    autor?: User
  }
}

export interface ChatLeitura {
  id: string
  conversa: string
  usuario: string
  last_read: string
  created: string
  updated: string
}

export interface ChatUnreadCountsResponse {
  total_unread: number
  by_conversation: Record<string, number>
}

// Notificações Efêmeras do Sistema
export type NotificacaoSistemaTipo =
  | 'followup_dia'
  | 'followup_atrasado'
  | 'resumo_matinal'
  | 'ranking_conquista'
  | 'ranking_subida'
  | 'cliente_devolvido'
  | 'aviso_admin'

export interface NotificacaoSistema {
  id: string
  chave_dedupe: string
  tipo: NotificacaoSistemaTipo
  usuario: string
  cliente_id?: string
  titulo?: string
  texto?: string
  lida?: boolean
  descartada?: boolean
  lida_em?: string
  dados?: Record<string, unknown>
  created: string
  updated: string
  expand?: {
    usuario?: User
    cliente_id?: Cliente
  }
}

// ==========================================
// Hub de Atendimento — Fase 1 (Exclusivo Admin)
// ==========================================

export type EtapaTipoDesfecho = 'normal' | 'sucesso' | 'perda'

export interface AtendimentoFunilEtapa {
  id: string
  funil: string
  nome: string
  ordem: number
  cor_hex?: string
  descricao?: string
  tipo_desfecho?: EtapaTipoDesfecho
  created: string
  updated: string
}

export interface AtendimentoFunilCardHistorico {
  de_etapa_id?: string
  para_etapa_id: string
  para_etapa_nome?: string
  data: string
  usuario_nome?: string
}

export interface AtendimentoFunilCard {
  id: string
  funil: string
  etapa: string
  titulo: string
  contato_nome?: string
  telefone?: string
  email?: string
  valor?: number
  ordem?: number
  origem?: string
  cliente_id?: string
  notas?: string
  historico_etapas?: AtendimentoFunilCardHistorico[]
  responsavel?: string
  created: string
  updated: string
}

export interface AtendimentoFunil {
  id: string
  nome: string
  descricao?: string
  ordem: number
  cor_hex?: string
  ativo: boolean
  criado_por?: string
  created: string
  updated: string
  etapas?: AtendimentoFunilEtapa[]
}

// Métricas Agregadas da Ficha de Atendimento (Respostas de Formulário)
export interface ContagemItem {
  label: string
  count: number
}

export interface MetricasRespostasFormularioResponse {
  totalRegistros: number
  kpis: {
    somaValorPotencial: number
    mediaValorPotencial: number
    countComValor: number
    somaToneladas: number
    mediaToneladas: number
    countComToneladas: number
  }
  q3Orcamento: {
    sim: number
    nao: number
    naoRespondido: number
    taxaSim: number
    taxaNao: number
    totalValido: number
  }
  q7Concorrencia: ContagemItem[]
  q8Ocorrencia: ContagemItem[]
  q10AcaoCorretiva: ContagemItem[]
  desfechos: ContagemItem[]
  motivos?: {
    compra: ContagemItem[]
    recusa: ContagemItem[]
    semContato: ContagemItem[]
  }
}

// Resposta do Endpoint de Evolução Diária (Série Temporal)
export interface DailyEvolutionItem {
  dia: string
  label: string
  reativacoes: number
  contatos: number
  reagendamentos: number
  followUpsAgendados: number
  vendasPerdidas: number
  totalInteracoes: number
}

export interface ReportsDailyEvolutionResponse {
  periodo: string
  dataInicio: string
  dataFim: string
  totais: {
    reativacoes: number
    contatos: number
    reagendamentos: number
    followUpsAgendados: number
    vendasPerdidas: number
  }
  serie: DailyEvolutionItem[]
}
