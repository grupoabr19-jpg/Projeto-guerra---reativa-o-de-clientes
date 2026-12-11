migrate(
  (app) => {
    const users = app.findRecordsByFilter('users', "role = 'operador' || role = 'lider'", 'name', 1000, 0)
    let atualizados = 0

    for (const user of users) {
      const regioes = user.getStringSlice('regioes') || []
      if (regioes.some((regiao) => String(regiao || '').trim().toUpperCase() === 'ATACADO')) {
        if (user.getString('funcao') !== 'ATACADO') {
          user.set('funcao', 'ATACADO')
          app.save(user)
          atualizados++
        }
      }
    }

    console.log(`[0155] ${atualizados} perfis do Atacado marcados com a função ATACADO.`)
  },
  () => {
    // Não remove a função dos perfis: as regiões do Atacado continuam configuradas.
  },
)
