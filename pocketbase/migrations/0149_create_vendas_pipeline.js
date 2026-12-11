migrate((app) => {
  const users = app.findCollectionByNameOrId('_pb_users_auth_')
  const clientes = app.findCollectionByNameOrId('clientes')
  const vendas = new Collection({
    name: 'vendas',
    type: 'base',
    // Acesso externo ocorre somente pelo endpoint com escopo; não expor a coleção diretamente.
    listRule: "@request.auth.role = 'admin'",
    viewRule: "@request.auth.role = 'admin'",
    createRule: "@request.auth.role = 'admin'",
    updateRule: "@request.auth.role = 'admin'",
    deleteRule: "@request.auth.role = 'admin'",
    fields: [
      { name: 'cliente', type: 'relation', collectionId: clientes.id, required: true, cascadeDelete: false, maxSelect: 1 },
      { name: 'responsavel', type: 'relation', collectionId: users.id, required: true, cascadeDelete: false, maxSelect: 1 },
      { name: 'codigo_cotacao', type: 'text', max: 80 },
      { name: 'data_cotacao', type: 'date' },
      { name: 'status', type: 'select', values: ['cotacao', 'pedido_parcial', 'pedido_completo', 'faturamento_parcial', 'faturado', 'cancelado', 'perdido'], maxSelect: 1 },
      { name: 'valor_cotado', type: 'number' },
      { name: 'peso_cotado_kg', type: 'number' },
      { name: 'preco_medio_kg', type: 'number' },
      { name: 'valor_pedido', type: 'number' },
      { name: 'peso_pedido_kg', type: 'number' },
      { name: 'valor_faturado', type: 'number' },
      { name: 'peso_faturado_kg', type: 'number' },
      { name: 'observacoes', type: 'text' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ],
    indexes: ['CREATE INDEX idx_vendas_cliente ON vendas (cliente)', 'CREATE INDEX idx_vendas_responsavel ON vendas (responsavel)', 'CREATE INDEX idx_vendas_status ON vendas (status)', 'CREATE UNIQUE INDEX idx_vendas_codigo_cotacao ON vendas (codigo_cotacao) WHERE codigo_cotacao != \'\''],
  })
  app.save(vendas)
  const pedidos = new Collection({
    name: 'venda_pedidos', type: 'base',
    listRule: "@request.auth.role = 'admin'", viewRule: "@request.auth.role = 'admin'", createRule: "@request.auth.role = 'admin'", updateRule: "@request.auth.role = 'admin'", deleteRule: "@request.auth.role = 'admin'",
    fields: [
      { name: 'venda', type: 'relation', collectionId: vendas.id, required: true, cascadeDelete: true, maxSelect: 1 },
      { name: 'numero_pedido', type: 'text', required: true, max: 80 },
      { name: 'data_pedido', type: 'date' },
      { name: 'status', type: 'select', values: ['aberto', 'parcialmente_faturado', 'faturado', 'cancelado'], maxSelect: 1 },
      { name: 'valor', type: 'number' }, { name: 'peso_kg', type: 'number' }, { name: 'preco_kg', type: 'number' }, { name: 'valor_faturado', type: 'number' }, { name: 'peso_faturado_kg', type: 'number' },
      { name: 'previsao_entrega', type: 'date' }, { name: 'observacoes', type: 'text' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false }, { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ], indexes: ['CREATE UNIQUE INDEX idx_venda_pedidos_numero ON venda_pedidos (numero_pedido)'],
  })
  app.save(pedidos)
  const faturamentos = new Collection({
    name: 'venda_faturamentos', type: 'base',
    listRule: "@request.auth.role = 'admin'", viewRule: "@request.auth.role = 'admin'", createRule: "@request.auth.role = 'admin'", updateRule: "@request.auth.role = 'admin'", deleteRule: "@request.auth.role = 'admin'",
    fields: [
      { name: 'pedido', type: 'relation', collectionId: pedidos.id, required: true, cascadeDelete: true, maxSelect: 1 },
      { name: 'numero_nf', type: 'text', max: 80 }, { name: 'data_faturamento', type: 'date' }, { name: 'valor', type: 'number' }, { name: 'peso_kg', type: 'number' }, { name: 'origem', type: 'text', max: 40 }, { name: 'observacoes', type: 'text' },
      { name: 'created', type: 'autodate', onCreate: true, onUpdate: false }, { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
    ], indexes: ['CREATE UNIQUE INDEX idx_venda_faturamentos_nf ON venda_faturamentos (numero_nf) WHERE numero_nf != \'\''],
  })
  app.save(faturamentos)
}, (app) => {
  for (const name of ['venda_faturamentos', 'venda_pedidos', 'vendas']) { try { app.delete(app.findCollectionByNameOrId(name)) } catch (_) {} }
})
