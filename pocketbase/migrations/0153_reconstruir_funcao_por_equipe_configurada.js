migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    const values = ['VARE', 'VAREXT', 'VARC', 'VCORP', 'ESPECIALISTA', 'VENDEDOR_EXTERNO', 'ATACADO']
    let field = users.fields.getByName('funcao')

    if (!field) {
      users.fields.add(new SelectField({ name: 'funcao', values, maxSelect: 1 }))
      app.save(users)
      field = users.fields.getByName('funcao')
    } else {
      const existing = Array.isArray(field.values) ? field.values : []
      field.values = values.concat(existing.filter((value) => !values.includes(value)))
      app.save(users)
    }

    const normalize = (value) =>
      String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, ' ')
        .trim()

    const chairs = [
      ['especialista', 'VARE'],
      ['vendedor_externo', 'VAREXT'],
      ['corporativo', 'VCORP'],
      ['construcao_civil', 'VARC'],
    ]
    const regioes = app.findRecordsByFilter('regioes', "ativo = true && nome != 'ATACADO'", 'ordem', 100, 0)
    const usuarios = app.findRecordsByFilter('users', "role = 'operador' || role = 'lider'", 'name', 1000, 0)
    let atualizados = 0

    for (const user of usuarios) {
      const nomeUsuario = normalize(user.getString('name'))
      if (!nomeUsuario) continue
      const funcoesConfiguradas = new Set()

      for (const regiao of regioes) {
        for (const [campo, funcao] of chairs) {
          const titular = normalize(regiao.getString(campo))
          if (titular && (titular === nomeUsuario || titular.includes(nomeUsuario) || nomeUsuario.includes(titular))) {
            funcoesConfiguradas.add(funcao)
          }
        }
      }

      // Só grava automaticamente quando a matriz aponta para uma única cadeira.
      if (funcoesConfiguradas.size !== 1) continue
      const funcaoConfigurada = Array.from(funcoesConfiguradas)[0]
      if (user.getString('funcao') !== funcaoConfigurada) {
        user.set('funcao', funcaoConfigurada)
        app.save(user)
        atualizados++
      }
    }

    console.log(`[0153] Campo funcao validado e ${atualizados} perfis alinhados à equipe configurada.`)
  },
  () => {
    // Mantém o campo e seus valores para não invalidar configurações de perfil já gravadas.
  },
)
