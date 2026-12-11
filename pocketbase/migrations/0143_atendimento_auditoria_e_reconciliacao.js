/// <reference path="../pb_data/types.d.ts" />

/**
 * Fundação incremental da revisão do atendimento.
 * Não remove nem reinterpreta respostas legadas q3-q17.
 */
migrate((app) => {
  const clientes = app.findCollectionByNameOrId('clientes')
  const interacoes = app.findCollectionByNameOrId('interacoes')

  const addText = (collection, name) => {
    if (!collection.fields.getByName(name)) collection.fields.add(new TextField({ name }))
  }
  const addBool = (collection, name) => {
    if (!collection.fields.getByName(name)) collection.fields.add(new BoolField({ name }))
  }
  const addDate = (collection, name) => {
    if (!collection.fields.getByName(name)) collection.fields.add(new DateField({ name }))
  }
  const addNumber = (collection, name) => {
    if (!collection.fields.getByName(name)) collection.fields.add(new NumberField({ name }))
  }

  // Estado comercial novo, sem substituir o estado operacional legado.
  addText(clientes, 'etapa_comercial')
  addText(clientes, 'comprovacao_reativacao')
  addText(clientes, 'documento_compra_informado')
  addText(clientes, 'tipo_documento_compra')
  addBool(clientes, 'requer_resolucao_supervisor')
  addText(clientes, 'motivo_resolucao_supervisor')
  app.save(clientes)

  const tentativas = new Collection({
    name: 'atendimento_tentativas',
    type: 'base',
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: "@request.auth.id != ''",
    updateRule: "@request.auth.role = 'admin' || @request.auth.role = 'supervisor'",
    deleteRule: "@request.auth.role = 'admin'",
    fields: [
      { name: 'cliente', type: 'relation', collectionId: clientes.id, required: true, maxSelect: 1, cascadeDelete: false },
      { name: 'interacao', type: 'relation', collectionId: interacoes.id, maxSelect: 1, cascadeDelete: false },
      { name: 'operador', type: 'relation', collectionId: '_pb_users_auth_', required: true, maxSelect: 1 },
      { name: 'resultado', type: 'text', required: true },
      { name: 'pessoa_contatada', type: 'text' },
      { name: 'cargo_contatado', type: 'text' },
      { name: 'canal', type: 'text' },
      { name: 'observacao', type: 'text' },
      { name: 'melhor_horario', type: 'text' },
      { name: 'realizada_em', type: 'date', required: true },
      { name: 'proxima_tentativa_em', type: 'date' },
      { name: 'origem', type: 'text' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE INDEX idx_tentativas_cliente ON atendimento_tentativas (cliente, realizada_em DESC)'],
  })
  app.save(tentativas)

  const tarefas = new Collection({
    name: 'tarefas_atendimento',
    type: 'base',
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: "@request.auth.id != ''",
    updateRule: "@request.auth.id != ''",
    deleteRule: "@request.auth.role = 'admin' || @request.auth.role = 'supervisor'",
    fields: [
      { name: 'cliente', type: 'relation', collectionId: clientes.id, required: true, maxSelect: 1, cascadeDelete: false },
      { name: 'interacao', type: 'relation', collectionId: interacoes.id, maxSelect: 1, cascadeDelete: false },
      { name: 'responsavel', type: 'relation', collectionId: '_pb_users_auth_', required: true, maxSelect: 1 },
      { name: 'tipo', type: 'text', required: true },
      { name: 'status', type: 'select', values: ['aberta', 'em_andamento', 'concluida', 'cancelada'], maxSelect: 1 },
      { name: 'prazo', type: 'date', required: true },
      { name: 'canal', type: 'text' },
      { name: 'descricao', type: 'text' },
      { name: 'origem', type: 'text' },
      { name: 'concluida_em', type: 'date' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE INDEX idx_tarefas_responsavel_prazo ON tarefas_atendimento (responsavel, prazo, status)'],
  })
  app.save(tarefas)

  const documentos = new Collection({
    name: 'documentos_fiscais',
    type: 'base',
    listRule: "@request.auth.role = 'admin' || @request.auth.role = 'supervisor'",
    viewRule: "@request.auth.id != ''",
    createRule: "@request.auth.id != ''",
    updateRule: "@request.auth.role = 'admin' || @request.auth.role = 'supervisor'",
    deleteRule: "@request.auth.role = 'admin'",
    fields: [
      { name: 'cliente', type: 'relation', collectionId: clientes.id, maxSelect: 1, cascadeDelete: false },
      { name: 'pedido', type: 'text' },
      { name: 'numero_nf', type: 'text', required: true },
      { name: 'data_emissao', type: 'date' },
      { name: 'valor_total', type: 'number' },
      { name: 'peso_kg', type: 'number' },
      { name: 'peso_informado', type: 'bool' },
      { name: 'codigo_cliente_origem', type: 'text' },
      { name: 'documento_fiscal_origem', type: 'text' },
      { name: 'origem', type: 'text', required: true },
      { name: 'id_externo', type: 'text' },
      { name: 'status_vinculo', type: 'select', values: ['pendente', 'validado', 'divergente', 'sem_vinculo'], maxSelect: 1 },
      { name: 'motivo_divergencia', type: 'text' },
      { name: 'importado_em', type: 'date' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: [
      'CREATE UNIQUE INDEX idx_documentos_origem_externo ON documentos_fiscais (origem, id_externo)',
      'CREATE INDEX idx_documentos_cliente ON documentos_fiscais (cliente, data_emissao DESC)',
      'CREATE INDEX idx_documentos_pedido ON documentos_fiscais (pedido)',
    ],
  })
  app.save(documentos)
}, (app) => {
  // Reversão segura: remove somente as novas coleções/campos, sem tocar no histórico legado.
  for (const name of ['documentos_fiscais', 'tarefas_atendimento', 'atendimento_tentativas']) {
    try { app.delete(app.findCollectionByNameOrId(name)) } catch (_) {}
  }
  try {
    const clientes = app.findCollectionByNameOrId('clientes')
    for (const name of ['etapa_comercial', 'comprovacao_reativacao', 'documento_compra_informado', 'tipo_documento_compra', 'requer_resolucao_supervisor', 'motivo_resolucao_supervisor']) {
      try { clientes.fields.removeByName(name) } catch (_) {}
    }
    app.save(clientes)
  } catch (_) {}
})
