migrate(
  (app) => {
    const normalize = (value) =>
      String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, ' ')
        .trim()

    const regioes = app.findRecordsByFilter('regioes', "ativo = true && nome != 'ATACADO'", 'ordem', 100, 0)
    const usuarios = app.findRecordsByFilter('users', "role = 'operador' || role = 'lider'", 'name', 1000, 0)
    const cadeiras = [
      ['especialista', 'VARE'],
      ['vendedor_externo', 'VAREXT'],
      ['corporativo', 'VCORP'],
      ['construcao_civil', 'VARC'],
    ]
    let atualizados = 0

    for (const user of usuarios) {
      if (user.getString('funcao')) continue

      let rotas = user.get('regioes')
      if (!Array.isArray(rotas)) {
        try { rotas = JSON.parse(user.getString('regioes') || '[]') } catch (_) { rotas = [] }
      }
      if (Array.isArray(rotas) && rotas.some((rota) => normalize(rota) === 'ATACADO')) {
        user.set('funcao', 'ATACADO')
        app.save(user)
        atualizados++
        continue
      }

      const primeiroNome = normalize(user.getString('name')).split(' ')[0]
      if (!primeiroNome) continue
      const funcoesPossiveis = new Set()
      for (const regiao of regioes) {
        for (const [campo, funcao] of cadeiras) {
          const primeiroNomeConfigurado = normalize(regiao.getString(campo)).split(' ')[0]
          if (primeiroNomeConfigurado && primeiroNomeConfigurado === primeiroNome) {
            funcoesPossiveis.add(funcao)
          }
        }
      }

      // Usa o primeiro nome somente se a matriz apontar para uma função única.
      if (funcoesPossiveis.size === 1) {
        user.set('funcao', Array.from(funcoesPossiveis)[0])
        app.save(user)
        atualizados++
      }
    }

    console.log(`[0154] ${atualizados} perfis sem função foram completados pela rota configurada.`)
  },
  () => {
    // Mantém os valores gravados para preservar a configuração das contas.
  },
)
