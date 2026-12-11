// Consulta protegida do pipeline comercial. O escopo é sempre decidido no servidor.
routerAdd('GET', '/backend/v1/vendas', (e) => {
  const auth = e.auth
  if (!auth || !auth.id) return e.json(401, { error: 'Autenticação obrigatória' })
  const role = auth.getString('role') || 'operador'
  let regioes = []
  try { regioes = auth.getStringSlice('regioes') || [] } catch (_) {}
  const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim()
  const regioesNorm = regioes.map(norm).filter(Boolean)
  const q = e.requestInfo().query || {}
  const status = String(q.status || '').trim()
  const pedido = String(q.pedido || '').trim()
  const dataInicial = String(q.data_inicial || '').trim()
  const dataFinal = String(q.data_final || '').trim()
  let vendas = []
  try { vendas = $app.findRecordsByFilter('vendas', status ? `status = '${status.replace(/'/g, "''")}'` : '1=1', '-updated', 500, 0) } catch (err) { return e.json(500, { error: err.message }) }
  const out = []
  for (const venda of vendas) {
    const cliente = $app.findRecordById('clientes', venda.getString('cliente'))
    if (!cliente) continue
    const responsavel = $app.findRecordById('users', venda.getString('responsavel'))
    const regiao = norm(cliente.getString('regiao'))
    const responsavelId = venda.getString('responsavel')
    const permitido = role === 'admin' || role === 'supervisor' ||
      ((role === 'lider' || role === 'operador') && responsavelId === auth.id) ||
      (role === 'lider' && regioesNorm.includes(regiao))
    if (!permitido) continue
    let pedidos = []
    try { pedidos = $app.findRecordsByFilter('venda_pedidos', `venda = '${venda.id}'`, 'created', 100, 0) } catch (_) {}
    const pedidoRows = []
    for (const p of pedidos) {
      if (pedido && p.getString('numero_pedido').indexOf(pedido) < 0) continue
      let faturamentos = []
      try { faturamentos = $app.findRecordsByFilter('venda_faturamentos', `pedido = '${p.id}'`, 'data_faturamento', 100, 0) } catch (_) {}
      pedidoRows.push({ id: p.id, venda: venda.id, numero_pedido: p.getString('numero_pedido'), data_pedido: p.getString('data_pedido'), status: p.getString('status'), valor: p.getFloat('valor'), peso_kg: p.getFloat('peso_kg'), valor_faturado: p.getFloat('valor_faturado'), peso_faturado_kg: p.getFloat('peso_faturado_kg'), faturamentos: faturamentos.map((f) => ({ id: f.id, pedido: p.id, numero_nf: f.getString('numero_nf'), data_faturamento: f.getString('data_faturamento'), valor: f.getFloat('valor'), peso_kg: f.getFloat('peso_kg'), origem: f.getString('origem') })) })
    }
    if (pedido && pedidoRows.length === 0) continue
    const dataVenda = venda.getString('data_cotacao').slice(0, 10)
    const datasPedidos = pedidoRows.flatMap((p) => [String(p.data_pedido || '').slice(0, 10), ...(p.faturamentos || []).map((f) => String(f.data_faturamento || '').slice(0, 10))]).filter(Boolean)
    const datas = [dataVenda, ...datasPedidos].filter(Boolean)
    if (dataInicial && !datas.some((d) => d >= dataInicial && (!dataFinal || d <= dataFinal))) continue
    if (!dataInicial && dataFinal && !datas.some((d) => d <= dataFinal)) continue
    out.push({ id: venda.id, cliente: venda.getString('cliente'), responsavel: responsavelId, codigo_cotacao: venda.getString('codigo_cotacao'), data_cotacao: venda.getString('data_cotacao'), status: venda.getString('status'), valor_cotado: venda.getFloat('valor_cotado'), peso_cotado_kg: venda.getFloat('peso_cotado_kg'), valor_pedido: venda.getFloat('valor_pedido'), peso_pedido_kg: venda.getFloat('peso_pedido_kg'), valor_faturado: venda.getFloat('valor_faturado'), peso_faturado_kg: venda.getFloat('peso_faturado_kg'), cliente_nome: cliente.getString('nome'), cliente_codigo: cliente.getString('codigo'), vendedor: cliente.getString('vendedor'), regiao: cliente.getString('regiao'), responsavel_nome: responsavel ? responsavel.getString('name') : '', pedidos: pedidoRows, created: venda.getString('created'), updated: venda.getString('updated') })
  }
  return e.json(200, { items: out, total: out.length })
}, $apis.requireAuth())

routerAdd('POST', '/backend/v1/vendas', (e) => {
  const auth = e.auth
  if (!auth || !auth.id) return e.json(401, { error: 'Autenticação obrigatória' })
  let body = {}
  try { body = e.requestInfo().body || {} } catch (_) {}
  const clienteId = String(body.cliente_id || '').trim()
  const cotacao = body.cotacao || {}
  const pedidos = Array.isArray(body.pedidos) ? body.pedidos : []
  if (!clienteId) return e.json(400, { error: 'Cliente é obrigatório' })
  const cliente = $app.findRecordById('clientes', clienteId)
  if (!cliente) return e.json(404, { error: 'Cliente não encontrado' })
  const colVenda = $app.findCollectionByNameOrId('vendas')
  const colPedido = $app.findCollectionByNameOrId('venda_pedidos')
  const venda = new Record(colVenda)
  venda.set('cliente', clienteId); venda.set('responsavel', auth.id)
  venda.set('codigo_cotacao', String(cotacao.codigo || '').trim())
  venda.set('data_cotacao', cotacao.data || new Date().toISOString())
  venda.set('status', pedidos.length ? 'pedido_completo' : 'cotacao')
  venda.set('valor_cotado', Number(cotacao.valor || 0)); venda.set('peso_cotado_kg', Number(cotacao.peso_kg || 0)); venda.set('preco_medio_kg', Number(cotacao.preco_kg || 0))
  venda.set('valor_pedido', 0); venda.set('peso_pedido_kg', 0); venda.set('valor_faturado', 0); venda.set('peso_faturado_kg', 0)
  $app.save(venda)
  for (const item of pedidos) {
    const numero = String(item.numero || '').trim()
    if (!numero) continue
    const p = new Record(colPedido)
    p.set('venda', venda.id); p.set('numero_pedido', numero); p.set('data_pedido', item.data || new Date().toISOString()); p.set('status', 'aberto')
    p.set('valor', Number(item.valor || 0)); p.set('peso_kg', Number(item.peso_kg || 0)); p.set('preco_kg', Number(item.preco_kg || 0)); p.set('valor_faturado', 0); p.set('peso_faturado_kg', 0); p.set('previsao_entrega', item.previsao || ''); p.set('observacoes', String(item.observacoes || ''))
    $app.save(p)
    venda.set('valor_pedido', venda.getFloat('valor_pedido') + p.getFloat('valor')); venda.set('peso_pedido_kg', venda.getFloat('peso_pedido_kg') + p.getFloat('peso_kg'))
  }
  $app.save(venda)
  return e.json(201, { ok: true, venda_id: venda.id })
}, $apis.requireAuth())

routerAdd('POST', '/backend/v1/vendas/:id/pedidos', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { error: 'Autenticação obrigatória' })
  const venda = $app.findRecordById('vendas', e.request.pathValue('id'))
  if (!venda) return e.json(404, { error: 'Cotação não encontrada' })
  const body = e.requestInfo().body || {}
  const numero = String(body.numero || '').trim()
  if (!numero) return e.json(400, { error: 'Número do pedido é obrigatório' })
  const col = $app.findCollectionByNameOrId('venda_pedidos'); const p = new Record(col)
  p.set('venda', venda.id); p.set('numero_pedido', numero); p.set('data_pedido', body.data || new Date().toISOString()); p.set('status', 'aberto'); p.set('valor', Number(body.valor || 0)); p.set('peso_kg', Number(body.peso_kg || 0)); p.set('preco_kg', Number(body.preco_kg || 0)); p.set('valor_faturado', 0); p.set('peso_faturado_kg', 0); p.set('observacoes', String(body.observacoes || '')); $app.save(p)
  venda.set('status', 'pedido_completo'); venda.set('valor_pedido', venda.getFloat('valor_pedido') + p.getFloat('valor')); venda.set('peso_pedido_kg', venda.getFloat('peso_pedido_kg') + p.getFloat('peso_kg')); $app.save(venda)
  return e.json(201, { ok: true, pedido_id: p.id })
}, $apis.requireAuth())

routerAdd('POST', '/backend/v1/venda-pedidos/:id/faturamentos', (e) => {
  if (!e.auth || !e.auth.id) return e.json(401, { error: 'Autenticação obrigatória' })
  const pedido = $app.findRecordById('venda_pedidos', e.request.pathValue('id'))
  if (!pedido) return e.json(404, { error: 'Pedido não encontrado' })
  const body = e.requestInfo().body || {}; const valor = Number(body.valor || 0); const peso = Number(body.peso_kg || 0); const nf = String(body.numero_nf || '').trim()
  if (!nf) return e.json(400, { error: 'Número da NF é obrigatório' })
  let faturamentoId
  $app.runInTransaction((tx) => {
  const pedido = tx.findRecordById('venda_pedidos', e.request.pathValue('id'))
  const venda = tx.findRecordById('vendas', pedido.getString('venda'))
  const fat = new Record(tx.findCollectionByNameOrId('venda_faturamentos')); fat.set('pedido', pedido.id); fat.set('numero_nf', nf); fat.set('data_faturamento', body.data || new Date().toISOString()); fat.set('valor', valor); fat.set('peso_kg', peso); fat.set('origem', 'manual'); tx.save(fat)
  pedido.set('valor_faturado', pedido.getFloat('valor_faturado') + valor); pedido.set('peso_faturado_kg', pedido.getFloat('peso_faturado_kg') + peso); pedido.set('status', pedido.getFloat('valor_faturado') >= pedido.getFloat('valor') && pedido.getFloat('valor') > 0 ? 'faturado' : 'parcialmente_faturado'); tx.save(pedido)
  venda.set('valor_faturado', venda.getFloat('valor_faturado') + valor)
  venda.set('peso_faturado_kg', venda.getFloat('peso_faturado_kg') + peso)
  venda.set('status', venda.getFloat('valor_pedido') > 0 && venda.getFloat('valor_faturado') >= venda.getFloat('valor_pedido') ? 'faturado' : 'faturamento_parcial')
  tx.save(venda)
  faturamentoId = fat.id
  })
  return e.json(201, { ok: true, faturamento_id: faturamentoId })
}, $apis.requireAuth())
