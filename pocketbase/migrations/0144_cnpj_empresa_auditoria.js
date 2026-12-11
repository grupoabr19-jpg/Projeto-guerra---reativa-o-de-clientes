migrate((app) => {
  const clientes = app.findCollectionByNameOrId('clientes')
  const addText = (name) => {
    if (!clientes.fields.getByName(name)) clientes.fields.add(new TextField({ name, required: false }))
  }
  addText('tipo_cadastro')
  addText('cnpj_status')
  addText('cnpj_informado_por')
  addText('cnpj_informado_em')
  app.save(clientes)
}, (app) => {
  const clientes = app.findCollectionByNameOrId('clientes')
  for (const name of ['tipo_cadastro', 'cnpj_status', 'cnpj_informado_por', 'cnpj_informado_em']) {
    try { clientes.fields.removeByName(name) } catch (_) {}
  }
  app.save(clientes)
})
