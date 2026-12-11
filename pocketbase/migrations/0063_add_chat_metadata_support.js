migrate(
  (app) => {
    const convCol = app.findCollectionByNameOrId('chat_conversas')
    const tipoField = convCol.fields.getByName('tipo')
    if (tipoField) {
      tipoField.values = ['geral', 'canal_rota', 'dm']
    }

    const camposExtrasConv = [
      { name: 'cliente_id', type: 'text', max: 80 },
      { name: 'responsavel_id', type: 'text', max: 80 },
    ]

    for (let i = 0; i < camposExtrasConv.length; i++) {
      const c = camposExtrasConv[i]
      if (!convCol.fields.getByName(c.name)) {
        convCol.fields.add(
          new TextField({
            name: c.name,
            max: c.max,
          }),
        )
      }
    }

    app.save(convCol)

    // Atualizar campos de mensagens de chat
    const msgCol = app.findCollectionByNameOrId('chat_mensagens')
    const camposExtrasMsg = [
      { name: 'direcao', type: 'text', max: 20 }, // 'entrada', 'saida'
    ]

    for (let i = 0; i < camposExtrasMsg.length; i++) {
      const c = camposExtrasMsg[i]
      if (!msgCol.fields.getByName(c.name)) {
        msgCol.fields.add(
          new TextField({
            name: c.name,
            max: c.max,
          }),
        )
      }
    }

    app.save(msgCol)

    console.log('[0063] Migração de suporte a metadados do chat executada com sucesso.')
  },
  (app) => {
    // Reversão básica sem perda de integridade
    try {
      const convCol = app.findCollectionByNameOrId('chat_conversas')
      const tipoField = convCol.fields.getByName('tipo')
      if (tipoField) {
        tipoField.values = ['geral', 'canal_rota', 'dm']
      }
      app.save(convCol)
    } catch (_) {}
  },
)
