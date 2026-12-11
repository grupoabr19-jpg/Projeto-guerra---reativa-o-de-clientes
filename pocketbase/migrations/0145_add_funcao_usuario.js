migrate((app) => {
  const users = app.findCollectionByNameOrId('users')
  if (!users.fields.getByName('funcao')) {
    users.fields.add(new SelectField({
      name: 'funcao',
      values: ['VARE', 'VCORP', 'ESPECIALISTA', 'VENDEDOR_EXTERNO', 'ATACADO'],
      maxSelect: 1,
    }))
    app.save(users)
  }
}, (app) => {
  const users = app.findCollectionByNameOrId('users')
  const field = users.fields.getByName('funcao')
  if (field) {
    users.fields.removeById(field.id)
    app.save(users)
  }
})
