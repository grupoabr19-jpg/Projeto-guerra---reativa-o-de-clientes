// Reconstrói o pipeline novo a partir do histórico já existente.
// Segurança: nenhum vínculo é criado por nome; somente cliente + número do pedido.
migrate((app) => {
  const colVendas = app.findCollectionByNameOrId('vendas')
  const colPedidos = app.findCollectionByNameOrId('venda_pedidos')
  const clientes = app.findRecordsByFilter('clientes', "pedido_reativacao != '' || ultimo_pedido_numero != ''", 'created', 100000, 0)
  const admin = app.findFirstRecordByFilter('users', "role = 'admin'")
  let vendasCriadas = 0
  let pedidosCriados = 0
  for (const cliente of clientes) {
    const numeros = []
    const add = (v) => { const n = String(v || '').trim(); if (n && n !== '-' && n !== '0' && numeros.indexOf(n) < 0) numeros.push(n) }
    add(cliente.getString('pedido_reativacao')); add(cliente.getString('ultimo_pedido_numero'))
    try {
      const interacoes = app.findRecordsByFilter('interacoes', `cliente = '${cliente.id}' && numero_pedido != ''`, '-created', 1000, 0)
      for (const it of interacoes) add(it.getString('numero_pedido'))
    } catch (_) {}
    if (!numeros.length) continue
    let venda = null
    try { venda = app.findFirstRecordByFilter('vendas', `cliente = '${cliente.id}'`) } catch (_) {}
    if (!venda) {
      venda = new Record(colVendas)
      venda.set('cliente', cliente.id)
      venda.set('responsavel', cliente.getString('operador_reativacao') || cliente.getString('operador') || admin.id)
      venda.set('codigo_cotacao', `LEGADO-${cliente.getString('codigo')}`)
      venda.set('data_cotacao', cliente.getString('created') || new Date().toISOString())
      venda.set('status', 'pedido_completo')
      venda.set('valor_cotado', cliente.getFloat('valor_ultima_compra') || 0)
      venda.set('peso_cotado_kg', cliente.getFloat('toneladas_historico') || 0)
      venda.set('preco_medio_kg', 0)
      venda.set('valor_pedido', 0); venda.set('peso_pedido_kg', 0); venda.set('valor_faturado', 0); venda.set('peso_faturado_kg', 0)
      venda.set('observacoes', 'Carga histórica automática. Origem: clientes/interacoes/planilha. Revisar quando houver mais de um pedido sem detalhamento individual.')
      app.save(venda); vendasCriadas++
    }
    const valor = numeros.length === 1 ? cliente.getFloat('valor_ultima_compra') || 0 : 0
    const peso = numeros.length === 1 ? cliente.getFloat('toneladas_historico') || 0 : 0
    for (const numero of numeros) {
      let existente = null
      try { existente = app.findFirstRecordByFilter('venda_pedidos', `numero_pedido = '${numero.replace(/'/g, "''")}'`) } catch (_) {}
      if (existente) continue
      const p = new Record(colPedidos)
      p.set('venda', venda.id); p.set('numero_pedido', numero); p.set('data_pedido', cliente.getString('ultimo_pedido_data') || cliente.getString('created') || new Date().toISOString()); p.set('status', cliente.getString('status_faturamento') === 'faturado' ? 'faturado' : 'aberto'); p.set('valor', valor); p.set('peso_kg', peso); p.set('preco_kg', peso > 0 ? valor / peso : 0); p.set('valor_faturado', cliente.getString('status_faturamento') === 'faturado' ? valor : 0); p.set('peso_faturado_kg', cliente.getString('status_faturamento') === 'faturado' ? peso : 0); p.set('observacoes', numeros.length > 1 ? 'Pedido histórico sem rateio individual de valor/volume.' : 'Pedido histórico importado automaticamente.'); app.save(p); pedidosCriados++
    }
    const pedidosVenda = app.findRecordsByFilter('venda_pedidos', `venda = '${venda.id}'`, 'created', 1000, 0)
    let total = 0; let pesoTotal = 0; let fat = 0; let pesoFat = 0
    for (const p of pedidosVenda) { total += p.getFloat('valor'); pesoTotal += p.getFloat('peso_kg'); fat += p.getFloat('valor_faturado'); pesoFat += p.getFloat('peso_faturado_kg') }
    venda.set('valor_pedido', total); venda.set('peso_pedido_kg', pesoTotal); venda.set('valor_faturado', fat); venda.set('peso_faturado_kg', pesoFat); venda.set('status', fat > 0 && fat >= total ? 'faturado' : fat > 0 ? 'faturamento_parcial' : 'pedido_completo'); app.save(venda)
  }
  console.log(`[0150] Backfill concluído: ${vendasCriadas} cotações e ${pedidosCriados} pedidos.`)
}, (app) => {})
