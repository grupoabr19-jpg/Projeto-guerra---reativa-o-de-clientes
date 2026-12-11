# Projeto Guerra: análise completa e plano de migração para Base44

## 1. Objetivo deste documento

Este documento explica como o **Projeto Guerra** funciona hoje, por que ele é importante para o Grupo ABR, quais resultados reais ele oferece, como está construido e o que seria necessário para migrá-lo para a **Base44**.

O objetivo não é apenas trocar uma tecnologia por outra. O objetivo é preservar o funcionamento comercial, os dados históricos, as regras de distribuição de clientes, a segurança e a confiabilidade da operação.

---

## 2. Resumo executivo

O Projeto Guerra é um sistema operacional de **reativação comercial**. Ele transforma uma base histórica de clientes em tarefas para vendedores, organiza os atendimentos, registra resultados, controla pedidos e faturamento e produz indicadores para supervisores e administradores.

Ele não é apenas um painel de gráficos. É um sistema que participa diretamente da rotina comercial:

```text
base de clientes
→ classificação
→ distribuição para vendedores
→ atendimento
→ registro do resultado
→ pedido ou faturamento
→ métricas e auditoria
```

O sistema atual utiliza:

- **React** e **TypeScript** no navegador;
- **Vite** para gerar o site;
- **PocketBase** como backend;
- **SQLite** como banco de dados;
- **hooks JavaScript** para regras de negócio;
- **cron jobs** para tarefas automáticas;
- **HostGator** para hospedar o frontend;
- **Nginx** para publicar o backend com HTTPS;
- **Web Workers** para ler planilhas grandes sem travar a tela.

O sistema já possui uma operação madura, mas ainda precisa de melhorias em métricas, segurança, testes, desempenho e manutenção.

---

## 3. O que o sistema faz na prática

### 3.1 Entrada de dados

O administrador importa planilhas com informações de clientes, faturamento, pedidos e outros dados comerciais.

O sistema:

1. lê o arquivo no navegador;
2. identifica as colunas;
3. normaliza nomes, telefones, cidades, regiões e valores;
4. envia os dados em lotes;
5. cria ou atualiza clientes;
6. registra o resultado da importação;
7. calcula campos derivados, como dias sem faturar e score;
8. coloca os clientes elegíveis na fila comercial.

Principais arquivos:

- [Importacao.tsx](./../src/pages/Importacao.tsx)
- [sheetParser.ts](./../src/lib/sheetParser.ts)
- [spreadsheetWorker.ts](./../src/workers/spreadsheetWorker.ts)
- [import_planilha.js](./../pocketbase/hooks/import_planilha.js)

### 3.2 Distribuição de clientes

O sistema escolhe o próximo cliente para o vendedor conforme regras comerciais.

As regras consideram:

- vendedor cadastrado;
- função do vendedor;
- região da rota;
- titular atual da cadeira;
- dias sem faturar;
- score;
- pedidos em aberto;
- reagendamentos;
- cliente final;
- Atacado fora do mapa;
- Repescagem;
- período de standby;
- disponibilidade do vendedor.

O motor principal está em:

- [queue_reserve.js](./../pocketbase/hooks/queue_reserve.js)
- [queue_search.js](./../pocketbase/hooks/queue_search.js)

### 3.3 Atendimento

O operador recebe um cliente reservado e abre uma ficha de atendimento.

A ficha registra:

- tentativa de contato;
- canal utilizado;
- respostas a perguntas comerciais;
- motivo de perda ou recusa;
- pedido fechado;
- valor potencial;
- peso potencial;
- reagendamento;
- anexos;
- observações.

Ao finalizar, o sistema atualiza o estado do cliente e registra a interação.

Arquivo principal:

- [Atendimento.tsx](./../src/pages/Atendimento.tsx)

### 3.4 Pedidos e faturamento

O sistema possui um pipeline comercial com:

- vendas;
- cotação;
- pedidos;
- faturamentos;
- notas fiscais;
- valores;
- peso;
- status do pedido.

Essa parte está definida em:

- [0149_create_vendas_pipeline.js](./../pocketbase/migrations/0149_create_vendas_pipeline.js)
- [vendas_scope.js](./../pocketbase/hooks/vendas_scope.js)

### 3.5 Indicadores

O sistema produz indicadores para:

- operadores;
- líderes;
- supervisores;
- administradores;
- diretoria.

Os indicadores incluem:

- atendimentos;
- conversões;
- reativações reais;
- faturamento identificado por cruzamento;
- taxa de conversão;
- metas;
- ranking;
- evolução diária;
- desempenho por região;
- auditoria de peso e valores.

Arquivos principais:

- [Dashboard.tsx](./../src/pages/Dashboard.tsx)
- [MeuPainel.tsx](./../src/pages/MeuPainel.tsx)
- [Ranking.tsx](./../src/pages/Ranking.tsx)
- [Equipe.tsx](./../src/pages/Equipe.tsx)
- [metrics_base_kpis.js](./../pocketbase/hooks/metrics_base_kpis.js)
- [reports_analytics.js](./../pocketbase/hooks/reports_analytics.js)

---

## 4. Por que o sistema é importante

### 4.1 Valor operacional

O sistema organiza uma operação que depende de muitas decisões:

- quem deve atender cada cliente;
- qual cliente tem maior prioridade;
- qual vendedor é responsável;
- quando o cliente deve retornar;
- quais clientes precisam permanecer bloqueados;
- quais resultados foram realmente alcançados.

Sem esse controle, a equipe poderia atender clientes repetidos, esquecer contatos, perder pedidos ou trabalhar com dados inconsistentes.

### 4.2 Valor financeiro

O sistema ajuda a identificar clientes com histórico de compra e direcioná-los para vendedores. Isso permite transformar uma base antiga em oportunidades comerciais.

Ele registra:

- valor potencial;
- pedido fechado;
- faturamento;
- peso vendido;
- margem;
- tempo sem comprar.

O valor financeiro real depende da comparação com o ERP e dos dados de produção.

### 4.3 Valor gerencial

O sistema permite acompanhar:

- produtividade;
- metas;
- rankings;
- regiões;
- conversões;
- evolução diária;
- carteira de vendedores;
- clientes em atendimento;
- clientes reagendados;
- clientes em standby.

### 4.4 Valor de governança

O sistema registra eventos administrativos e comerciais em `eventos_log`, permitindo auditoria de:

- transferências;
- destravamentos;
- alterações administrativas;
- saneamentos;
- deduplicação;
- redefinição de senha;
- mudanças relevantes de estado.

---

## 5. Nível de resultado real

### 5.1 O que está comprovado no código

O repositório demonstra que o sistema possui:

- aproximadamente 22 mil clientes em registros históricos auditados;
- 140 arquivos de migração;
- 29 hooks backend;
- 37 endpoints customizados;
- aproximadamente 16 mil linhas somente nos hooks;
- aproximadamente 17 mil linhas em migrações;
- importação em lotes;
- leitura de planilhas em Web Worker;
- locks de 30 minutos;
- distribuição por região, função e vendedor;
- regras para Atacado e Repescagem;
- integração entre atendimento, pedidos e faturamento;
- dashboard, ranking e relatórios;
- transferência de carteira;
- controle de presença;
- rotinas automáticas de manutenção.

### 5.2 O que funciona como operação

O sistema é capaz de sustentar uma rotina comercial real:

- o operador entra;
- recebe um cliente;
- realiza o contato;
- registra o resultado;
- libera ou mantém o cliente;
- consulta metas e resultados;
- usa o painel para acompanhar sua produtividade.

Também permite supervisores:

- visualizar a fila;
- acompanhar operadores;
- transferir clientes;
- destravar registros;
- consultar relatórios;
- auditar dados.

### 5.3 Limitações conhecidas

O sistema ainda possui problemas importantes:

- algumas métricas divergem entre telas;
- alguns cálculos usam o fuso horário errado;
- o questionário não salva cada etapa automaticamente;
- alguns processos consultam dados excessivos;
- existem cálculos duplicados no frontend e backend;
- alguns textos e controles possuem problemas de acessibilidade;
- há pouca cobertura de testes automatizados;
- as regras de acesso do banco ainda são amplas;
- o arquivo de schema não representa totalmente o banco atual;
- existem rotinas antigas e migrações históricas que precisam ser consolidadas.

Os principais achados estão em:

- [AUDITORIA_PROJETO_GUERRA.md](./AUDITORIA_PROJETO_GUERRA.md)
- [estado-repositorio.md](./estado-repositorio.md)

### 5.4 O que não pode ser confirmado somente pelo código

Não é possível afirmar com segurança, sem consultar produção:

- quantidade atual exata de clientes;
- faturamento real gerado pelo sistema;
- retorno sobre investimento;
- taxa real de reativação;
- tempo médio de atendimento;
- número atual de usuários ativos;
- disponibilidade real;
- integridade completa do histórico;
- comparabilidade exata entre sistema e ERP.

Essas informações exigem acesso à instância de produção e análise dos dados reais.

---

## 6. Arquitetura atual

### 6.1 Visão geral

```text
Navegador
→ interface React
→ autenticação
→ API PocketBase
→ hooks JavaScript
→ banco SQLite
→ resposta
→ atualização da tela
```

### 6.2 Frontend

Tecnologias:

- React 19;
- TypeScript;
- Vite;
- Tailwind CSS;
- componentes shadcn/Radix;
- React Router;
- PocketBase SDK;
- Web Workers.

Arquivos principais:

- [App.tsx](./../src/App.tsx)
- [AuthContext.tsx](./../src/contexts/AuthContext.tsx)
- [RoleRoute.tsx](./../src/components/RoleRoute.tsx)
- [api.ts](./../src/services/api.ts)
- [client.ts](./../src/lib/pocketbase/client.ts)

### 6.3 Backend

O backend é o PocketBase:

- autenticação;
- banco de dados;
- arquivos;
- API;
- realtime;
- regras de acesso;
- hooks;
- cron jobs.

O serviço de produção está descrito em:

- [pocketbase.service](./../pocketbase/pocketbase.service)

### 6.4 Banco de dados

O banco atual usa SQLite.

SQLite é um banco leve que guarda os dados em arquivos locais. Isso facilita implantação, mas limita algumas capacidades de escala, concorrência e distribuição.

O banco contém coleções como:

- `users`;
- `clientes`;
- `interacoes`;
- `respostas_formulario`;
- `importacoes`;
- `eventos_log`;
- `configuracoes`;
- `regioes`;
- `cidades_rotas`;
- `bases_referencia`;
- `vendas`;
- `venda_pedidos`;
- `venda_faturamentos`;
- gamificação;
- notificações.

### 6.5 Infraestrutura atual

O frontend é publicado na HostGator como arquivos estáticos:

```text
build do Vite
→ pasta dist
→ upload por SFTP
→ Document Root do subdomínio
```

O backend está atrás de Nginx:

```text
HTTPS
→ Nginx
→ proxy para 127.0.0.1:8090
→ PocketBase
→ SQLite
```

Configuração:

- [api-guerra.nginx.conf](./../api-guerra.nginx.conf)
- [DEPLOY-HOSTGATOR-SFTP.md](./DEPLOY-HOSTGATOR-SFTP.md)

### 6.6 Dependências externas

O sistema utiliza bibliotecas externas para leitura de planilhas:

- SheetJS via CDN;
- fontes e bibliotecas frontend existentes no pacote npm.

O uso de CDN cria dependência externa. Para uma operação crítica, recomenda-se instalar o parser de planilhas como dependência local.

---

## 7. Dados principais do sistema

### 7.1 Usuários

A coleção `users` guarda:

- nome;
- email;
- perfil;
- regiões;
- função;
- telefone;
- último acesso;
- ativo.

Perfis:

- `operador`;
- `lider`;
- `supervisor`;
- `admin`.

### 7.2 Clientes

A coleção `clientes` guarda:

- código;
- nome;
- documento;
- telefones;
- região;
- vendedor;
- segmento;
- faturamento;
- peso;
- dias sem faturar;
- score;
- estado;
- operador;
- lock;
- reagendamento;
- standby;
- categoria da base;
- pedidos em aberto;
- origem;
- dados de deduplicação.

### 7.3 Interações

A coleção `interacoes` registra:

- cliente;
- operador;
- tipo;
- conteúdo;
- desfecho;
- motivo;
- reagendamento;
- pedido;
- estado anterior;
- estado novo.

### 7.4 Respostas do formulário

A coleção `respostas_formulario` guarda:

- respostas detalhadas;
- desfecho;
- valor potencial;
- toneladas potenciais;
- anexos;
- vínculo com o cliente;
- vínculo com a interação;
- operador.

### 7.5 Importações

A coleção `importacoes` registra:

- arquivo;
- total de linhas;
- linhas importadas;
- linhas atualizadas;
- linhas rejeitadas;
- divergências;
- modo da importação;
- usuário responsável.

### 7.6 Auditoria

A coleção `eventos_log` registra:

- cliente;
- usuário;
- ação;
- detalhes;
- endereço IP;
- data.

### 7.7 Rotas e territórios

As coleções `regioes` e `cidades_rotas` definem:

- rota comercial;
- titular de cada cadeira;
- cidades atendidas;
- polo;
- região especial;
- Atacado;
- Repescagem.

### 7.8 Pipeline comercial

As coleções:

- `vendas`;
- `venda_pedidos`;
- `venda_faturamentos`.

Registram a jornada comercial desde a cotação até o faturamento.

---

## 8. Ciclo de vida do cliente

Fluxo principal:

```text
importado
→ classificado
→ disponível na base
→ reservado
→ em atendimento
→ contatado ou reagendado
→ reativado
→ standby
→ novamente elegível conforme regras
```

Estados relevantes:

- `na_base`;
- `reservado`;
- `em_atendimento`;
- `reagendado`;
- `reativado`;
- `compra_terceiros`;
- `nao_quer_negociar`;
- `restricao_financeira`;
- `sem_contato`;
- `ativo_fora_base`;
- `duplicado`;
- `venda_perdida`.

Estados e flags especiais:

- `base_categoria = cliente_final`;
- `base_categoria = atacado_fora_mapa`;
- `sem_dono_equipe`;
- `pedido_em_aberto`;
- `standby_ate`;
- `prioridade_transferencia`;
- `ativo_fora_base`;
- `duplicado_de_codigo`.

### 8.1 Quando um cliente entra na fila

Um cliente normalmente entra na fila quando:

- está em `na_base`;
- não está em standby;
- não está desativado;
- não é cliente final;
- não está fora do mapa do Atacado;
- possui telefone válido;
- possui pelo menos 60 dias sem faturar;
- não está reservado por outro operador.

### 8.2 Quando um cliente sai da fila

Um cliente sai da fila quando:

- é reservado;
- é reativado;
- é marcado como ativo fora da base;
- é identificado como duplicado;
- entra em quarentena;
- possui pedido em aberto em situação especial;
- é transferido;
- recebe um estado de conclusão.

### 8.3 Quando um cliente retorna

Um cliente pode retornar quando:

- um reagendamento vence;
- um lock expira;
- o operador abandona o atendimento;
- uma quarentena termina;
- o standby termina;
- um administrador libera o cliente.

---

## 9. Motor de distribuição

### 9.1 Algoritmo simplificado

```text
1. Verificar se o usuário está ativo.
2. Liberar locks expirados.
3. Verificar clientes já reservados pelo usuário.
4. Buscar clientes reagendados vencidos.
5. Buscar clientes do Atacado conforme DDD.
6. Buscar clientes da Repescagem com 120+ dias.
7. Buscar clientes pelo vendedor nominal.
8. Buscar clientes pela cadeira da rota.
9. Buscar clientes pelo titular atual da região.
10. Aplicar filtros de elegibilidade.
11. Ordenar por prioridade.
12. Reservar o cliente.
13. Registrar o lock e a auditoria.
```

### 9.2 Prioridade nominal

O sistema tenta entregar o cliente ao vendedor registrado no cadastro, desde que:

- o vendedor tenha conta ativa;
- a conta continue na mesma rota;
- a conta continue na mesma função;
- o cliente esteja elegível.

### 9.3 Prioridade por função

Quando o vendedor nominal não pode receber o cliente, o sistema usa a cadeira:

- `VARE`: especialista;
- `VAREXT`: vendedor externo;
- `VCORP`: corporativo;
- `VARC`: construção civil;
- `ATACADO`: equipe de Atacado.

### 9.4 Prioridade por região

Se o vendedor nominal e a cadeira não resolvem, o sistema usa a configuração da rota para encontrar o titular atual.

### 9.5 Repescagem

A Repescagem atende clientes:

- com mais de 120 dias sem faturar;
- fora do Atacado;
- sem classificação de cliente final;
- sem classificação de Atacado fora do mapa;
- não bloqueados por standby;
- não reservados.

Ela é ordenada pelos clientes mais próximos de 120 dias, seguindo a regra implementada.

### 9.6 Atacado

O Atacado usa a regra de DDD:

- DDDs 11, 12 e 13: Larissa Terra;
- DDD 15 e 19: Julio Melo;
- DDDs 14, 16, 17 e 18: Wilson Neto.

Essa regra está implementada no motor de reserva.

### 9.7 Pedidos em aberto

Clientes com pedido em aberto recebem tratamento especial. Eles podem permanecer vinculados ao responsável que abriu o pedido, evitando que outro vendedor tente concluir o mesmo processo.

---

## 10. Locks e concorrência

### 10.1 O que é um lock

Um **lock** é uma reserva temporária. Ele informa que um cliente está sendo atendido por um operador específico.

Isso evita que dois vendedores atendam o mesmo cliente ao mesmo tempo.

### 10.2 Campos usados

Os principais campos são:

- `operador`;
- `estado`;
- `lock_timestamp`;
- `standby_ate`;
- `reagendado_operador`.

### 10.3 Prazo

O lock expira após 30 minutos.

O cron executa a limpeza a cada 10 minutos.

### 10.4 Liberação

O cliente pode ser liberado:

- pelo operador;
- pelo abandono da tela;
- por expiração;
- por cron;
- por destravamento administrativo;
- por transferência;
- por exclusão de usuário.

### 10.5 Comportamento de abandono

Quando o atendimento é abandonado, o cliente normalmente:

- volta para `reagendado`;
- recebe uma data de próxima abertura;
- perde o operador atual;
- perde o lock;
- registra auditoria.

### 10.6 Segurança da concorrência

O sistema usa consultas SQL atomizadas para limpar locks expirados.

Apesar disso, a reserva de um novo cliente ainda depende de uma sequência de operações. Isso precisa ser testado em cenários de alta concorrência.

---

## 11. Perfis e permissões

### 11.1 Operador

Pode acessar:

- Meu Painel;
- Atendimento;
- Vendas;
- Ranking.

Pode:

- reservar clientes;
- atender clientes;
- registrar respostas;
- registrar pedidos;
- consultar seus próprios resultados.

### 11.2 Líder

Pode acessar:

- Meu Painel;
- Atendimento;
- Vendas;
- Equipe;
- Ranking.

Pode acompanhar sua equipe, mas não possui acesso administrativo completo.

### 11.3 Supervisor

Pode acessar:

- Dashboard;
- Fila;
- Atendimento;
- Vendas;
- Clientes;
- Ranking.

Pode acompanhar regiões e operar a fila, mas não deve possuir todos os poderes administrativos.

### 11.4 Administrador

Pode acessar:

- todas as telas;
- importação;
- configurações;
- transferência de carteira;
- redefinição de senha;
- destravamento;
- edição administrativa.

### 11.5 Segurança do frontend

O frontend usa:

- [AuthContext.tsx](./../src/contexts/AuthContext.tsx)
- [RoleRoute.tsx](./../src/components/RoleRoute.tsx)
- [App.tsx](./../src/App.tsx)

Essas regras impedem acesso visual às telas, mas não substituem segurança no backend.

### 11.6 Segurança do backend

As regras atuais permitem que qualquer usuário autenticado:

- leia clientes;
- atualize clientes;
- consulte outras coleções.

Isso exige que os endpoints customizados façam validações adicionais.

Para a Base44, é necessário implementar regras por registro e por campo.

---

## 12. Rotinas automáticas

### 12.1 Limpeza a cada 10 minutos

A rotina:

- remove locks expirados;
- atualiza estados;
- libera quarentenas vencidas.

Arquivo:

- [crons_manutencao.js](./../pocketbase/hooks/crons_manutencao.js)

### 12.2 Atualização diária

A rotina diária:

- recalcula dias sem faturar;
- recalcula faixa;
- recalcula score;
- identifica clientes faturados;
- aplica standby;
- remove locks antigos;
- atualiza classificação;
- registra auditoria.

### 12.3 Notificações

O sistema possui mecanismos de notificações internas e follow-ups.

Arquivos:

- [notificacoes_internas.js](./../pocketbase/hooks/notificacoes_internas.js)
- [expediente_followup.js](./../pocketbase/hooks/expediente_followup.js)

### 12.4 Presença

O frontend envia heartbeat a cada 60 segundos.

Isso permite saber quando o usuário está presente.

Arquivos:

- [presence.js](./../pocketbase/hooks/presence.js)
- [AuthContext.tsx](./../src/contexts/AuthContext.tsx)

---

## 13. Infraestrutura e riscos atuais

### 13.1 Dependência de um único servidor

O PocketBase está instalado em um servidor único.

Se o servidor ficar indisponível:

- o sistema para;
- os usuários perdem acesso;
- as operações podem ficar pendentes.

### 13.2 Backup

É necessário possuir backup automático e testado de:

- banco SQLite;
- arquivos;
- configurações;
- hooks;
- migrações;
- certificados;
- configuração do Nginx.

### 13.3 Publicação não transacional

O frontend é enviado por SFTP diretamente para a pasta final.

Uma queda de conexão pode deixar uma versão incompleta.

Uma solução melhor utiliza:

- pasta temporária;
- validação;
- promoção para produção;
- rollback.

### 13.4 Dependência de CDN

O parser de planilhas depende de CDN.

Se o CDN estiver indisponível, a importação pode falhar.

### 13.5 Credenciais

O arquivo `.env` contém informações sensíveis de implantação.

Antes de qualquer migração:

- trocar a senha;
- remover o arquivo do controle de versão;
- usar um gerenciador de secrets;
- revogar chaves antigas;
- não reutilizar credenciais expostas.

O arquivo `.env` foi identificado como sensível, mas seu conteúdo não deve ser registrado neste documento.

---

## 14. Base44

### 14.1 O que é Base44

Base44 é uma plataforma de aplicações full-stack que oferece:

- banco de dados;
- autenticação;
- armazenamento;
- funções backend;
- workflows;
- realtime;
- SDK;
- hospedagem;
- domínio personalizado;
- integrações.

### 14.2 O que Base44 oferece

Segundo a documentação oficial:

- entidades NoSQL compatíveis com MongoDB;
- segurança por registro e campo;
- autenticação por email e senha;
- integração com provedores sociais;
- funções serverless em Deno;
- realtime;
- workflows agendados;
- atores para sessões compartilhadas;
- hospedagem de SPA;
- SDK JavaScript.

### 14.3 Como o sistema pode usar Base44

A abordagem recomendada é:

```text
frontend React existente
→ SDK Base44
→ entidades Base44
→ funções backend
→ workflows
→ banco NoSQL
→ arquivos Base44
```

O frontend pode continuar sendo React, preservando telas e componentes.

### 14.4 Diferença entre PocketBase e Base44

| Tema | PocketBase atual | Base44 |
|---|---|---|
| Banco | SQLite | NoSQL compatível com MongoDB |
| Backend | Hooks JavaScript no Goja | Funções Deno |
| Schema | Migrações | Entidades |
| Segurança | Regras e hooks | RLS/FLS |
| Realtime | SDK PocketBase | subscriptions e atores |
| Cron | cronAdd | workflows/agendamentos |
| Hospedagem | servidor próprio | plataforma gerenciada |
| Deploy | servidor e SFTP | CLI e hospedagem Base44 |
| Infraestrutura | administrada pela equipe | administrada pela Base44 |

---

## 15. O que precisa ser migrado

### 15.1 Dados

É necessário migrar:

- usuários;
- clientes;
- interações;
- respostas;
- importações;
- eventos;
- configurações;
- regiões;
- cidades;
- bases de referência;
- vendas;
- pedidos;
- faturamentos;
- gamificação;
- notificações;
- arquivos.

### 15.2 Usuários

Os usuários não devem ser migrados com senhas antigas.

O processo recomendado:

1. criar usuários no Base44;
2. importar nome, email, perfil e regiões;
3. enviar redefinição de senha;
4. validar o acesso;
5. desativar contas antigas.

### 15.3 Schema

O schema PocketBase precisa ser convertido em entidades Base44.

Isso exige:

- tipos de campos;
- referências;
- índices;
- campos obrigatórios;
- enumerações;
- validações;
- regras de segurança;
- campos calculados;
- relacionamentos.

### 15.4 Endpoints

Os endpoints customizados precisam ser reescritos como funções backend.

Principais grupos:

- fila;
- reserva;
- liberação;
- busca;
- transferência;
- importação;
- métricas;
- relatórios;
- presença;
- vendas;
- configurações;
- usuários;
- auditoria.

### 15.5 Hooks

Os hooks devem ser convertidos em:

- funções backend;
- hooks de dados;
- workflows;
- validações de segurança;
- ações pós-gravação.

### 15.6 SQL

As consultas SQLite precisam ser reescritas para MongoDB.

Isso inclui:

- filtros;
- agregações;
- joins;
- consultas por intervalo;
- atualizações em massa;
- transações;
- índices.

### 15.7 Rotinas

Os cron jobs devem ser migrados para workflows:

- limpeza de locks;
- fechamento de quarentenas;
- cálculo diário;
- notificações;
- follow-ups;
- integridade da base.

### 15.8 Frontend

É necessário substituir:

- `PocketBase` por `@base44/sdk`;
- `authStore` por autenticação Base44;
- `pb.collection()` por `base44.entities`;
- endpoints PocketBase por funções Base44;
- realtime PocketBase por subscriptions Base44;
- URLs fixas por configuração Base44.

As telas podem ser reaproveitadas.

---

## 16. O maior risco da migração

O maior risco não é a interface. É o motor comercial.

A migração precisa preservar:

- fila;
- locks;
- prioridades;
- carteira;
- standby;
- Repescagem;
- Atacado;
- transferência;
- reativação;
- regras de faturamento;
- métricas.

Essas regras precisam ser testadas antes da troca.

### 16.1 Cenários obrigatórios

1. Dois operadores reservando o mesmo cliente.
2. Lock expirando durante o atendimento.
3. Usuário fechando a aba.
4. Cliente reagendado vencido.
5. Transferência de carteira.
6. Cliente em standby.
7. Pedido em aberto.
8. Cliente final.
9. Atacado fora do mapa.
10. Repescagem.
11. Importação com duplicidade.
12. Importação com erro no meio do lote.
13. Reprocessamento de lote.
14. Conflito entre ERP e planilha.
15. Usuário desativado.
16. Usuário excluído.

---

## 17. Estratégia recomendada

### Fase 1: preparação

- congelar o schema atual;
- exportar dados;
- fazer backup completo;
- testar backup;
- listar regras comerciais;
- corrigir problemas críticos;
- criar testes;
- trocar credenciais;
- remover secrets do repositório.

### Fase 2: modelagem Base44

- criar entidades;
- definir relações;
- criar índices;
- configurar autenticação;
- criar perfis;
- implementar RLS/FLS;
- definir campos sensíveis;
- criar tipos TypeScript.

### Fase 3: migração de dados

- importar dados em ambiente de teste;
- validar quantidade de registros;
- validar relacionamentos;
- validar arquivos;
- comparar totais;
- corrigir inconsistências;
- repetir a importação.

### Fase 4: backend

- criar funções;
- reescrever fila;
- reescrever locks;
- reescrever importação;
- reescrever métricas;
- reescrever relatórios;
- criar workflows;
- implementar auditoria.

### Fase 5: frontend

- instalar SDK Base44;
- trocar autenticação;
- trocar CRUD;
- trocar realtime;
- adaptar endpoints;
- adaptar tipos;
- preservar telas;
- testar por perfil.

### Fase 6: homologação

- executar PocketBase e Base44 em paralelo;
- comparar dados;
- comparar métricas;
- testar importação;
- testar concorrência;
- testar usuários;
- testar falhas;
- corrigir divergências.

### Fase 7: corte

- congelar novas alterações;
- fazer exportação final;
- importar dados finais;
- validar o ambiente;
- liberar acesso gradual;
- monitorar operação;
- manter rollback disponível.

---

## 18. Critérios de aceite

A migração somente deve ser considerada concluída quando:

### Dados

- todos os registros foram migrados;
- os totais foram validados;
- os relacionamentos estão corretos;
- os arquivos estão acessíveis;
- os usuários foram criados;
- o histórico foi preservado.

### Segurança

- operadores não acessam dados fora da sua região;
- operadores não editam campos administrativos;
- supervisores acessam apenas seu escopo;
- administradores possuem acesso administrativo;
- regras de campo impedem alterações indevidas;
- os endpoints validam o usuário.

### Fila

- o mesmo cliente não pode ser reservado por dois operadores;
- locks expirados são liberados;
- reagendamentos retornam na hora correta;
- a Repescagem segue a regra;
- o Atacado segue a regra de DDD;
- pedidos em aberto permanecem vinculados;
- a transferência respeita rota e cadeira.

### Importação

- arquivos grandes são processados;
- lotes falhos podem ser reprocessados;
- duplicidades são detectadas;
- os registros são auditados;
- o usuário recebe um resultado claro;
- não existem registros parcialmente perdidos.

### Métricas

- dashboard e painel usam a mesma regra;
- a janela de datas usa Brasília;
- reativações reais são separadas de cruzamento ERP;
- rankings são consistentes;
- relatórios podem ser exportados;
- os totais são comparáveis ao sistema anterior.

### Operação

- o sistema funciona em celular e desktop;
- o usuário recebe feedback claro;
- erros são visíveis;
- o sistema não perde respostas;
- a sessão é restaurada;
- o usuário pode continuar a operação após falhas.

### Infraestrutura

- há backup;
- há rollback;
- há monitoramento;
- há logs;
- há alertas;
- há domínio e HTTPS;
- há documentação operacional.

---

## 19. Estimativa

Uma migração segura requer:

- 1 desenvolvedor full-stack sênior;
- 1 desenvolvedor backend/dados;
- 1 QA ou analista de testes;
- participação de usuário-chave comercial;
- participação de supervisão para validar regras.

Estimativa inicial:

- **10 a 16 semanas** para migração completa;
- **mais tempo** se houver inconsistências históricas;
- **menos tempo** apenas para uma versão simplificada, sem todas as regras atuais.

Essa estimativa considera:

- migração de dados;
- reescrita backend;
- ajustes de frontend;
- testes;
- homologação;
- operação paralela;
- corte gradual.

---

## 20. Decisão recomendada

A migração para Base44 é possível e pode reduzir a manutenção de infraestrutura.

Entretanto, ela só deve ser feita se o objetivo for:

- reduzir operação de servidor;
- ganhar backend gerenciado;
- melhorar gestão de dados;
- usar workflows e integrações;
- manter o frontend React;
- obter melhor escala e manutenção.

Ela não deve ser feita apenas por “modernização”.

O sistema atual possui regras comerciais complexas e históricas. Uma migração automática pode produzir uma aplicação visual semelhante, mas com funcionamento incorreto.

O sucesso depende de:

- preservar regras;
- migrar dados;
- testar concorrência;
- validar métricas;
- manter segurança;
- executar homologação real.

---

## 21. Glossário simples

### API

Um conjunto de endpoints que permite o frontend conversar com o backend.

### Backend

A parte do sistema que processa regras, guarda dados e controla segurança.

### Base44

Plataforma de backend e aplicações que oferece banco, autenticação, funções, workflows e hospedagem.

### Banco de dados

Local onde o sistema guarda informações.

### Cron job

Uma tarefa automática executada em horário ou intervalo definido.

### Entity

No Base44, é a estrutura de uma tabela ou coleção de dados.

### Endpoint

Um endereço que recebe uma operação, como reservar cliente ou importar planilha.

### FLS

Field-Level Security. Regras que controlam quem pode ler ou alterar cada campo.

### Frontend

A parte visual usada pelo usuário no navegador.

### Hook

Uma regra executada antes ou depois de uma ação, como criar ou atualizar um registro.

### Lock

Uma reserva temporária que impede dois usuários de trabalhar no mesmo cliente.

### MongoDB

Banco NoSQL que guarda dados em documentos. Base44 utiliza uma base compatível com MongoDB.

### NoSQL

Modelo de banco que organiza dados em documentos e coleções, em vez de tabelas relacionais tradicionais.

### PocketBase

Backend atual do Projeto Guerra. Inclui banco, autenticação, API e arquivos.

### RLS

Row-Level Security. Regras que controlam quais registros um usuário pode ver ou alterar.

### SDK

Conjunto de funções prontas para o frontend conversar com uma plataforma.

### SQLite

Banco de dados local usado pelo PocketBase atual.

### Standby

Período em que um cliente reativado não pode retornar à fila imediatamente.

### Web Worker

Processo separado do navegador usado para processar planilhas grandes sem travar a tela.

### Workflow

Fluxo automático com etapas, condições e agendamentos.

---

## 22. Conclusão

O Projeto Guerra já entrega uma operação comercial real e relevante. Seu principal valor está na combinação de:

- base de clientes;
- regras de distribuição;
- fila;
- lock;
- atendimento;
- pedidos;
- faturamento;
- métricas;
- auditoria.

Migrar para Base44 pode melhorar a manutenção e reduzir a necessidade de administrar servidores, mas exige uma migração cuidadosa.

O foco deve ser:

1. preservar regras comerciais;
2. migrar dados com integridade;
3. implementar segurança por registro e campo;
4. reescrever o motor de fila;
5. testar concorrência;
6. validar métricas;
7. operar em paralelo antes do corte.

Sem esses cuidados, o sistema pode parecer funcional na interface, mas entregar resultados comerciais incorretos.
