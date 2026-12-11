import type { QuestionDefinition } from './questionario'

export type LegacyAnswers = Record<string, unknown>

export type AtendimentoCompat = {
  tentativaResultado?: 'sim' | 'nao'
  tentativaMotivo?: string
  fezOrcamento?: 'sim' | 'nao'
  motivoPrimario?: string
  concorrencia?: string
  acaoRecuperacao?: string
  desfecho?: string
  valorPotencial?: number
  volumeKg?: number
  observacoes?: string
  legado: true
}

function text(value: unknown) {
  return String(value ?? '').trim()
}

function number(value: unknown) {
  const raw = text(value).replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '')
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : undefined
}

/**
 * Leitura compatível: somente converte a representação para a nova camada.
 * Não grava nem transforma a ficha histórica no banco.
 */
export function mapLegacyAnswers(answers: LegacyAnswers): AtendimentoCompat {
  const q3 = text(answers.q3).toLowerCase()
  const q5 = text(answers.q5)
  const q7 = text(answers.q7)
  const q10 = text(answers.q10)
  const q12 = text(answers.q12)

  return {
    tentativaResultado: q3 === 'sim' ? 'sim' : q3 === 'não' || q3 === 'nao' ? 'nao' : undefined,
    fezOrcamento: q3 === 'sim' ? 'sim' : q3 === 'não' || q3 === 'nao' ? 'nao' : undefined,
    motivoPrimario: q5 || undefined,
    concorrencia: q7 || undefined,
    acaoRecuperacao: q10 || undefined,
    desfecho: text(answers.desfecho) || undefined,
    valorPotencial: number(answers.q15),
    volumeKg: number(answers.q16_toneladas_normalizadas)
      ? Number(number(answers.q16_toneladas_normalizadas)) * 1000
      : number(answers.q16),
    observacoes: text(answers.observacoes) || undefined,
    tentativaMotivo: q12 || undefined,
    legado: true,
  }
}

export function validateVisibleQuestions(
  questions: readonly QuestionDefinition[],
  answers: Record<string, unknown>,
) {
  const missing: string[] = []
  for (const question of questions) {
    if (question.visibility && !question.visibility(answers)) continue
    const required =
      typeof question.required === 'function' ? question.required(answers) : Boolean(question.required)
    const value = answers[question.id]
    if (required && (value === undefined || value === null || String(value).trim() === '')) {
      missing.push(question.id)
    }
  }
  return missing
}
