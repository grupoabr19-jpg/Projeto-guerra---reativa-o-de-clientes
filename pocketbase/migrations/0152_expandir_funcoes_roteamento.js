migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    const field = users.fields.getByName('funcao')
    if (!field) return

    const existing = Array.isArray(field.values) ? field.values : []
    const required = ['VARE', 'VAREXT', 'VARC', 'VCORP', 'ESPECIALISTA', 'VENDEDOR_EXTERNO', 'ATACADO']
    field.values = required.concat(existing.filter((value) => !required.includes(value)))
    app.save(users)
  },
  () => {
    // Preserve funções de perfil já gravadas mesmo em uma reversão da migração.
  },
)
