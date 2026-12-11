# Prompt mestre — Mapa completo do Projeto Guerra

Copie o texto abaixo para uma IA ou use-o como roteiro oficial de documentação do sistema.

---

## PROMPT

Você é um analista sênior de sistemas, dados, operações comerciais e auditoria de software. Analise o sistema chamado **Projeto Guerra — Reativação de Clientes do Grupo ABR** com rigor técnico e operacional. Sua tarefa é explicar, parte por parte, como o sistema realmente funciona, usando o código, o schema do banco, as migrações, os hooks do PocketBase, os serviços da API, as páginas React e os documentos existentes.

Não invente regras. Quando algo não puder ser comprovado pelo código ou pelo banco, escreva **“não comprovado no código”**, indique a evidência disponível e liste a confirmação necessária. Diferencie sempre:

1. regra implementada;
2. regra documentada, mas não comprovada;
3. comportamento provável;
4. problema, divergência ou risco conhecido.

Para cada afirmação importante, informe o arquivo, função, endpoint, collection, campo ou migração que comprova a informação.

### 1. Visão geral da arquitetura

Explique que o sistema é dividido em:

- frontend React/TypeScript/Vite;
- backend PocketBase;
- banco de dados do PocketBase;
- hooks JavaScript executados no backend;
- migrações de schema e saneamento;
- arquivos e anexos;
- integrações externas atualmente utilizadas, quando existirem;
- rotinas cron;
- autenticação, autorização e tempo real.

Descreva o caminho de uma requisição:

```text
navegador → React/Vite → PocketBase/API customizada → regra de acesso → banco/hooks → resposta → atualização da tela
```

Explique que o frontend usa `VITE_POCKETBASE_URL` em `src/lib/pocketbase/client.ts` e que todas as chamadas dependem do endereço configurado nessa variável.

### 2. Onde estão os dados

Identifique claramente as fontes de dados do sistema:

- collection `users`: usuários, colaboradores, perfis, regiões e status;
- collection `clientes`: base operacional de clientes, estado da fila, região, vendedor, faturamento, score e campos de segmentação;
- collection `interacoes`: histórico de contatos, ligações, formulários, desfechos, pedidos e reagendamentos;
- collection `respostas_formulario`: respostas detalhadas da ficha de atendimento, valores e toneladas potenciais e anexos;
- collection `importacoes`: controle e histórico dos lotes importados;
- collection `eventos_log`: auditoria, ações administrativas, saneamentos, transferências e eventos relevantes;
- collection `configuracoes`: parâmetros operacionais, metas e configurações de integrações;
- collection `regioes`: regiões e rotas comerciais;
- collection `bases_referencia`: dados auxiliares usados nas classificações;
- collections `titulos_catalogo`, `conquistas_usuarios` e `concursos_sazonais`: gamificação;
- collections `chat_conversas`, `chat_mensagens` e `chat_leituras`: comunicação interna;
- collections `atendimento_funis`, `atendimento_funil_etapas` e `atendimento_funil_cards`: funil de atendimento;
- collection `sdr_triagens_log`: registros de triagem/SDR;
- collection `notificacoes_enviadas`: notificações operacionais;
- collection `cidades_rotas`: normalização de cidade, região e roteamento.

Explique que o schema principal está em `src/lib/pocketbase/schema.json`, enquanto a instalação real do PocketBase também depende das migrações em `pocketbase/migrations/` e dos hooks em `pocketbase/hooks/`.

Não confunda o arquivo `schema.json` com a base de produção. O schema descreve a estrutura; os dados reais ficam na instância do PocketBase, normalmente no diretório `pb_data`.

### 3. Planilhas e entrada de dados

Mapeie todas as formas de entrada de dados:

#### 3.1 Importação principal de clientes

Explique o fluxo:

1. administrador acessa a tela de importação;
2. seleciona uma planilha;
3. o frontend lê e interpreta o arquivo;
4. o processamento pode ocorrer em Web Worker, principalmente para arquivos Excel;
5. as linhas são normalizadas;
6. o frontend envia lotes para `/backend/v1/import/process-rows`;
7. o hook `pocketbase/hooks/import_planilha.js` valida, localiza, cria ou atualiza clientes;
8. o backend aplica normalização de nomes, telefones, regiões, unidades e estados;
9. o sistema registra a importação e seus resultados;
10. os campos derivados alimentam a fila, score e dashboards.

Indique os arquivos envolvidos, especialmente:

- `src/pages/Importacao.tsx`;
- `src/lib/sheetParser.ts`;
- `src/workers/spreadsheetWorker.ts`;
- `src/services/api.ts`;
- `pocketbase/hooks/import_planilha.js`;
- migrações relacionadas a normalização e saneamento.

Explique como o sistema deve tratar identificadores, código do cliente, nome, CPF/CNPJ, telefone, WhatsApp, data de compra, valor, peso/tonelagem, pedido, nota fiscal, região e vendedor.

#### 3.2 Importação de respostas de formulário

Descreva o endpoint `/backend/v1/import/respostas-formulario`, o hook `import_respostas_formulario.js`, a collection `respostas_formulario`, o vínculo com cliente, operador e interação, além do tratamento de anexos.

#### 3.3 Atualizações automáticas

Explique que a base também é modificada por:

- atendimento manual do operador;
- conclusão de ficha;
- alterações administrativas;
- transferência de carteira;
- reconciliação de dados com fontes externas configuradas;
- rotinas cron;
- migrações de saneamento;
- reconciliação com dados de faturamento/ERP, quando aplicável.

Informe quais campos são origem e quais são derivados. Nunca trate score, estado, dias sem faturar ou classificação como dados primários sem verificar o hook responsável.

### 4. Estados do cliente e ciclo de vida

Explique o ciclo de vida completo de um cliente, desde a entrada na base até sua saída:

```text
importado → classificado → na_base → reservado → em_atendimento → contatado/reagendado
                                                   ├→ reativado
                                                   ├→ compra_terceiros
                                                   ├→ nao_quer_negociar
                                                   ├→ restricao_financeira
                                                   └→ sem_contato
```

Verifique no schema e nos hooks os valores exatos permitidos para `estado`. Explique também os estados ou flags especiais:

- `ativo_fora_base`;
- `cliente_final`/`base_categoria = cliente_final`;
- `atacado_fora_mapa`;
- `sem_dono_equipe`;
- duplicado e merge;
- pedido em aberto;
- quarentena, se comprovada;
- reativado e reativado com pedido.

Explique as condições que colocam o cliente na fila, retiram o cliente da fila, devolvem o cliente à fila e impedem nova distribuição.

### 5. Colaboradores, usuários, funções e permissões

#### 5.1 Lista completa de usuários

Gere uma lista real e atualizada de todos os usuários existentes na collection `users` do PocketBase. Não use apenas os usuários mencionados no código e não invente nomes.

Apresente uma tabela com: nome, e-mail/login, ID, perfil, ativo, verificado, região/rota, regiões permitidas, última presença e observações. Informe a origem exata de cada campo (`name`, `email`, `role`, `ativo`, `verified`, `regiao`, regiões atribuídas e `last_seen`, se existirem).

Classifique os usuários em administradores, supervisores, líderes, operadores, inativos, sem região, sem carteira e duplicados ou suspeitos. Apresente também totais por perfil, região, status, verificação e elegibilidade para receber clientes.

Explique a diferença entre usuário cadastrado, autenticado, ativo, operacional e elegível para receber clientes. Se não houver acesso autenticado à instância do PocketBase, escreva **“lista de usuários não disponível no código local”** e informe a consulta/API necessária para obtê-la. Nunca inclua senha, hash, token, segredo ou credencial na documentação.

Faça uma tabela com:

| Perfil | Telas permitidas | Ações permitidas | Escopo de dados |
|---|---|---|---|

Analise os perfis `operador`, `lider`, `supervisor` e `admin`, comprovando as regras em:

- `src/contexts/AuthContext.tsx`;
- `src/components/RoleRoute.tsx`;
- `src/App.tsx`;
- regras `listRule`, `viewRule`, `createRule`, `updateRule` e `deleteRule` do schema;
- hooks de segurança.

Explique a diferença entre:

- permissão de acessar uma tela;
- permissão de consultar registros;
- permissão de editar um registro;
- permissão de executar endpoint administrativo;
- escopo por região/rota;
- usuário ativo ou inativo;
- operador vinculado a cliente;

Liste todas as telas por perfil e descreva o que cada uma faz:

- Meu Painel;
- Atendimento;
- Ranking;
- Equipe;
- Dashboard;
- Fila;
- Clientes;
- Importação;
- Configurações;
- Comunicação interna/Hub de Atendimento.

### 6. Regiões, rotas e segmentação

Explique como o sistema representa regiões e rotas. Verifique:

- collection `regioes`;
- collection `cidades_rotas`;
- campo de região do usuário;
- campo de região do cliente;
- rotas especiais;
- atacado, varejo e atacado fora do mapa;
- cliente final;
- vendedor sem dono na equipe;
- Repescagem;
- permissões de líderes e supervisores.

Descreva como a região do usuário restringe a visualização e a distribuição. Mostre as normalizações de acentuação e nomes equivalentes, como Bragança/Braganca, Cambuí/Cambui, Poços de Caldas/Pocos de Caldas, Jundiaí/Jundiai e Itajubá/Itajuba, se ainda estiverem implementadas.

Separe claramente:

1. região comercial;
2. rota de distribuição;
3. categoria da base;
4. responsável atual;
5. região permitida ao colaborador.

### 7. Motor de alimentação dos clientes para vendedores

Explique detalhadamente o motor da fila, usando principalmente:

- `pocketbase/hooks/queue_search.js`;
- `pocketbase/hooks/queue_reserve.js`;
- `pocketbase/hooks/queue_release.js`;
- `pocketbase/hooks/queue_transfer.js`;
- `pocketbase/hooks/carteira_transfer.js`;
- chamadas correspondentes em `src/services/api.ts`.

Descreva:

- como o próximo cliente é selecionado;
- quais clientes são elegíveis;
- como score/prioridade interfere;
- como dias sem faturar interfere;
- como região e carteira interferem;
- como a Repescagem funciona;
- como o cliente final e o atacado fora do mapa são tratados;
- como pedidos em aberto afetam a prioridade;
- como clientes reagendados retornam;
- como clientes concluídos deixam a fila;
- como o sistema evita distribuição duplicada;
- como supervisores fazem busca ou reserva específica;
- como funciona a transferência de carteira.

Apresente o algoritmo em pseudocódigo e depois explique cada condição em linguagem operacional.

### 8. Lock e concorrência

Explique o lock como mecanismo de reserva temporária do cliente para evitar que dois vendedores atendam a mesma pessoa simultaneamente.

Verifique e descreva:

- quem cria o lock;
- quais campos identificam o operador;
- prazo de expiração;
- renovação/heartbeat;
- liberação normal;
- liberação por abandono;
- liberação por expiração;
- destravamento administrativo;
- comportamento quando há erro ou queda de conexão;
- se o lock é atômico no backend;
- como o frontend reage quando a reserva falha.

Inclua o fluxo:

```text
operador solicita cliente
→ backend procura cliente elegível
→ backend valida escopo e estado
→ backend grava reserva/lock atomicamente
→ cliente é entregue ao operador
→ presença/lock é renovado
→ atendimento é concluído ou abandonado
→ lock é liberado ou expira
```

Explique que o lock não é a mesma coisa que atribuição permanente de carteira. Diferencie reserva temporária, operador responsável e transferência administrativa.

### 9. Ficha de atendimento

Descreva o fluxo completo da tela `src/pages/Atendimento.tsx`:

- abertura da ficha;
- carregamento do cliente;
- perguntas cadastrais;
- perguntas qualificatórias;
- respostas do operador;
- desfechos;
- pedido e nota fiscal;
- valor potencial;
- toneladas/peso;
- unidade kg/ton;
- anexos;
- reagendamento;
- criação da interação;
- criação da resposta do formulário;
- atualização do cliente;
- liberação do lock;

Explique o questionário etapa por etapa e identifique quais perguntas alimentam métricas, potencial de venda, motivo de perda, classificação e próximos passos.

Verifique se existe salvamento automático. Caso não exista, destaque o risco de perda de respostas antes da finalização.

### 10. Dashboards e cruzamentos

Explique cada dashboard e sua fonte real:

- Dashboard executivo;
- Meu Painel;
- Equipe;
- Ranking;
- Fila;
- Clientes;
- relatórios de evolução diária;
- métricas da ficha;
- exportações.

Para cada card, informe:

| Indicador | Fonte | Filtro | Fórmula | Deduplicação | Janela de data | Observação |
|---|---|---|---|---|---|---|

Documente pelo menos:

- total de atendimentos;
- ligações feitas;
- conversões;
- taxa de conversão;
- reagendamentos;
- follow-ups de hoje;
- follow-ups atrasados;
- vendas perdidas;
- total de inativos;
- clientes na fila;
- reativações reais da equipe;
- taxa de recuperação;
- pedidos em aberto;
- faturamento recente por cruzamento;
- ativos fora da base;
- valor potencial;
- toneladas potenciais;
- taxa de orçamento.

Diferencie rigorosamente:

- evento de atendimento;
- interação;
- ficha;
- cliente único;
- reativação real;
- faturamento detectado no ERP;
- conversão atribuída a operador;
- cliente que apenas mudou de estado.

Explique o cruzamento entre `clientes`, `interacoes` e `respostas_formulario`. Inclua a regra de que a reativação real exige cliente em estado reativado, operador preenchido e evidência de interação/desfecho/pedido.

Documente a normalização de peso:

```text
1 tonelada = 1.000 kg
```

Explique como valores em kg e ton são convertidos e como são escolhidas as fichas mais recentes por cliente, se comprovado.

### 11. Datas e fuso horário

Explique o uso de `America/Sao_Paulo` em `src/lib/expediente.ts` e identifique todos os pontos que usam UTC, `toISOString()` ou data local.

Mostre os riscos de considerar “hoje” em UTC em vez de Brasília, especialmente entre 21h e 23h59.

Para cada dashboard, informe se a janela de datas é:

- data de criação da interação;
- data do atendimento;
- data do reagendamento;
- data de faturamento;
- data da importação;
- data de atualização do cliente.

### 12. Rotinas automáticas

Liste todos os `cronAdd` encontrados nos hooks. Para cada cron, informe:

- nome;
- frequência;
- finalidade;
- collections alteradas;
- risco de concorrência;
- impacto se falhar;
- forma de auditoria.

Inclua, quando comprovado:

- limpeza de locks;
- atualização diária da base;
- notificações operacionais;
- régua de métricas;
- follow-ups;
- saneamento de estados.

### 13. Integrações externas

Liste somente integrações efetivamente ativas no código e na instância. Para cada uma, identifique os endpoints, dados trocados, segredos que devem permanecer no backend, dependências e impacto de indisponibilidade. Se não houver integração ativa, registre isso explicitamente.

Mapeie também dependências externas do frontend, como fontes, SheetJS/CDNs e links de WhatsApp, destacando o impacto de indisponibilidade.

### 14. Auditoria, segurança e governança

Verifique:

- regras de acesso do PocketBase;
- exposição de dados no frontend;
- endpoints administrativos;
- logs e `eventos_log`;
- reset de senha;
- ativação/desativação de usuários;
- dados pessoais de clientes;
- anexos;
- backups;
- CORS;
- HTTPS;
- segredos e variáveis de ambiente.

Não revele senhas, tokens ou chaves. Apenas indique onde deveriam estar e se foram encontrados expostos.

### 15. Entrega final esperada

Produza a documentação final com esta estrutura:

1. resumo executivo;
2. mapa da arquitetura;
3. mapa das collections;
4. dicionário de campos críticos;
5. fluxo de entrada de dados;
6. ciclo de vida do cliente;
7. colaboradores e permissões;
8. regiões e rotas;
9. motor de fila;
10. locks e concorrência;
11. ficha de atendimento;
12. dashboards e fórmulas;
13. cruzamentos de dados;
14. crons e automações;
15. integrações;
16. segurança;
17. inconsistências encontradas;
18. perguntas pendentes para validação com a operação;
19. glossário;
20. diagrama final dos fluxos.

No final, crie três listas separadas:

- **Comprovado no código**;
- **Documentado, mas precisa de validação**;
- **Risco, divergência ou comportamento possivelmente incorreto**.

Use português do Brasil, linguagem clara para gestores e precisão suficiente para desenvolvedores. Não resuma demais. Sempre explique a consequência operacional de cada regra.

## Fim do prompt

### Arquivos prioritários para a análise

- `README.md`
- `src/App.tsx`
- `src/contexts/AuthContext.tsx`
- `src/components/RoleRoute.tsx`
- `src/services/api.ts`
- `src/services/diagnostico.ts`
- `src/services/gamificacao.ts`
- `src/lib/conversao.ts`
- `src/lib/expediente.ts`
- `src/lib/formsImportParser.ts`
- `src/lib/sheetParser.ts`
- `src/lib/pocketbase/schema.json`
- `src/pages/Importacao.tsx`
- `src/pages/Atendimento.tsx`
- `src/pages/Dashboard.tsx`
- `src/pages/MeuPainel.tsx`
- `src/pages/Equipe.tsx`
- `src/pages/Fila.tsx`
- `src/pages/Clientes.tsx`
- `src/pages/Configuracoes.tsx`
- todos os hooks em `pocketbase/hooks/`
- todas as migrações em `pocketbase/migrations/`
- `docs/AUDITORIA_PROJETO_GUERRA.md`
- `docs/metricas-dashboard.md`
- `docs/estado-repositorio.md`
