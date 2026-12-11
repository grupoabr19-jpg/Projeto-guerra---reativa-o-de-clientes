export type QuestionVisibility = (answers: Record<string, unknown>) => boolean

export type QuestionDefinition = {
  id: string
  label: string
  type: 'readonly' | 'select' | 'text' | 'number' | 'date' | 'datetime' | 'file'
  options?: readonly string[]
  required?: boolean | ((answers: Record<string, unknown>) => boolean)
  visibility?: QuestionVisibility
  filling: 'automatico' | 'manual' | 'sugerido' | 'derivado'
  analyticsCategory?: string
  operationalEffect?: string
}

export const QUESTIONARIO_ATENDIMENTO: readonly QuestionDefinition[] = [
  { id: 'q1', label: 'Código do cliente', type: 'readonly', filling: 'automatico' },
  { id: 'q2', label: 'Nome do cliente', type: 'readonly', filling: 'automatico' },
  { id: 'q4', label: 'Vendedor e região', type: 'readonly', filling: 'automatico' },
  {
    id: 'tentativa_resultado',
    label: 'Conseguiu falar com o responsável?',
    type: 'select',
    options: ['sim', 'nao'],
    required: true,
    filling: 'manual',
    analyticsCategory: 'tentativa',
  },
  {
    id: 'tentativa_motivo',
    label: 'Resultado da tentativa',
    type: 'select',
    options: ['nao_atendeu', 'numero_invalido', 'responsavel_ausente', 'recusou_contato', 'outro'],
    required: (a) => a.tentativa_resultado === 'nao',
    visibility: (a) => a.tentativa_resultado === 'nao',
    filling: 'sugerido',
    analyticsCategory: 'tentativa',
  },
  {
    id: 'pessoa_contatada',
    label: 'Pessoa e cargo do contato',
    type: 'text',
    required: (a) => a.tentativa_resultado === 'sim',
    visibility: (a) => a.tentativa_resultado === 'sim',
    filling: 'manual',
    analyticsCategory: 'contato',
  },
  {
    id: 'canal_contato',
    label: 'Canal do contato',
    type: 'select',
    options: ['whatsapp', 'telefone', 'email', 'visita', 'outro'],
    required: (a) => a.tentativa_resultado === 'sim',
    visibility: (a) => a.tentativa_resultado === 'sim',
    filling: 'sugerido',
    analyticsCategory: 'contato',
  },
  {
    id: 'demanda_90_dias',
    label: 'Existe demanda nos próximos 30/60/90 dias?',
    type: 'select',
    options: ['30_dias', '60_dias', '90_dias', 'sem_demanda', 'nao_informado'],
    required: (a) => a.tentativa_resultado === 'sim',
    visibility: (a) => a.tentativa_resultado === 'sim',
    filling: 'manual',
    analyticsCategory: 'oportunidade',
  },
  {
    id: 'fez_orcamento',
    label: 'Fez orçamento?',
    type: 'select',
    options: ['sim', 'nao'],
    required: (a) => a.tentativa_resultado === 'sim',
    visibility: (a) => a.tentativa_resultado === 'sim',
    filling: 'manual',
    analyticsCategory: 'oportunidade',
  },
  {
    id: 'valor_potencial',
    label: 'Valor potencial estimado',
    type: 'number',
    required: (a) => a.fez_orcamento === 'sim',
    visibility: (a) => a.fez_orcamento === 'sim',
    filling: 'manual',
    analyticsCategory: 'potencial',
  },
  {
    id: 'motivo_primario',
    label: 'Motivo principal da inatividade ou perda',
    type: 'select',
    options: ['preco', 'credito_pagamento', 'prazo_frete', 'qualidade', 'estoque', 'atendimento', 'concorrencia', 'queda_demanda', 'outro_documento', 'cadastro_incorreto', 'outros'],
    required: (a) => a.tentativa_resultado === 'sim' && a.fez_orcamento !== 'sim',
    visibility: (a) => a.tentativa_resultado === 'sim' && a.fez_orcamento !== 'sim',
    filling: 'sugerido',
    analyticsCategory: 'perda',
  },
  {
    id: 'acao_recuperacao',
    label: 'Ação necessária para recuperar a oportunidade',
    type: 'select',
    options: ['nova_cotacao', 'desconto', 'condicao_pagamento', 'resolver_prazo', 'resolver_qualidade', 'visita', 'contato_supervisor', 'sem_acao'],
    visibility: (a) => a.tentativa_resultado === 'sim' && a.fez_orcamento !== 'sim',
    filling: 'sugerido',
    analyticsCategory: 'recuperacao',
  },
  {
    id: 'proxima_acao_em',
    label: 'Prazo da próxima ação',
    type: 'datetime',
    required: (a) => a.acao_recuperacao !== 'sem_acao' && Boolean(a.acao_recuperacao),
    visibility: (a) => Boolean(a.acao_recuperacao) && a.acao_recuperacao !== 'sem_acao',
    filling: 'manual',
    analyticsCategory: 'followup',
    operationalEffect: 'criar_tarefa',
  },
  {
    id: 'desfecho',
    label: 'Desfecho do atendimento',
    type: 'select',
    options: ['sem_contato', 'oportunidade_em_andamento', 'pre_reativacao_pedido', 'reagendado', 'perda_negociacao_esgotada', 'ativo_fora_base', 'cliente_final_cpf', 'duplicado'],
    required: true,
    filling: 'manual',
    analyticsCategory: 'desfecho',
  },
  {
    id: 'pedido_reativacao',
    label: 'Número e data do pedido',
    type: 'text',
    required: (a) => a.desfecho === 'pre_reativacao_pedido',
    visibility: (a) => a.desfecho === 'pre_reativacao_pedido',
    filling: 'manual',
    analyticsCategory: 'pre_reativacao',
    operationalEffect: 'aguardar_nf',
  },
] as const

export function getVisibleQuestions(answers: Record<string, unknown>) {
  return QUESTIONARIO_ATENDIMENTO.filter((question) => !question.visibility || question.visibility(answers))
}

export function isQuestionRequired(question: QuestionDefinition, answers: Record<string, unknown>) {
  return typeof question.required === 'function' ? question.required(answers) : Boolean(question.required)
}
