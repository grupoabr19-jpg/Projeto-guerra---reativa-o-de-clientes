migrate((app) => {
  const clientes = app.findRecordsByFilter('clientes', "numero_nf_fatura != '' || data_faturamento != ''", 'created', 100000, 0)
  const colFat = app.findCollectionByNameOrId('venda_faturamentos')
  let total = 0
  for (const cliente of clientes) {
    const nf = cliente.getString('numero_nf_fatura').trim()
    const data = cliente.getString('data_faturamento') || cliente.getString('ultimo_faturamento_data')
    const valor = cliente.getFloat('valor_faturado') || cliente.getFloat('valor_ultima_compra') || 0
    const pedidoNum = cliente.getString('pedido_reativacao') || cliente.getString('ultimo_pedido_numero')
    if (!nf || !pedidoNum) continue
    let pedido = null
    try { pedido = app.findFirstRecordByFilter('venda_pedidos', `numero_pedido = '${pedidoNum.replace(/'/g, "''")}'`) } catch (_) {}
    if (!pedido) continue
    let exists = null
    try { exists = app.findFirstRecordByFilter('venda_faturamentos', `numero_nf = '${nf.replace(/'/g, "''")}'`) } catch (_) {}
    if (exists) continue
    const fat = new Record(colFat)
    fat.set('pedido', pedido.id); fat.set('numero_nf', nf); fat.set('data_faturamento', data || new Date().toISOString()); fat.set('valor', valor); fat.set('peso_kg', cliente.getFloat('peso_nf_tonelagem') > 0 ? cliente.getFloat('peso_nf_tonelagem') * 1000 : cliente.getFloat('toneladas_historico') || 0); fat.set('origem', 'legado_clientes'); app.save(fat); total++
  }
  console.log(`[0151] Faturamentos históricos vinculados: ${total}`)
}, (app) => {})
