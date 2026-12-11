import React, { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  FileText,
  DollarSign,
  Scale,
  PieChart as PieChartIcon,
  AlertCircle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  TrendingUp,
  Info,
} from 'lucide-react'
import { fetchMetricasRespostasFormulario } from '@/services/api'
import type { MetricasRespostasFormularioResponse } from '@/types'

interface MetricasFichaAtendimentoSectionProps {
  selectedPeriodo: string
  selectedRegion: string
  selectedSegmento: string
  selectedCategoria?: string
  /** Janela temporal personalizada (YYYY-MM-DD) — quando presente, prevalece sobre 'selectedPeriodo' */
  dataInicial?: string
  dataFinal?: string
}

const DESFECHOS_LABEL_MAP: Record<string, string> = {
  reativado: 'Reativado com pedido',
  reativado_com_pedido: 'Reativado com pedido (legado)',
  fechou_pedido: 'Pedido fechado (legado)',
  pre_reativacao_pedido: 'Pré-reativação com pedido',
  compra_terceiros: 'Compra de terceiros',
  nao_quer_negociar: 'Venda perdida | não quer negociar',
  restricao_financeira: 'Restrição financeira',
  perda_negociacao_esgotada: 'Negociação encerrada sem compra',
  venda_perdida: 'Venda perdida (legado)',
  sem_contato: 'Sem atendimento',
  contatado: 'Oportunidade em andamento',
  oportunidade_em_andamento: 'Oportunidade em andamento (legado)',
  reagendado: 'Reagendado',
  ativo_fora_base: 'Cliente ativo fora da base',
  cliente_final_cpf: 'Cliente final (CPF)',
  duplicado: 'Cadastro duplicado/inválido',
  em_atendimento: 'Em atendimento',
  suspenso: 'Suspenso',
  nao_informado: 'Não informado',
}

type DesfechoMetric = { key: string; label: string }

const DESFECHOS_COMPRA: DesfechoMetric[] = [
  { key: 'reativado', label: 'Reativado com pedido' },
  { key: 'reativado_com_pedido', label: 'Reativado com pedido (legado)' },
  { key: 'fechou_pedido', label: 'Pedido fechado (legado)' },
  { key: 'pre_reativacao_pedido', label: 'Pré-reativação com pedido' },
]

const DESFECHOS_RECUSA: DesfechoMetric[] = [
  { key: 'nao_quer_negociar', label: 'Venda perdida | não quer negociar' },
  { key: 'compra_terceiros', label: 'Compra de terceiros' },
  { key: 'restricao_financeira', label: 'Restrição financeira' },
  { key: 'perda_negociacao_esgotada', label: 'Negociação encerrada sem compra' },
  { key: 'venda_perdida', label: 'Venda perdida (legado)' },
]

const DESFECHOS_SEM_ATENDIMENTO: DesfechoMetric[] = [
  { key: 'sem_contato', label: 'Sem atendimento' },
]

const DESFECHOS_ACOMPANHAMENTO: DesfechoMetric[] = [
  { key: 'contatado', label: 'Oportunidade em andamento' },
  { key: 'oportunidade_em_andamento', label: 'Oportunidade em andamento (legado)' },
  { key: 'reagendado', label: 'Reagendado' },
  { key: 'ativo_fora_base', label: 'Cliente ativo fora da base' },
  { key: 'cliente_final_cpf', label: 'Cliente final (CPF)' },
  { key: 'duplicado', label: 'Cadastro duplicado/inválido' },
  { key: 'em_atendimento', label: 'Em atendimento' },
  { key: 'suspenso', label: 'Suspenso' },
  { key: 'nao_informado', label: 'Não informado' },
]

const DESFECHOS_CONHECIDOS = new Set([
  ...DESFECHOS_COMPRA,
  ...DESFECHOS_RECUSA,
  ...DESFECHOS_SEM_ATENDIMENTO,
  ...DESFECHOS_ACOMPANHAMENTO,
].map((item) => item.key))

function formatarDesfecho(key: string): string {
  return DESFECHOS_LABEL_MAP[key] || key.replace(/_/g, ' ')
}

function formatCompactCurrencyPtBr(value: number): string {
  if (value === 0) return 'R$ 0'
  const abs = Math.abs(value)
  if (abs >= 1_000_000_000) {
    const v = value / 1_000_000_000
    return `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} bi`
  }
  if (abs >= 1_000_000) {
    const v = value / 1_000_000
    return `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi`
  }
  if (abs >= 1_000) {
    const v = value / 1_000
    return `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`
  }
  return `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatFullCurrencyPtBr(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

function formatNumberPtBr(value: number, decimals: number = 2): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)
}

/**
 * Recebe kg canônico (migração 0141) e exibe em toneladas (kg ÷ 1.000),
 * formatado pt-BR com sufixo " t".
 */
function formatarPesoToneladas(pesoEmKg: number, decimals: number = 1): string {
  const t = (pesoEmKg || 0) / 1000
  return `${formatNumberPtBr(t, decimals)} t`
}

export const MetricasFichaAtendimentoSection: React.FC<MetricasFichaAtendimentoSectionProps> = ({
  selectedPeriodo,
  selectedRegion,
  selectedSegmento,
  selectedCategoria,
  dataInicial,
  dataFinal,
}) => {
  const [loading, setLoading] = useState<boolean>(true)
  const [data, setData] = useState<MetricasRespostasFormularioResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const res = await fetchMetricasRespostasFormulario({
        periodo: dataInicial ? undefined : selectedPeriodo,
        regiao: selectedRegion,
        segmento: selectedSegmento,
        baseCategoria: selectedCategoria,
        dataInicial,
        dataFinal,
      })
      setData(res)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao carregar métricas'
      setError(msg)
    } finally {
      setLoading(false)
    }
  }, [selectedPeriodo, selectedRegion, selectedSegmento, selectedCategoria, dataInicial, dataFinal])

  useEffect(() => {
    loadData()
  }, [loadData])

  const kpis = data?.kpis || {
    somaValorPotencial: 0,
    mediaValorPotencial: 0,
    countComValor: 0,
    somaToneladas: 0,
    mediaToneladas: 0,
    countComToneladas: 0,
  }

  const q3 = data?.q3Orcamento || {
    sim: 0,
    nao: 0,
    naoRespondido: 0,
    taxaSim: 0,
    taxaNao: 0,
    totalValido: 0,
  }

  const totalRegistros = data?.totalRegistros || 0
  const desfechoItems = data?.desfechos || []

  const desfechoCountMap = new Map(
    desfechoItems.map((item) => [item.label.trim().toLowerCase(), item.count]),
  )
  const getDesfechoCount = (key: string) => desfechoCountMap.get(key) || 0
  const acompanhamentos = [
    ...DESFECHOS_ACOMPANHAMENTO.map((item) => ({
      ...item,
      count: getDesfechoCount(item.key),
    })),
    ...desfechoItems
      .filter((item) => !DESFECHOS_CONHECIDOS.has(item.label.trim().toLowerCase()))
      .map((item) => ({ key: item.label, label: formatarDesfecho(item.label), count: item.count })),
  ]
  const totalAcompanhamentos = acompanhamentos.reduce((total, item) => total + item.count, 0)
  const motivosSemContato = data?.motivos?.semContato || []
  const totalMotivosSemContato = motivosSemContato.reduce((total, item) => total + item.count, 0)
  const totalDesfechosSemContato = getDesfechoCount('sem_contato')

  return (
    <div className="space-y-4 pt-2">
      {/* Cabeçalho da Seção */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
        <div className="flex items-center space-x-2">
          <div className="h-8 w-8 rounded-lg bg-[#253575] text-white flex items-center justify-center shadow-xs">
            <FileText className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="text-base font-bold text-slate-900 tracking-tight font-sans">
                Métricas da Ficha de Atendimento
              </h3>
              <Badge
                variant="outline"
                className="bg-blue-50 text-[#253575] border-blue-200 text-[10px] font-mono uppercase"
              >
                {dataInicial
                  ? `${dataInicial} a ${dataFinal || 'hoje'}`
                  : selectedPeriodo === 'hoje'
                    ? 'Hoje'
                    : selectedPeriodo === '7dias'
                      ? 'Últimos 7 dias'
                      : selectedPeriodo === '30dias'
                        ? 'Últimos 30 dias'
                        : 'Histórico Total'}
              </Badge>
              {selectedRegion !== 'todas' && (
                <Badge
                  variant="outline"
                  className="bg-slate-100 text-slate-700 border-slate-300 text-[10px]"
                >
                  {selectedRegion}
                </Badge>
              )}
              {selectedSegmento !== 'todos' && (
                <Badge
                  variant="outline"
                  className="bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                >
                  {selectedSegmento}
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Análise qualitativa e quantitativa das respostas consolidadas nas fichas de
              atendimento.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">
            Fichas filtradas:{' '}
            <strong className="text-[#253575] font-mono">
              {loading ? '—' : totalRegistros.toLocaleString('pt-BR')}
            </strong>
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => loadData()}
            disabled={loading}
            className="h-7 w-7 p-0 text-slate-500 hover:text-slate-800"
            title="Atualizar métricas da ficha"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadData()}
            className="h-6 text-[11px] bg-white text-red-700 border-red-300 hover:bg-red-50"
          >
            Tentar novamente
          </Button>
        </div>
      )}

      {/* Grid de 4 Cards de KPIs de Ficha: Padrão Identidade ABR (grid responsivo 4/3/2/1) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* CARD 1: SOMA DO VALOR POTENCIAL (Q15) */}
        <Card className="border-slate-200/90 bg-white shadow-xs hover:shadow-md hover:border-[#253575]/40 transition-all flex flex-col justify-between rounded-xl overflow-hidden group">
          <div className="p-4 pb-3">
            <div className="flex items-start justify-between gap-2 min-h-[42px]">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Soma Valor Potencial
                  </span>
                  <Badge className="bg-blue-100 text-[#253575] hover:bg-blue-100 text-[10px] font-semibold px-1.5 py-0 rounded border-0 shrink-0">
                    Q15
                  </Badge>
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="text-slate-400 hover:text-[#253575] shrink-0 p-0.5 focus:outline-hidden"
                          aria-label="Informações sobre Soma Valor Potencial"
                        >
                          <Info className="h-3 w-3" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        className="bg-[#142758] text-white border-blue-900 text-xs p-2.5 max-w-xs shadow-xl rounded-lg"
                      >
                        <p className="font-bold text-blue-200 mb-1">
                          Potencial Declarado (Fichas):
                        </p>
                        <p className="text-slate-200 text-[11px] leading-relaxed">
                          Soma dos valores potenciais estimados pelos operadores na pergunta Q15 da
                          ficha de atendimento. Trata-se de potencial declarado, não de faturamento
                          confirmado.
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <span className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                  Potencial mapeado nas fichas
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-[#253575]/10 flex items-center justify-center text-[#253575] shrink-0 group-hover:bg-[#253575] group-hover:text-white transition-colors">
                <DollarSign className="h-4 w-4" />
              </div>
            </div>

            {/* Valor Principal Protagonista */}
            <div className="mt-4">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="text-3xl font-extrabold text-[#253575] tabular-nums tracking-tight cursor-pointer">
                      {loading ? '—' : formatCompactCurrencyPtBr(kpis.somaValorPotencial)}
                    </div>
                  </TooltipTrigger>
                  <TooltipContent className="bg-[#142758] text-white border-blue-900 text-xs p-2.5 max-w-xs shadow-xl rounded-lg">
                    <p className="font-bold text-blue-200">Valor Potencial Acumulado:</p>
                    <p className="font-mono text-emerald-400 font-bold text-sm mt-0.5">
                      {formatFullCurrencyPtBr(kpis.somaValorPotencial)}
                    </p>
                    <p className="text-slate-200 text-[11px] mt-0.5">
                      Baseado em {kpis.countComValor} respostas com valor informado
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
              <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                {kpis.countComValor} atendimento(s) com valor
              </p>
            </div>
          </div>

          {/* Rodapé Alinhado */}
          <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Média por ficha orçada</span>
            <span className="font-mono text-[#253575] font-semibold text-[11px]">
              {formatCompactCurrencyPtBr(kpis.mediaValorPotencial)}
            </span>
          </div>
        </Card>

        {/* CARD 2: MÉDIA DO VALOR POTENCIAL (Q15) */}
        <Card className="border-slate-200/90 bg-white shadow-xs hover:shadow-md hover:border-[#253575]/40 transition-all flex flex-col justify-between rounded-xl overflow-hidden group">
          <div className="p-4 pb-3">
            <div className="flex items-start justify-between gap-2 min-h-[42px]">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Ticket Médio Potencial
                  </span>
                  <Badge className="bg-blue-100 text-[#253575] hover:bg-blue-100 text-[10px] font-semibold px-1.5 py-0 rounded border-0 shrink-0">
                    Q15 Médio
                  </Badge>
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="text-slate-400 hover:text-[#253575] shrink-0 p-0.5 focus:outline-hidden"
                          aria-label="Informações sobre Ticket Médio Potencial"
                        >
                          <Info className="h-3 w-3" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        className="bg-[#142758] text-white border-blue-900 text-xs p-2.5 max-w-xs shadow-xl rounded-lg"
                      >
                        <p className="font-bold text-blue-200 mb-1">Média por Oportunidade:</p>
                        <p className="text-slate-200 text-[11px] leading-relaxed">
                          Valor médio estimado por atendimento nas fichas da equipe que tiveram
                          valor preenchido na Q15.
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <span className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                  Média por oportunidade
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-blue-50 flex items-center justify-center text-[#253575] shrink-0 group-hover:bg-[#253575] group-hover:text-white transition-colors">
                <TrendingUp className="h-4 w-4" />
              </div>
            </div>

            <div className="mt-4">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="text-3xl font-extrabold text-[#142758] tabular-nums tracking-tight cursor-pointer">
                      {loading ? '—' : formatCompactCurrencyPtBr(kpis.mediaValorPotencial)}
                    </div>
                  </TooltipTrigger>
                  <TooltipContent className="bg-[#142758] text-white border-blue-900 text-xs p-2.5 max-w-xs shadow-xl rounded-lg">
                    <p className="font-bold text-blue-200">Média do Valor Potencial:</p>
                    <p className="font-mono text-blue-300 font-bold text-sm mt-0.5">
                      {formatFullCurrencyPtBr(kpis.mediaValorPotencial)}
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
              <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                Estimativa média de retomada
              </p>
            </div>
          </div>

          <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Amostra válida</span>
            <span className="font-mono text-slate-600 font-semibold text-[11px]">
              {kpis.countComValor} fichas
            </span>
          </div>
        </Card>

        {/* CARD 3: SOMA DE TONELADAS (Q16) */}
        <Card className="border-slate-200/90 bg-white shadow-xs hover:shadow-md hover:border-[#253575]/40 transition-all flex flex-col justify-between rounded-xl overflow-hidden group">
          <div className="p-4 pb-3">
            <div className="flex items-start justify-between gap-2 min-h-[42px]">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Volume Potencial
                  </span>
                  <Badge className="bg-slate-100 text-slate-700 hover:bg-slate-100 text-[10px] font-semibold px-1.5 py-0 rounded border-0 shrink-0">
                    Q16
                  </Badge>
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="text-slate-400 hover:text-amber-700 shrink-0 p-0.5 focus:outline-hidden"
                          aria-label="Informações sobre Volume Potencial em Toneladas"
                        >
                          <Info className="h-3 w-3" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        className="bg-[#142758] text-white border-blue-900 text-xs p-2.5 max-w-xs shadow-xl rounded-lg"
                      >
                        <p className="font-bold text-amber-300 mb-1">
                          Volume Potencial em Toneladas:
                        </p>
                        <p className="text-slate-200 text-[11px] leading-relaxed">
                          Volume declarado em toneladas de aço na pergunta Q16. Inclui a
                          normalização automática de quilos para toneladas (kg ÷ 1.000). Potencial
                          mapeado, não venda emitida.
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <span className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                  Soma em toneladas (Aço)
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-amber-50 flex items-center justify-center text-amber-700 shrink-0 group-hover:bg-[#253575] group-hover:text-white transition-colors">
                <Scale className="h-4 w-4" />
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-3xl font-extrabold text-[#142758] tabular-nums tracking-tight">
                  {loading ? '—' : `${formatarPesoToneladas(kpis.somaToneladas, 1)}`}
                </span>
                {!loading && kpis.somaToneladas > 0 && (
                  <span className="text-xs text-slate-500 font-mono font-medium">
                    ({formatNumberPtBr(kpis.somaToneladas, 0)} kg)
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                {kpis.countComToneladas} atendimento(s) com peso
              </p>
            </div>
          </div>

          <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Média por ficha com peso</span>
            <span className="font-mono text-slate-700 font-semibold text-[11px]">
              {formatarPesoToneladas(kpis.mediaToneladas, 1)}
              {kpis.mediaToneladas > 0 && (
                <span className="text-slate-400 font-normal ml-1">
                  ({formatNumberPtBr(kpis.mediaToneladas, 0)} kg)
                </span>
              )}
            </span>
          </div>
        </Card>

        {/* CARD 4: TAXA DE ORÇAMENTO (Q3) */}
        <Card className="border-slate-200/90 bg-white shadow-xs hover:shadow-md hover:border-[#253575]/40 transition-all flex flex-col justify-between rounded-xl overflow-hidden group">
          <div className="p-4 pb-3">
            <div className="flex items-start justify-between gap-2 min-h-[42px]">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Taxa de Orçamento
                  </span>
                  <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 text-[10px] font-semibold px-1.5 py-0 rounded border-0 shrink-0">
                    Q3
                  </Badge>
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="text-slate-400 hover:text-emerald-700 shrink-0 p-0.5 focus:outline-hidden"
                          aria-label="Informações sobre Taxa de Orçamento Q3"
                        >
                          <Info className="h-3 w-3" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        className="bg-[#142758] text-white border-blue-900 text-xs p-2.5 max-w-xs shadow-xl rounded-lg"
                      >
                        <p className="font-bold text-emerald-300 mb-1">
                          Taxa de Orçamento (Q3 Nova):
                        </p>
                        <p className="text-slate-200 text-[11px] leading-relaxed">
                          Percentual de atendimentos com resposta afirmativa na nova pergunta
                          estratégica Q3 (&quot;Cliente fez cotação/orçamento?&quot;). Usa apenas as
                          fichas com essa resposta declarada.
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <span className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                  Fez orçamento no contato?
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-700 shrink-0 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                <PieChartIcon className="h-4 w-4" />
              </div>
            </div>

            <div className="mt-4">
              <div className="text-3xl font-extrabold text-[#253575] tabular-nums tracking-tight">
                {loading ? '—' : `${q3.taxaSim}%`}
              </div>
              <div className="flex items-center gap-2 mt-1 text-[11px]">
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <CheckCircle2 className="h-3 w-3" /> Sim: {q3.sim}
                </span>
                <span className="text-slate-300">•</span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <XCircle className="h-3 w-3" /> Não: {q3.nao}
                </span>
              </div>
            </div>
          </div>

          <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Taxa Não: {q3.taxaNao}%</span>
            <span className="font-mono text-slate-400 text-[10px]">
              {q3.totalValido} declarados
            </span>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {([
          {
            title: 'Desfecho de compra',
            color: 'bg-emerald-500',
            outcomes: DESFECHOS_COMPRA,
            reasons: data?.motivos?.compra || [],
            description: 'Pedidos fechados e motivos informados pelo vendedor',
          },
          {
            title: 'Desfecho de recusa',
            color: 'bg-rose-500',
            outcomes: DESFECHOS_RECUSA,
            reasons: data?.motivos?.recusa || [],
            description: 'Recusas e motivos de não compra',
          },
        ] as const).map((group) => {
          const outcomes = group.outcomes.map((item) => ({
            ...item,
            count: getDesfechoCount(item.key),
          }))
          const total = outcomes.reduce((sum, item) => sum + item.count, 0)
          const totalMotivos = group.reasons.reduce((sum, item) => sum + item.count, 0)
          return <Card key={group.title} className="h-fit border-slate-200 shadow-sm">
            <CardHeader className="border-b border-slate-100 pb-3">
              <CardTitle className="text-sm font-bold text-slate-900">{group.title}</CardTitle>
              <CardDescription className="text-xs">{group.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-4">
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Resultados · {total} atendimentos</p>
                {outcomes.map((item) => {
                  const pct = total ? Math.round(item.count / total * 100) : 0
                  return <div key={item.label} className="mb-2">
                    <div className="flex justify-between text-xs"><span>{item.label}</span><span>{item.count} ({pct}%)</span></div>
                    <div className="mt-1 h-2 rounded bg-slate-100"><div className={`${group.color} h-2 rounded`} style={{ width: `${pct}%` }} /></div>
                  </div>
                })}
              </div>
              <div className="border-t border-slate-100 pt-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Motivos registrados</p>
                {group.reasons.length ? group.reasons.map((item) => {
                  const pct = totalMotivos ? Math.round(item.count / totalMotivos * 100) : 0
                  return <div key={item.label} className="mb-2 flex justify-between gap-2 text-xs">
                    <span>{item.label.replace(/_/g, ' ')}</span><span className="whitespace-nowrap">{item.count} ({pct}%)</span>
                  </div>
                }) : <p className="text-xs text-slate-400">Nenhum motivo registrado no período.</p>}
              </div>
            </CardContent>
          </Card>
        })}
        <Card className="h-fit border-slate-200 shadow-sm">
          <CardHeader className="border-b border-slate-100 pb-3">
            <CardTitle className="text-sm font-bold text-slate-900">Sem atendimento</CardTitle>
            <CardDescription className="text-xs">Desfechos sem contato e motivos da tentativa</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 p-4">
            <div className="flex justify-between text-xs">
              <span>{formatarDesfecho('sem_contato')}</span>
              <span>{totalDesfechosSemContato} atendimentos</span>
            </div>
            <div className="border-t border-slate-100 pt-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Motivos registrados
              </p>
              {motivosSemContato.length ? motivosSemContato.map((item) => {
                const pct = totalMotivosSemContato
                  ? Math.round((item.count / totalMotivosSemContato) * 100)
                  : 0
                return (
                  <div key={item.label} className="flex justify-between border-b border-slate-50 py-1 text-xs">
                    <span>{item.label.replace(/_/g, ' ')}</span>
                    <span>{item.count} ({pct}%)</span>
                  </div>
                )
              }) : <p className="text-xs text-slate-400">Nenhum motivo registrado no período.</p>}
            </div>
          </CardContent>
        </Card>
        <Card className="h-fit border-slate-200 shadow-sm">
          <CardHeader className="border-b border-slate-100 pb-3">
            <CardTitle className="text-sm font-bold text-slate-900">Acompanhamento e cadastro</CardTitle>
            <CardDescription className="text-xs">
              Demais desfechos · {totalAcompanhamentos} atendimentos
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4">
            {acompanhamentos.map((item) =>
              <div key={item.key} className="flex justify-between border-b border-slate-50 py-1 text-xs">
                <span>{item.label}</span>
                <span>{item.count}</span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
