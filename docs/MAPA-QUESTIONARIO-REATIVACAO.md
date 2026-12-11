# Mapa do questionário de reativação

Este documento descreve o fluxo atual da ficha em `Atendimento.tsx`, incluindo a origem dos dados, o tipo de preenchimento, as regras condicionais e o uso analítico das respostas.

## Referência cadastral de empresas

A planilha compartilhada **base de clientes com cnpj** (`Página1`) é a referência inicial para o cruzamento entre clientes inativos, produção e faturamento. Ela contém os campos `Código do cliente`, `Nome / Razão Social`, `CNPJ`, `CEP` e `Endereço`, com aproximadamente 10,4 mil registros.

Política do sistema:

- o CNPJ normalizado (somente 14 dígitos) é a chave prioritária de cruzamento para empresa;
- clientes com CNPJ devem permanecer elegíveis ao foco de reativação/fidelização empresarial, mesmo quando o nome cadastral se parecer com pessoa física;
- um cadastro sem CNPJ não é convertido automaticamente em cliente final apenas pelo nome;
- durante o atendimento, o vendedor pode informar o CNPJ da empresa no campo `CNPJ da empresa`; o valor é salvo em `clientes.cpf_cnpj`, marcado como confirmado e recebe usuário/data da atualização;
- valores incompletos ou inválidos ficam como `pendente_validacao` e não entram no cruzamento empresarial até serem corrigidos;
- a origem da informação deve ser preservada para auditoria e futuras reconciliações com produção.

## Classificação dos campos

- **Automático:** vem do cadastro do cliente, do histórico ou do estado do atendimento.
- **Manual:** depende da informação obtida pelo operador durante o contato.
- **Sugerido:** apresenta opções padronizadas para acelerar o preenchimento; ainda exige confirmação do operador.
- **Derivado:** calculado pelo sistema a partir de outra resposta.

## Perguntas atuais

| Pergunta | Conteúdo | Preenchimento | Lógica atual | Uso e lacunas |
|---|---|---|---|---|
| Q1 | Código do cliente | Automático | `cliente.codigo` | Identificação. Não deve ser editável. |
| Q2 | Nome do cliente | Automático | `cliente.nome` | Identificação. Não deve ser editável. |
| Q3 | Fez orçamento? | Manual + sugerido | Sim/Não. Se Não, limpa Q15 e Q16. | Mede se houve oportunidade comercial. Falta registrar por que não houve orçamento. |
| Q4 | Região e vendedor | Automático | Região e vendedor atual do cadastro | Contexto de carteira e atribuição. Não deve ser editável na ficha. |
| Q5 | Principal fator da inatividade | Manual + sugerido | Preço/pagamento, frete, qualidade, relacionamento, queda de produção ou Outros. | Principal motivo da perda. Deve permitir mais de um motivo ou indicar motivo primário/secundário. |
| Q6 | Sensibilidade a preço | Manual + sugerido | Muito alta, média, baixa ou Outros. | Define abordagem comercial. Falta registrar faixa de preço, margem e concorrência de preço. |
| Q7 | Concorrente/canal alternativo | Manual + sugerido | Distribuidor, varejo, usina, serralheria, internet, regional ou Outros. | Identifica para onde a demanda migrou. Falta nome do concorrente, preço e volume estimado. |
| Q8 | Ocorrência operacional passada | Manual + sugerido | Atraso, qualidade, faturamento, pedido divergente, atendimento ou Outros. | Detalha a reclamação. Atualmente é parcialmente redundante com Q9. |
| Q9 | Tipo de erro principal | Manual + sugerido | Nenhum, atraso crítico, qualidade/especificação, NF/boleto ou Outros. | Gatilho condicional: Nenhum preenche/pula Q8 e Q10. Deve ser a classificação principal da ocorrência. |
| Q10 | Ação corretiva necessária | Manual + sugerido | Sem ação, desconto, prazo, reposição, visita, prioridade, canal gerencial ou Outros. | Define recuperação. Falta registrar responsável, prazo e status da ação. |
| Q11 | Anexos comprobatórios | Manual opcional | Até 5 arquivos de até 10 MB. | Evidência de problema. Deve aparecer somente quando houver reclamação ou divergência. |
| Q12 | Disposição para retorno/contraproposta | Manual + sugerido | Cotação imediata, início do próximo mês, reavaliação, recusa ou Outros. | Mede recuperabilidade. Deve gerar próxima ação e prazo quando houver interesse. |
| Q13 | Canal preferencial | Manual + sugerido | WhatsApp, e-mail, telefone, visita ou Outros. | Define canal de follow-up. Falta registrar melhor horário e contato validado. |
| Q14 | Desfecho formal | Manual + sugerido | Reativado, reagendado, contatado, sem contato, terceiros, recusa, restrição financeira, duplicado ou ativo fora da base. | Atualiza a máquina de estados. É o resultado operacional do atendimento. Fica salvo em `respostas_formulario.desfecho`, `interacoes.desfecho` e `clientes.estado`; não como `respostas.q14`. |
| Q15 | Valor potencial | Manual condicionado | Disponível somente quando Q3 = Sim. | Valor estimado da oportunidade. Deve exigir moeda e período de referência. |
| Q16 | Volume potencial | Manual condicionado | Disponível somente quando Q3 = Sim; unidade kg/ton e normalização para kg. | Dimensiona a oportunidade. Deve registrar frequência/período do volume. |
| Q17 | Observações finais e confirmação do pedido | Manual condicionado | A tela usa Q17 para observações. A confirmação `houvePedidoFechado`, número do pedido, valor/previsão e observações do pedido ficam em estado separado do mapa `respostas`; para Reativado, Sim exige número do pedido e Não abre confirmação adicional. | Diferencia promessa de venda de pedido efetivamente fechado, mas hoje não existe um campo persistente `q17` estruturado. Parte fica em `interacoes.conteudo`, `interacoes.numero_pedido` e campos do cliente. |

## Regras de resposta atuais

1. Ao carregar o cliente, Q1, Q2 e Q4 são preenchidas automaticamente; um rascunho salvo pode sobrescrever respostas existentes.
2. Q3 controla Q15 e Q16: `Sim` habilita valor e volume; `Não` remove esses campos para evitar dados órfãos.
3. Q9 controla Q8 e Q10: quando não há erro, as perguntas de ocorrência e ação corretiva são puladas/preenchidas automaticamente.
4. A opção `Outros` abre um texto obrigatório. Na gravação, o valor é consolidado como `Outros: detalhe`.
5. Q15 e Q16 são convertidas para número; Q16 é normalizada para kg, preservando a unidade informada.
6. O desfecho `Reativado` exige resposta sobre pedido fechado. Se houver pedido, exige número do pedido.
7. O desfecho `Reagendado` exige data e hora.
8. `Ativo fora da base` exige motivo e pode mover o cliente para a categoria de cliente final.
9. O desfecho final atualiza o estado do cliente, libera ou mantém operador/lock, registra a interação e salva a ficha.
10. Q14 e a decisão de pedido não são uma única pergunta persistida: Q14 é desfecho; a decisão de pedido é distribuída entre o estado da tela, cliente e interação.

## Problemas identificados

- Q8 e Q9 se sobrepõem: uma descreve a ocorrência e a outra classifica o erro, mas não há regra clara para transformar as duas respostas em um único diagnóstico.
- O questionário captura o motivo da perda, mas não captura sistematicamente preço ofertado, preço concorrente, prazo prometido, quantidade, frequência e responsável pela solução.
- A opção `Outros` é necessária, porém reduz a qualidade dos relatórios quando usada sem categoria estruturada.
- Q12 identifica disposição, mas não cria automaticamente uma tarefa com prazo, canal e responsável.
- Q14 mistura resultado comercial, qualidade do contato e classificação cadastral. Isso dificulta separar venda perdida, oportunidade em andamento e problema de dados.
- Q17 não é hoje um campo estruturado persistido: observações e pedido são distribuídos em `interacoes` e `clientes`. Uma revisão deve criar um bloco estruturado de confirmação de pedido sem apagar o histórico textual.

## Modelo recomendado para o questionário dinâmico

### Bloco 1 — Identificação automática

Q1, Q2, Q4, vendedor, região, última compra, dias sem compra, frequência histórica, último valor e canal histórico. O operador apenas confirma divergências.

### Bloco 2 — Resultado do contato

Pergunta inicial: **Conseguiu falar com o responsável?**

- Não: motivo do não contato (não atendeu, número inválido, responsável ausente, recusou contato) e próxima tentativa.
- Sim: seguir para necessidade e oportunidade.

### Bloco 3 — Necessidade e oportunidade

- Continua comprando o produto/serviço?
- Existe demanda nos próximos 30/60/90 dias?
- Fez orçamento?
- Valor, volume, unidade e frequência da oportunidade.
- Número do pedido, quando fechado.

### Bloco 4 — Motivo de perda ou inatividade

Permitir motivo primário e secundários:

- preço;
- condição de pagamento/crédito;
- prazo/frete;
- qualidade/especificação;
- disponibilidade/estoque;
- atendimento/relacionamento;
- concorrente;
- queda ou encerramento da operação;
- compra por outro CNPJ/canal;
- cadastro duplicado ou incorreto;
- sem demanda no período;
- outro motivo categorizado.

### Bloco 5 — Recuperação

- O que faria o cliente voltar?
- Qual ação deve ser tomada?
- Quem é o responsável?
- Qual o prazo?
- Qual canal e melhor horário?
- Deve gerar reagendamento/tarefa?

### Bloco 6 — Desfecho e evidências

Separar claramente:

- venda reativada;
- pedido em aberto aguardando faturamento;
- oportunidade qualificada;
- reagendamento;
- venda perdida por motivo controlável;
- venda perdida por motivo externo;
- sem contato;
- cliente ativo fora da base;
- duplicidade/cadastro inválido.

## Indicadores que o modelo deve produzir

- taxa de contato;
- taxa de orçamento;
- taxa de reativação;
- taxa de conversão de orçamento em pedido;
- valor e volume potencial perdidos;
- valor e volume recuperados;
- perdas por preço, prazo, qualidade, crédito, concorrência e demanda;
- tempo médio para resolver cada problema;
- taxa de retorno após ação corretiva;
- motivos por região, vendedor, canal e período;
- oportunidades sem próxima ação definida.

## Recomendação de implementação

A próxima versão deve substituir o fluxo rígido de Q3–Q17 por uma definição declarativa de perguntas, com `id`, `label`, `tipo`, `opções`, `visibilidade`, `obrigatoriedade`, `preenchimento`, `dependências`, `categoriaAnalitica` e `geraTarefa`. Assim, novas perguntas e cenários podem ser adicionados sem espalhar regras pelo componente `Atendimento.tsx`.
