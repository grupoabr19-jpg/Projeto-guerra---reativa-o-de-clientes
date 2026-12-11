migrate((app) => {
  const collection = app.findCollectionByNameOrId('regioes')

  collection.fields.add(new TextField({ name: 'atacado_lider' }))
  collection.fields.add(new JSONField({ name: 'atacado_agentes' }))
  collection.fields.add(new JSONField({ name: 'atacado_ddds' }))
  collection.fields.add(new JSONField({ name: 'atacado_equipes' }))

  app.save(collection)

  const atacado = app.findFirstRecordByFilter('regioes', "nome = 'ATACADO'")
  if (atacado && (!atacado.get('atacado_equipes') || !Array.isArray(atacado.get('atacado_equipes')) || atacado.get('atacado_equipes').length === 0)) {
    atacado.set('atacado_equipes', [
      { nome: 'SÃO PAULO CAPITAL E VALE', gerente: 'LARISSA TERRA', tipo_vendedor: 'REPRESENTANTE', vendedores: [], ddds: ['11', '12', '13'], estados: ['SP'], cidades: ['SÃO PAULO', 'GUARULHOS', 'SÃO BERNARDO DO CAMPO', 'SANTO ANDRÉ', 'OSASCO', 'JUNDIAÍ', 'MOGI DAS CRUZES', 'BARUERI', 'ATIBAIA', 'BRAGANÇA PAULISTA', 'SÃO JOSÉ DOS CAMPOS', 'TAUBATÉ', 'JACAREÍ', 'PINDAMONHANGABA', 'GUARATINGUETÁ', 'CAÇAPAVA', 'LORENA', 'CARAGUATATUBA', 'UBATUBA', 'SANTOS', 'SÃO VICENTE', 'PRAIA GRANDE', 'GUARUJÁ', 'CUBATÃO', 'ITANHAÉM', 'PERUÍBE', 'REGISTRO', 'BERTIOGA'], ativo: true },
      { nome: 'SOROCABA E CAMPINAS', gerente: 'JULIO MELO', tipo_vendedor: 'REPRESENTANTE', vendedores: [], ddds: ['15', '19'], estados: ['SP'], cidades: ['SOROCABA', 'ITAPETININGA', 'TATUÍ', 'ITAPEVA', 'VOTORANTIM', 'BOITUVA', 'ARAÇOIABA DA SERRA', 'SÃO MIGUEL ARCANJO', 'CAMPINAS', 'PIRACICABA', 'LIMEIRA', 'AMERICANA', 'INDAIATUBA', 'SUMARÉ', 'RIO CLARO', 'MOGI GUAÇU', 'MOGI MIRIM', 'SÃO JOÃO DA BOA VISTA'], ativo: true },
      { nome: 'INTERIOR OESTE E NOROESTE', gerente: 'WILSON NETO', tipo_vendedor: 'REPRESENTANTE', vendedores: [], ddds: ['14', '16', '17', '18'], estados: ['SP'], cidades: ['BAURU', 'MARÍLIA', 'JAÚ', 'BOTUCATU', 'OURINHOS', 'AVARÉ', 'LINS', 'LENÇÓIS PAULISTA', 'RIBEIRÃO PRETO', 'FRANCA', 'SÃO CARLOS', 'ARARAQUARA', 'SERTÃOZINHO', 'JABOTICABAL', 'MATÃO', 'BATATAIS', 'SÃO JOSÉ DO RIO PRETO', 'BARRETOS', 'CATANDUVA', 'BEBEDOURO', 'FERNANDÓPOLIS', 'VOTUPORANGA', 'OLÍMPIA', 'MIRASSOL', 'PRESIDENTE PRUDENTE', 'ARAÇATUBA', 'BIRIGUI', 'ASSIS', 'ANDRADINA', 'ADAMANTINA', 'DRACENA', 'PENÁPOLIS'], ativo: true },
      { nome: 'MINAS GERAIS FORA DO VAREJO', gerente: '', tipo_vendedor: 'INTERNO', vendedores: [], ddds: [], estados: ['MG'], cidades: [], ativo: true },
      { nome: 'RIO DE JANEIRO', gerente: '', tipo_vendedor: 'INTERNO', vendedores: [], ddds: [], estados: ['RJ'], cidades: [], ativo: true },
      { nome: 'ESPÍRITO SANTO', gerente: '', tipo_vendedor: 'INTERNO', vendedores: [], ddds: [], estados: ['ES'], cidades: [], ativo: true },
      { nome: 'REGIÃO SUL', gerente: '', tipo_vendedor: 'INTERNO', vendedores: [], ddds: [], estados: ['PR', 'SC', 'RS'], cidades: [], ativo: true },
    ])
    app.save(atacado)
  }
}, (app) => {
  const collection = app.findCollectionByNameOrId('regioes')
  for (const name of ['atacado_lider', 'atacado_agentes', 'atacado_ddds', 'atacado_equipes']) {
    try { collection.fields.removeByName(name) } catch (_) {}
  }
  app.save(collection)
})
