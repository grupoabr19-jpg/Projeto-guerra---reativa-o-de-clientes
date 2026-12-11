// pocketbase/hooks/queue_reserve.js
// MOTOR DE FILA / ROTEAMENTO v3 EM CASCATA DE 3 FILTROS
// Regra do Usuário (Roteamento v3):
//
// 1) FILTRO 1 — NOME DO VENDEDOR (primario_nominal):
//    Cliente cai para o vendedor gravado no cadastro, SE esse vendedor tiver conta ativa
//    no sistema E ainda estiver ocupando a cadeira dele na rota (mesma região, mesmo tipo/especialidade).
//    Ex.: cliente "VARE - CAMILA GUIMENTI" em Poços de Caldas → cai para Camila Guimenti.
//
// 2) FILTRO 2 — TIPO DE VENDEDOR (secundario_tipo):
//    Se o vendedor do cadastro NÃO puder ser atendido pelo Filtro 1 (saiu da empresa, conta inativa,
//    sem conta no sistema, OU ainda ativo mas que TROCOU de rota ou de especialidade — ou seja, não ocupa
//    mais a cadeira daquela região/tipo), o cliente é roteado pela CADEIRA: tipo do cliente determina qual
//    cadeira da rota recebe. VCORP → Corporativo, VARC → Construção Civil,
//    VAREXT → Vendedor Externo e VARE/ESPECIALISTA → Especialista.
//
// 3) FILTRO 3 — REGIÃO (terciario_regiao):
//    A cidade do cadastro aponta a rota (via coleção `cidades_rotas`, já semeada e reconciliada);
//    dentro da rota, entrega ao TITULAR ATUAL da cadeira definida no Filtro 2.
//    O titular é resolvido exclusivamente na configuração da própria rota. Se não houver perfil
//    operacional ativo para a cadeira configurada, o cliente fica sem destino em vez de cruzar função.
//
// PRESERVADOS INTEGRALMENTE:
// - BLINDAGEM DE ATACADO da v0.0.152: exclusão SQL de região ATACADO nos filtros de varejo,
//   função isClienteAtacado em memória e trava pré-salvamento.
// - Repescagem com blindagem de atacado no SQL e catch logando mensagem real sem fingir carteira esgotada.
// - Atacado por DDD: Larissa Terra (11,12,13), Julio Melo (15,19), Wilson Neto (14,16,17,18).
// - Prioridade 60–89 dias primeiro, 90+ depois.
// - Locks de 30 minutos e expurgo automático.
// - Rota especial Repescagem (90+ dias, todas as regiões, exceto já contatados pelo vendedor original).
// - Base Cliente Final e Atacado Fora do Mapa segregados fora da fila.
// - Rastreabilidade em eventos_log com filtro_origem: primario_nominal, secundario_tipo, terciario_regiao, atacado_ddd, repescagem.
//
// No Goja runtime do PocketBase, callbacks rodam em VM pool isolada.
// TODAS as funções auxiliares são declaradas inline dentro do corpo do callback.

routerAdd(
  'POST',
  '/backend/v1/queue/reserve-next',
  (e) => {
    function normalizarTextoNFD(str) {
      return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim()
    }

    // Mantém a mesma chave de rota entre configuração, produção e cadastro.
    // A base histórica usa aliases como "POCOS CALDAS" e "MICRO-REGIAO".
    function normalizarRotaCanonica(str) {
      const n = normalizarTextoNFD(str).replace(/[_.]+/g, ' ').replace(/\s+/g, ' ')
      if (!n) return ''
      if (n === 'BRAGANCA' || n === 'BRAGANCA PAULISTA' || n.includes('BRAGANCA')) return 'BRAGANCA'
      if (n === 'CAMBUI' || n === 'MICRO REGIAO' || n === 'MICROREGIAO' || n.includes('CAMBUI')) return 'CAMBUI'
      if (n === 'POCOS' || n === 'POCOS CALDAS' || n === 'POCOS DE CALDAS' || n.includes('POCOS')) return 'POCOS DE CALDAS'
      return n
    }

    function limparPrefixoVendedor(vendedorStr) {
      let v = normalizarTextoNFD(vendedorStr)
      const prefixos = [
        'VARE - ',
        'VCORP - ',
        'VAREXT - ',
        'ATR - ',
        'VARC - ',
        'ADMV - ',
        'ATF - ',
        'ESPECIALISTE - ',
        'ESPECIALISTA - ',
        'EXT - ',
        'INT - ',
        'REP - ',
        'VARE-',
        'VCORP-',
        'VAREXT-',
        'ATR-',
        'VARC-',
        'ADMV-',
        'ATF-',
        'EXT-',
        'INT-',
        'REP-',
      ]
      for (let i = 0; i < prefixos.length; i++) {
        const p = normalizarTextoNFD(prefixos[i])
        if (v.startsWith(p)) {
          v = v.slice(p.length).trim()
          break
        }
      }
      const rotasSufixo = [
        ' - BRAGANCA',
        ' - BRAGANCA PAULISTA',
        ' - JUNDIAI',
        ' - VARGINHA',
        ' - POUSO ALEGRE',
        ' - POCOS DE CALDAS',
        ' - POCOS CALDAS',
        ' - ITAJUBA',
        ' - EXTREMA',
        ' - CAMBUI',
        ' - ATACADO',
      ]
      for (let j = 0; j < rotasSufixo.length; j++) {
        const s = normalizarTextoNFD(rotasSufixo[j])
        if (v.endsWith(s)) {
          v = v.slice(0, v.length - s.length).trim()
          break
        }
      }
      return v
    }

    function obterVariantesVendedor(nomeOuToken) {
      const norm = normalizarTextoNFD(nomeOuToken)
      const variantes = new Set()
      if (!norm) return []

      variantes.add(norm)

      if (norm.includes('ALESSANDRO') || norm.includes('JAPA')) {
        variantes.add('ALESSANDRO')
        variantes.add('JAPA')
        variantes.add('ALESSANDRO FARIAS')
      }
      if (norm.includes('JESSICA') || norm.includes('JESSIKA')) {
        variantes.add('JESSICA')
        variantes.add('JESSIKA')
        variantes.add('JESSICA.S')
        variantes.add('JESSICA SANTOS')
      }
      if (norm.includes('JOSE FELIPE') || norm.includes('FELIPE') || norm.includes('JOSE REIS')) {
        variantes.add('JOSE FELIPE')
        variantes.add('FELIPE')
        variantes.add('JOSE')
        variantes.add('JOSE REIS')
      }
      if (
        norm.includes('ARIANE') ||
        norm.includes('CONSTRUCAO CIVIL') ||
        norm.includes('CONSTRUCAO')
      ) {
        variantes.add('ARIANE')
        variantes.add('ARIANE SOUZA')
        variantes.add('CONSTRUCAO CIVIL')
        variantes.add('CONSTRUCAO')
      }
      if (norm.includes('JOSIANE') || norm.includes('FRAZAO')) {
        variantes.add('JOSIANE')
        variantes.add('JOSIANE LIMA')
        variantes.add('JOSIANE FRAZAO')
        variantes.add('FRAZAO')
      }
      if (norm.includes('CAMILA') || norm.includes('GUIMENTI')) {
        variantes.add('CAMILA')
        variantes.add('CAMILA GUIMENTI')
        variantes.add('GUIMENTI')
      }
      if (norm.includes('LEIZ')) {
        variantes.add('LEIZ')
        variantes.add('LEIZ TORSO')
      }
      if (norm.includes('HELOA') || norm.includes('HELOA LEITE')) {
        variantes.add('HELOA')
        variantes.add('HELOA LEITE')
      }
      if (norm.includes('INAYARA')) {
        variantes.add('INAYARA')
        variantes.add('INAYARA CUNHA')
      }
      if (norm.includes('DYOVANA')) {
        variantes.add('DYOVANA')
        variantes.add('DYOVANA SILVA')
      }
      if (norm.includes('BRUNA')) {
        variantes.add('BRUNA')
        variantes.add('BRUNA PEREIRA')
      }
      if (norm.includes('THAIS')) {
        variantes.add('THAIS')
        variantes.add('THAIS OLIVEIRA')
      }
      if (norm.includes('PETERSON')) {
        variantes.add('PETERSON')
        variantes.add('PETERSON SEIXAS')
      }
      if (norm.includes('VITORIA')) {
        variantes.add('VITORIA')
        variantes.add('VITORIA TAVARES')
      }
      if (norm.includes('RAFAELA') || norm.includes('RAFAELA RESENDE')) {
        variantes.add('RAFAELA')
        variantes.add('RAFAELA RESENDE')
      }
      if (norm.includes('PAOLA')) {
        variantes.add('PAOLA')
        variantes.add('PAOLA SANTOS')
      }
      if (norm.includes('MILENA')) {
        variantes.add('MILENA')
        variantes.add('MILENA VAZ')
      }
      if (norm.includes('GABRIELA')) {
        variantes.add('GABRIELA')
        variantes.add('GABRIELA CUNHA')
      }
      if (norm.includes('JENNIFER')) {
        variantes.add('JENNIFER')
        variantes.add('JENNIFER SILVA')
      }
      if (norm.includes('TAINARA')) {
        variantes.add('TAINARA')
        variantes.add('TAINARA MATILDE')
      }
      if (norm.includes('GUSTAVO')) {
        variantes.add('GUSTAVO')
        variantes.add('GUSTAVO ARAUJO')
      }
      if (norm.includes('EDMILA')) {
        variantes.add('EDMILA')
        variantes.add('EDMILA MELO')
      }
      if (norm.includes('JULIANO')) {
        variantes.add('JULIANO')
        variantes.add('JULIANO PEREIRA')
      }
      if (
        norm.includes('MATHEUS TEIXEIRA') ||
        (norm.includes('MATHEUS') && !norm.includes('OUTRO'))
      ) {
        variantes.add('MATHEUS')
        variantes.add('MATHEUS TEIXEIRA')
      }

      const stopWords = ['DOS', 'DAS', 'DE', 'DA', 'DO', 'E', 'LTDA', 'ME', 'EPP']
      const partes = norm.split(/[\s,()/-]+/).filter((p) => p.length >= 3 && !stopWords.includes(p))
      for (let i = 0; i < partes.length; i++) {
        variantes.add(partes[i])
      }

      return Array.from(variantes)
    }

    function nomesSaoCompativeis(nomeA, nomeB) {
      if (!nomeA || !nomeB) return false
      const aNorm = normalizarTextoNFD(nomeA)
      const bNorm = normalizarTextoNFD(nomeB)
      if (!aNorm || !bNorm) return false

      if (aNorm === bNorm || aNorm.includes(bNorm) || bNorm.includes(aNorm)) {
        return true
      }

      const aEhJosiane = aNorm.includes('JOSIANE') || aNorm.includes('FRAZAO')
      const bEhJosiane = bNorm.includes('JOSIANE') || bNorm.includes('FRAZAO')
      if (aEhJosiane && bEhJosiane) {
        return true
      }

      const aEhJessica = aNorm.includes('JESSICA') || aNorm.includes('JESSIKA')
      const bEhJessica = bNorm.includes('JESSICA') || bNorm.includes('JESSIKA')
      if (aEhJessica && bEhJessica) {
        return true
      }

      const aEhJapa = aNorm.includes('ALESSANDRO') || aNorm.includes('JAPA')
      const bEhJapa = bNorm.includes('ALESSANDRO') || bNorm.includes('JAPA')
      if (aEhJapa && bEhJapa) {
        return true
      }

      const aEhFelipe = aNorm.includes('JOSE FELIPE') || aNorm.includes('FELIPE')
      const bEhFelipe = bNorm.includes('JOSE FELIPE') || bNorm.includes('FELIPE')
      if (aEhFelipe && bEhFelipe) {
        return true
      }

      const stopWords = ['DOS', 'DAS', 'DE', 'DA', 'DO']
      const aTokens = aNorm
        .split(/[\s,()/-]+/)
        .filter((p) => p.length >= 3 && !stopWords.includes(p))
      const bTokens = bNorm
        .split(/[\s,()/-]+/)
        .filter((p) => p.length >= 3 && !stopWords.includes(p))

      if (aTokens.length > 0 && bTokens.length > 0) {
        const aPrimeiro = aTokens[0]
        const bPrimeiro = bTokens[0]
        if (aPrimeiro === bPrimeiro && aPrimeiro.length >= 4) {
          return true
        }
      }

      const aVars = obterVariantesVendedor(aNorm)
      for (let i = 0; i < aVars.length; i++) {
        const v = aVars[i]
        if (v.length >= 4 && (bNorm.includes(v) || bTokens.includes(v))) {
          return true
        }
      }

      return false
    }

    function matchesCarteiraVendedorTolerante(clienteRec, userName) {
      if (!userName) return true
      const vRaw = clienteRec.getString('vendedor') || ''
      const tipoVendRaw = clienteRec.getString('tipo_vendedor') || ''
      if (!vRaw && !tipoVendRaw) return false

      const vLimpo = limparPrefixoVendedor(vRaw)
      const userNorm = normalizarTextoNFD(userName)

      return nomesSaoCompativeis(vLimpo, userNorm)
    }

    function buildVendedorSqlTerms(userName) {
      const variantes = obterVariantesVendedor(userName)
      const tokens = []
      for (let i = 0; i < variantes.length; i++) {
        const v = variantes[i]
        if (v.length >= 3 && v !== 'DOS' && v !== 'DAS' && v !== 'SILVA') {
          tokens.push(v)
        }
      }
      return tokens
    }

    function extrairDddCliente(clienteRec) {
      if (!clienteRec) return ''
      const dddGravado = clienteRec.getString('ddd_telefone')
      if (dddGravado && dddGravado.length >= 2) return dddGravado.slice(0, 2)
      const telRaw = (
        clienteRec.getString('telefone') ||
        clienteRec.getString('whatsapp') ||
        ''
      ).replace(/\D/g, '')
      if (!telRaw) return ''
      let s = telRaw
      if (s.startsWith('0')) s = s.slice(1)
      if (s.startsWith('55') && s.length >= 12) s = s.slice(2)
      return s.slice(0, 2)
    }

    function isClienteAtacado(clienteRec) {
      if (!clienteRec) return false
      const regiao = normalizarTextoNFD(clienteRec.getString('regiao'))
      if (regiao === 'ATACADO' || regiao.includes('ATACADO')) {
        return true
      }
      const vendRaw = normalizarTextoNFD(clienteRec.getString('vendedor'))
      const tipoVend = normalizarTextoNFD(clienteRec.getString('tipo_vendedor'))
      const canalRaw = normalizarTextoNFD(clienteRec.getString('canal'))
      if (
        vendRaw.startsWith('ATR -') ||
        vendRaw.startsWith('ATR-') ||
        vendRaw.startsWith('ATACADO -') ||
        vendRaw.startsWith('ATACADO-') ||
        vendRaw.includes('ATACADO') ||
        tipoVend === 'ATACADO' ||
        tipoVend.includes('ATACADO') ||
        canalRaw === 'ATACADO' ||
        canalRaw.includes('ATACADO')
      ) {
        return true
      }
      const ddd = extrairDddCliente(clienteRec)
      const dddsAtacado = ['11', '12', '13', '14', '15', '16', '17', '18', '19']
      if (
        dddsAtacado.includes(ddd) &&
        (canalRaw === 'ATACADO' ||
          tipoVend === 'ATACADO' ||
          vendRaw.startsWith('ATR') ||
          vendRaw.includes('ATACADO'))
      ) {
        return true
      }
      return false
    }

    function extrairCidadeCliente(clienteRec) {
      if (!clienteRec) return ''
      const cidDireta = clienteRec.getString('cidade')
      if (cidDireta && cidDireta.trim()) {
        return normalizarTextoNFD(cidDireta)
      }
      const endRaw = clienteRec.getString('endereco') || ''
      if (endRaw) {
        const partesHifen = endRaw.split('-')
        if (partesHifen.length >= 2) {
          const antesUf = partesHifen[partesHifen.length - 2].trim()
          const partesVirgula = antesUf.split(',')
          const possivelCidade = partesVirgula[partesVirgula.length - 1].trim()
          if (possivelCidade) {
            return normalizarTextoNFD(possivelCidade)
          }
        }
        const partesVirgula = endRaw.split(',')
        if (partesVirgula.length > 1) {
          return normalizarTextoNFD(partesVirgula[partesVirgula.length - 1])
        }
        return normalizarTextoNFD(endRaw)
      }
      return ''
    }

    function expurgarLocksExpiradosAtomicamente(appInstance) {
      const now = new Date()
      const cutoffLock = new Date(now.getTime() - 30 * 60 * 1000).toISOString()
      const nowIso = now.toISOString()

      let liberados = 0
      try {
        const resBase = appInstance
          .db()
          .newQuery(
            `UPDATE clientes
             SET estado = 'na_base', operador = '', lock_timestamp = '1970-01-01 00:00:00.000Z'
             WHERE (estado = 'reservado' OR estado = 'em_atendimento')
               AND (lock_timestamp IS NULL OR lock_timestamp = '' OR lock_timestamp <= '1970-01-01 00:00:00.000Z' OR lock_timestamp < {:cutoff})
               AND (standby_ate IS NULL OR standby_ate = '' OR datetime(standby_ate) <= datetime({:now}))`,
          )
          .bind({ cutoff: cutoffLock, now: nowIso })
          .execute()

        if (resBase && typeof resBase.rowsAffected === 'function') {
          liberados += resBase.rowsAffected()
        }

        const resStandby = appInstance
          .db()
          .newQuery(
            `UPDATE clientes
             SET estado = 'reativado', operador = '', lock_timestamp = '1970-01-01 00:00:00.000Z'
             WHERE (estado = 'reservado' OR estado = 'em_atendimento')
               AND (lock_timestamp IS NULL OR lock_timestamp = '' OR lock_timestamp <= '1970-01-01 00:00:00.000Z' OR lock_timestamp < {:cutoff})
               AND standby_ate IS NOT NULL AND standby_ate != '' AND datetime(standby_ate) > datetime({:now})`,
          )
          .bind({ cutoff: cutoffLock, now: nowIso })
          .execute()

        if (resStandby && typeof resStandby.rowsAffected === 'function') {
          liberados += resStandby.rowsAffected()
        }
      } catch (err) {
        console.log('[expurgo_locks] Erro ao executar expurgo de locks: ' + err.message)
      }
      return liberados
    }

    function extrairRegioesDeUsuario(uRec) {
      let rList = []
      try {
        const slice = uRec.getStringSlice('regioes')
        if (slice && slice.length > 0) rList = slice
        else {
          const raw = uRec.getString('regioes')
          if (raw && raw.trim().startsWith('[')) rList = JSON.parse(raw)
          else {
            const rawGet = uRec.get('regioes')
            if (Array.isArray(rawGet)) rList = rawGet
          }
        }
      } catch (_) {}
      if (!Array.isArray(rList)) rList = []
      return rList.map((r) => normalizarRotaCanonica(r)).filter(Boolean)
    }

    function classificarTipoCadeiraCliente(vendedorStr, tipoVendStr) {
      const vNorm = normalizarTextoNFD(vendedorStr)
      const tNorm = normalizarTextoNFD(tipoVendStr)
      if (
        vNorm.startsWith('VARC') ||
        vNorm.includes('VARC') ||
        tNorm === 'VARC' ||
        tNorm.includes('CONSTRUCAO CIVIL')
      ) {
        return 'construcao_civil'
      }
      if (
        vNorm.startsWith('VCORP') ||
        vNorm.includes('VCORP') ||
        tNorm === 'CORPORATIVO' ||
        tNorm.includes('CORPORATIVO')
      ) {
        return 'corporativo'
      }
      if (vNorm.startsWith('VAREXT') || vNorm.includes('VAREXT') || tNorm === 'VENDEDOR EXTERNO' || tNorm === 'VAREXT') {
        return 'vendedor_externo'
      }
      if (vNorm.startsWith('VARE') || tNorm === 'VARE' || tNorm === 'ESPECIALISTA') {
        return 'especialista'
      }
      return ''
    }

    function titularDaCadeiraConfigurada(cadRota, cadeira) {
      if (!cadRota || !cadeira) return ''
      const campoPorCadeira = {
        vendedor_externo: 'vendedor_externo',
        especialista: 'especialista',
        corporativo: 'corporativo',
        construcao_civil: 'construcao_civil',
      }
      return cadRota[campoPorCadeira[cadeira]] || ''
    }

    function inferirCadeiraPelaConfiguracao(vendedorStr, cadRota) {
      if (!vendedorStr || !cadRota) return ''
      const vendedor = limparPrefixoVendedor(vendedorStr)
      if (!vendedor) return ''

      const cadeiras = [
        ['corporativo', cadRota.corporativo],
        ['construcao_civil', cadRota.construcao_civil],
        ['vendedor_externo', cadRota.vendedor_externo],
        ['especialista', cadRota.especialista],
      ]
      const correspondencias = cadeiras.filter(
        ([, titular]) => titular && nomesSaoCompativeis(vendedor, titular),
      )
      return correspondencias.length === 1 ? correspondencias[0][0] : ''
    }

    function jaContatadoPeloVendedorOriginal(appInstance, clienteRec) {
      try {
        const cId = clienteRec.id
        const vendedorOriginal = (clienteRec.getString('vendedor') || '').trim().toUpperCase()
        let interacoes = []
        try {
          interacoes = appInstance.findRecordsByFilter(
            'interacoes',
            `cliente = '${cId}'`,
            '-created',
            10,
            0,
          )
        } catch (_) {
          return false
        }
        if (!interacoes || interacoes.length === 0) return false

        for (let i = 0; i < interacoes.length; i++) {
          const it = interacoes[i]
          const opId = it.getString('operador')
          if (!opId) continue
          try {
            const opUser = appInstance.findRecordById('users', opId)
            if (opUser) {
              const opNome = (opUser.getString('name') || '').trim().toUpperCase()
              const opEmail = (opUser.getString('email') || '').trim().toUpperCase()
              if (vendedorOriginal) {
                if (
                  opNome === vendedorOriginal ||
                  opNome.includes(vendedorOriginal) ||
                  vendedorOriginal.includes(opNome) ||
                  opEmail.includes(vendedorOriginal)
                ) {
                  return true
                }
              }
            }
          } catch (_) {}
        }
        return false
      } catch (_) {
        return false
      }
    }

    try {
      const authRecord = e.auth
      if (!authRecord || !authRecord.id) {
        return e.json(401, { error: 'Autenticação obrigatória' })
      }

      let body = {}
      try {
        body = e.requestInfo().body || {}
      } catch (_) {}

      const filtroSegmento = body.segmento ? String(body.segmento).trim() : ''
      const ordenacaoEscolhida = body.ordenacao ? String(body.ordenacao).trim() : 'score'
      const devolverEProximo = Boolean(body.devolver_e_proximo)
      const clienteDevolvidoId = body.cliente_atual_id ? String(body.cliente_atual_id).trim() : ''

      // Filtro de Dias de Inatividade escolhido pelo operador (ex.: 90, 180, 365 ou null/undefined = sem limite)
      let maxDiasInatividade = null
      if (
        body.max_dias_inatividade !== undefined &&
        body.max_dias_inatividade !== null &&
        body.max_dias_inatividade !== '' &&
        body.max_dias_inatividade !== 'todos' &&
        body.max_dias_inatividade !== 'sem_limite'
      ) {
        const parsedDias = parseInt(String(body.max_dias_inatividade), 10)
        if (!isNaN(parsedDias) && parsedDias > 0) {
          maxDiasInatividade = parsedDias
        }
      }

      const userId = authRecord.id
      const userName = (authRecord.getString('name') || '').trim()
      const userRole = authRecord.getString('role')
      const isLider = userRole === 'lider'

      // EXPURGO ATÔMICO IMEDIATO: liberação de qualquer lock expirado (> 30 min)
      expurgarLocksExpiradosAtomicamente($app)

      // Extração resiliente de regiões do authRecord
      let userRegioes = []
      try {
        const slice = authRecord.getStringSlice('regioes')
        if (slice && slice.length > 0) {
          userRegioes = slice
        } else {
          const raw = authRecord.getString('regioes')
          if (raw && raw.trim().startsWith('[')) {
            userRegioes = JSON.parse(raw)
          } else {
            const rawGet = authRecord.get('regioes')
            if (Array.isArray(rawGet)) userRegioes = rawGet
          }
        }
      } catch (_) {
        const rawGet = authRecord.get('regioes')
        if (Array.isArray(rawGet)) userRegioes = rawGet
      }

      if (Array.isArray(userRegioes)) {
        userRegioes = userRegioes.map((r) => String(r || '').trim()).filter(Boolean)
      } else {
        userRegioes = []
      }

      const now = new Date()
      const cutoffTime = new Date(now.getTime() - 30 * 60 * 1000).toISOString()

      const isRepescagem = userRegioes.some((r) => r.toUpperCase() === 'REPESCAGEM')
      const isAtacado = userRegioes.some((r) => r.toUpperCase() === 'ATACADO')

      // Mapa de DDDs do ATACADO por equipe configurada (sem regras por nome fixo)
      let atacadoDddsPermitidos = []
      const userNameNorm = normalizarTextoNFD(userName)
      if (isAtacado) {
        try {
          const atacado = $app.findFirstRecordByFilter('regioes', "nome = 'ATACADO'")
          const equipes = atacado ? atacado.get('atacado_equipes') : []
          const lista = Array.isArray(equipes) ? equipes : []
          for (let i = 0; i < lista.length; i++) {
            const equipe = lista[i] || {}
            const nomes = [equipe.gerente].concat(Array.isArray(equipe.vendedores) ? equipe.vendedores : [])
            if (nomes.some((n) => normalizarTextoNFD(String(n || '')) === userNameNorm)) {
              atacadoDddsPermitidos = Array.isArray(equipe.ddds) ? equipe.ddds : []
              break
            }
          }
        } catch (_) {
          atacadoDddsPermitidos = []
        }
      }

      // FLUXO ATÔMICO DEVOLVER_E_PROXIMO:
      let idsExcluidosNestaChamada = []
      // Validar reagendamentos vencidos contra a matriz atual antes da retomada.
      let reagendamentoVencidoPendente = null
      if (clienteDevolvidoId) {
        idsExcluidosNestaChamada.push(clienteDevolvidoId)
      }

      if (devolverEProximo) {
        try {
          const lockedToRelease = $app.findRecordsByFilter(
            'clientes',
            `operador = '${userId}' && (estado = 'reservado' || estado = 'em_atendimento')`,
            '-lock_timestamp',
            10,
            0,
          )
          for (let rIdx = 0; rIdx < lockedToRelease.length; rIdx++) {
            const toRel = lockedToRelease[rIdx]
            idsExcluidosNestaChamada.push(toRel.id)

            const stStr = toRel.getString('standby_ate')
            let isSt = false
            if (stStr) {
              const pSt = new Date(stStr)
              if (!isNaN(pSt.getTime()) && pSt.getTime() > now.getTime()) {
                isSt = true
              }
            }

            if (!isSt) {
              const nowMsRel = now.getTime()
              const brtMsRel = nowMsRel - 3 * 60 * 60 * 1000
              const brtDateRel = new Date(brtMsRel)
              const dowRel = brtDateRel.getUTCDay()
              let dAddRel = 1
              if (dowRel === 5) dAddRel = 3
              else if (dowRel === 6) dAddRel = 2

              const proxBrtRel = new Date(brtMsRel + dAddRel * 24 * 60 * 60 * 1000)
              const targetIsoRel = new Date(
                Date.UTC(
                  proxBrtRel.getUTCFullYear(),
                  proxBrtRel.getUTCMonth(),
                  proxBrtRel.getUTCDate(),
                  10,
                  0,
                  0,
                  0,
                ),
              ).toISOString()

              toRel.set('reagendado_para', targetIsoRel)
              toRel.set('retomada_servida_em', now.toISOString())
              toRel.set('reagendado_operador', userId)
              toRel.set('estado', 'reagendado')
            } else {
              toRel.set('estado', 'reativado')
            }

            if (body.rascunho_respostas) {
              toRel.set('rascunho_respostas', body.rascunho_respostas)
            }
            toRel.set('operador', '')
            toRel.set('lock_timestamp', null)
            $app.save(toRel)

            try {
              const colEv = $app.findCollectionByNameOrId('eventos_log')
              const ev = new Record(colEv)
              ev.set('cliente', toRel.id)
              ev.set('usuario', userId)
              ev.set('acao', 'lock_liberado_devolver_e_proximo')
              ev.set('detalhes', { motivo: 'devolver_e_proximo_automatico' })
              $app.save(ev)
            } catch (_) {}
          }
        } catch (devErr) {
          console.log('[queue_reserve] Erro ao devolver_e_proximo: ' + devErr.message)
        }
      }

      // 1. Verifica se o operador já possui contato em andamento
      try {
        const currentLocked = $app.findRecordsByFilter(
          'clientes',
          `operador = '${userId}' && (estado = 'reservado' || estado = 'em_atendimento') && lock_timestamp >= '${cutoffTime}'`,
          '-lock_timestamp',
          10,
          0,
        )

        if (currentLocked && currentLocked.length > 0) {
          for (let lcIdx = 0; lcIdx < currentLocked.length; lcIdx++) {
            const candLock = currentLocked[lcIdx]
            const candReagPara = candLock.getString('reagendado_para')
            const candEstado = candLock.getString('estado')
            const candPedidoEmAberto = candLock.getBool('pedido_em_aberto')

            if (candPedidoEmAberto) {
              return e.json(200, {
                cliente: candLock,
                ja_reservado: true,
                carteira_esgotada: false,
                message: 'Você possui um cliente com pedido em aberto aguardando faturamento.',
              })
            }

            let temDesfechoGravado = false
            let ultimoDesfecho = ''

            try {
              const ultimasInteracoes = $app.findRecordsByFilter(
                'interacoes',
                `cliente = '${candLock.id}' && desfecho != ''`,
                '-created',
                1,
                0,
              )
              if (ultimasInteracoes && ultimasInteracoes.length > 0) {
                temDesfechoGravado = true
                ultimoDesfecho = ultimasInteracoes[0].getString('desfecho')
              }
            } catch (_) {}

            if (!temDesfechoGravado) {
              try {
                const ultimasRespostas = $app.findRecordsByFilter(
                  'respostas_formulario',
                  `cliente = '${candLock.id}' && desfecho != ''`,
                  '-created',
                  1,
                  0,
                )
                if (ultimasRespostas && ultimasRespostas.length > 0) {
                  temDesfechoGravado = true
                  ultimoDesfecho = ultimasRespostas[0].getString('desfecho')
                }
              } catch (_) {}
            }

            const estadosConcluidos = [
              'reativado',
              'reagendado',
              'sem_contato',
              'venda_perdida',
              'nao_quer_negociar',
              'restricao_financeira',
              'compra_terceiros',
              'sem_perfil',
              'duplicado',
              'ativo_fora_base',
            ]
            const clienteEmEstadoConcluido = estadosConcluidos.includes(candEstado)
            const temReagendamentoFuturoOuGravado = Boolean(
              candReagPara && candReagPara.trim() !== '',
            )

            if (temDesfechoGravado || temReagendamentoFuturoOuGravado || clienteEmEstadoConcluido) {
              const candReagOperador = candLock.getString('reagendado_operador')
              const candRetomadaServidaEm = candLock.getString('retomada_servida_em') || ''
              const agoraIso = new Date().toISOString()
              const isReagendamentoVencidoProprio = Boolean(
                candReagPara &&
                candReagPara.trim() !== '' &&
                candReagPara <= agoraIso &&
                candReagOperador === userId &&
                (!candRetomadaServidaEm || candRetomadaServidaEm < candReagPara),
              )

              if (isReagendamentoVencidoProprio) {
                reagendamentoVencidoPendente = candLock
                break
              }

              const desfechoEfetivo =
                ultimoDesfecho ||
                (temReagendamentoFuturoOuGravado
                  ? 'reagendado'
                  : clienteEmEstadoConcluido
                    ? candEstado
                    : 'na_base')

              try {
                $app
                  .db()
                  .newQuery(
                    `UPDATE clientes
                     SET operador = '',
                         lock_timestamp = '1970-01-01 00:00:00.000Z',
                         estado = CASE
                           WHEN reagendado_para IS NOT NULL AND reagendado_para != '' THEN 'reagendado'
                           WHEN {:desfecho} != '' AND {:desfecho} != 'reservado' AND {:desfecho} != 'em_atendimento' THEN {:desfecho}
                           WHEN estado = 'em_atendimento' OR estado = 'reservado' THEN 'na_base'
                           ELSE estado
                         END
                     WHERE id = {:id}`,
                  )
                  .bind({ id: candLock.id, desfecho: desfechoEfetivo })
                  .execute()
              } catch (_) {}
              continue
            }

            return e.json(200, {
              cliente: candLock,
              ja_reservado: true,
              carteira_esgotada: false,
              message: 'Você já possui um contato em andamento.',
            })
          }
        }
      } catch (lockErr) {
        console.log('[queue_reserve] Erro ao verificar lock existente: ' + lockErr.message)
      }

      // Fuso de Brasília
      const brasiliaOffsetMs = -3 * 60 * 60 * 1000
      const dBrasilia = new Date(now.getTime() + brasiliaOffsetMs)
      const yBrt = dBrasilia.getUTCFullYear()
      const mBrt = dBrasilia.getUTCMonth()
      const dayBrt = dBrasilia.getUTCDate()
      const endOfTodayBrtUtcMs = Date.UTC(yBrt, mBrt, dayBrt + 1, 2, 59, 59, 999)
      const endOfToday = new Date(endOfTodayBrtUtcMs).toISOString()

      // =========================================================================
      // CARREGAMENTO DO ECOSSISTEMA DE VENDEDORES E MATRIZ DE CADEIRAS (ROTEAMENTO v3)
      // =========================================================================
      let todosUsuarios = []
      try {
        todosUsuarios = $app.findRecordsByFilter('users', "role != 'cliente'", 'name', 500, 0)
      } catch (uErr) {
        console.log('[queue_reserve] Erro ao carregar users: ' + uErr.message)
      }

      const listaAtivos = []
      const listaInativos = []

      for (let uIdx = 0; uIdx < todosUsuarios.length; uIdx++) {
        const u = todosUsuarios[uIdx]
        const uNome = (u.getString('name') || '').trim()
        const uAtivo = u.getBool('ativo') !== false
        const uVars = obterVariantesVendedor(uNome)
        const uRegs = extrairRegioesDeUsuario(u)

        const uObj = {
          id: u.id,
          nome: uNome,
          ativo: uAtivo,
          role: u.getString('role'),
          variantes: uVars,
          regioes: uRegs,
        }

        if (uAtivo) {
          listaAtivos.push(uObj)
        } else {
          listaInativos.push(uObj)
        }
      }

      // 2. Carrega matriz de cadeiras oficiais por rota (da coleção `regioes`)
      let regioesComerciaisRecs = []
      try {
        regioesComerciaisRecs = $app.findRecordsByFilter(
          'regioes',
          "tipo = 'comercial' && ativo = true",
          'ordem',
          50,
          0,
        )
      } catch (rgErr) {
        console.log('[queue_reserve] Erro ao carregar regioes: ' + rgErr.message)
      }

      const matrizCadeirasPorRota = {}
      for (let rgI = 0; rgI < regioesComerciaisRecs.length; rgI++) {
        const rg = regioesComerciaisRecs[rgI]
        const rNomeNorm = normalizarRotaCanonica(rg.getString('nome'))
        matrizCadeirasPorRota[rNomeNorm] = {
          nome: rg.getString('nome'),
          corporativo: rg.getString('corporativo') || '',
          especialista: rg.getString('especialista') || '',
          vendedor_externo: rg.getString('vendedor_externo') || '',
          construcao_civil: rg.getString('construcao_civil') || '',
        }
      }

      // 3. Carrega mapeamento cidade_normalizada -> rota (da coleção `cidades_rotas`)
      let cidadesRotasRecs = []
      try {
        cidadesRotasRecs = $app.findRecordsByFilter(
          'cidades_rotas',
          'ativo = true',
          'cidade',
          1000,
          0,
        )
      } catch (crAllErr) {
        console.log('[queue_reserve] Erro ao carregar cidades_rotas completo: ' + crAllErr.message)
      }

      const mapaCidadeParaRota = {}
      for (let crIdx = 0; crIdx < cidadesRotasRecs.length; crIdx++) {
        const cRec = cidadesRotasRecs[crIdx]
        const cn = normalizarTextoNFD(cRec.getString('cidade_normalizada'))
        if (cn) {
          mapaCidadeParaRota[cn] = normalizarRotaCanonica(cRec.getString('rota'))
        }
      }

      const resolverRotaDoCliente = (clienteRec) => {
        const cidCli = extrairCidadeCliente(clienteRec)
        // A cidade tem prioridade quando está no mapa oficial. Porém, a planilha
        // de produção pode conter cidades novas ainda não cadastradas em
        // cidades_rotas; nesse caso, não podemos descartar o cliente. Usamos a
        // região do próprio cadastro como fallback seguro.
        const regCliNorm = normalizarRotaCanonica(clienteRec.getString('regiao'))
        if (regCliNorm && matrizCadeirasPorRota[regCliNorm]) {
          return regCliNorm
        }
        if (cidCli && mapaCidadeParaRota[cidCli]) {
          return mapaCidadeParaRota[cidCli]
        }
        return ''
      }

      const buscarColaboradorAtivoPorNomeMatriz = (nomeMatriz) => {
        if (!nomeMatriz || !nomeMatriz.trim()) return null
        for (let i = 0; i < listaAtivos.length; i++) {
          const at = listaAtivos[i]
          if (nomesSaoCompativeis(nomeMatriz, at.nome)) {
            return at
          }
        }
        return null
      }

      const checarStatusVendedorCadastro = (vendedorStr) => {
        if (!vendedorStr || !vendedorStr.trim()) {
          return { temCadastro: false, ativo: false }
        }
        const vLimpo = limparPrefixoVendedor(vendedorStr)
        const vNorm = normalizarTextoNFD(vLimpo)
        if (!vNorm || vNorm.length < 3) {
          return { temCadastro: false, ativo: false }
        }

        for (let aIdx = 0; aIdx < listaAtivos.length; aIdx++) {
          const atUser = listaAtivos[aIdx]
          if (nomesSaoCompativeis(vLimpo, atUser.nome)) {
            return { temCadastro: true, ativo: true, usuario: atUser }
          }
        }

        for (let inIdx = 0; inIdx < listaInativos.length; inIdx++) {
          const inUser = listaInativos[inIdx]
          if (nomesSaoCompativeis(vLimpo, inUser.nome)) {
            return { temCadastro: true, ativo: false, usuario: inUser }
          }
        }

        if (vNorm.includes('KAYLANE') || vNorm.includes('FERNANDA SANTOS')) {
          return { temCadastro: true, ativo: false, nome: vNorm }
        }

        return { temCadastro: false, ativo: false }
      }

      const resolverDestinoRoteamentov3 = (clienteRec) => {
        const vRaw = clienteRec.getString('vendedor') || ''
        const tipoVendRaw = clienteRec.getString('tipo_vendedor') || ''
        const rotaCliente = resolverRotaDoCliente(clienteRec)
        const tipoCadeiraDeclarado = classificarTipoCadeiraCliente(vRaw, tipoVendRaw)
        const tipoCadeira =
          tipoCadeiraDeclarado ||
          inferirCadeiraPelaConfiguracao(vRaw, matrizCadeirasPorRota[rotaCliente])

        // Dados sem função inequívoca não devem cair por padrão na cadeira VARE.
        if (!tipoCadeira) {
          return {
            filtro: 'sem_destino',
            operador_id: '',
            operador_nome: '',
            rota: rotaCliente,
            cadeira: '',
          }
        }

        const statusV = checarStatusVendedorCadastro(vRaw)

        // FILTRO 1: NOME DO VENDEDOR (primario_nominal)
        if (statusV.temCadastro && statusV.ativo && statusV.usuario) {
          const uVendedor = statusV.usuario
          const uVendedorRegioes = uVendedor.regioes || []

          const mesmaRota = rotaCliente ? uVendedorRegioes.includes(rotaCliente) : true

          let mesmaCadeira = true
          if (rotaCliente && matrizCadeirasPorRota[rotaCliente]) {
            const cadRota = matrizCadeirasPorRota[rotaCliente]
            const titular = titularDaCadeiraConfigurada(cadRota, tipoCadeira)
            mesmaCadeira = Boolean(titular && nomesSaoCompativeis(titular, uVendedor.nome))
          }

          if (mesmaRota && mesmaCadeira) {
            return {
              filtro: 'primario_nominal',
              operador_id: uVendedor.id,
              operador_nome: uVendedor.nome,
              rota: rotaCliente,
              cadeira: tipoCadeira,
            }
          }
        }

        // FILTROS 2 E 3: TIPO DE VENDEDOR + REGIÃO (secundario_tipo / terciario_regiao)
        if (rotaCliente && matrizCadeirasPorRota[rotaCliente]) {
          const cadRota = matrizCadeirasPorRota[rotaCliente]
          let nomeTitularCadeira = ''
          let nomeCadeira = ''

          if (tipoCadeira === 'corporativo') {
            nomeTitularCadeira = cadRota.corporativo
            nomeCadeira = 'corporativo'
          } else if (tipoCadeira === 'construcao_civil') {
            nomeTitularCadeira = cadRota.construcao_civil
            nomeCadeira = 'construcao_civil'
          } else if (tipoCadeira === 'vendedor_externo') {
            nomeTitularCadeira = cadRota.vendedor_externo
            nomeCadeira = 'vendedor_externo'
          } else if (tipoCadeira === 'especialista') {
            nomeTitularCadeira = cadRota.especialista
            nomeCadeira = 'especialista'
          } else {
            nomeTitularCadeira = ''
            nomeCadeira = tipoCadeira
          }

          if (nomeTitularCadeira) {
            const opTitular = buscarColaboradorAtivoPorNomeMatriz(nomeTitularCadeira)
            if (opTitular) {
              const vendedorPrefixo = normalizarTextoNFD(vRaw)
              const temPrefixoTipo =
                vendedorPrefixo.startsWith('VCORP') ||
                vendedorPrefixo.startsWith('VARC') ||
                vendedorPrefixo.startsWith('VAREXT') ||
                vendedorPrefixo.startsWith('VARE')
              const filtroNome = temPrefixoTipo ? 'secundario_tipo' : 'terciario_regiao'

              return {
                filtro: filtroNome,
                operador_id: opTitular.id,
                operador_nome: opTitular.nome,
                rota: rotaCliente,
                cadeira: nomeCadeira,
              }
            }
          }
        }

        return {
          filtro: 'sem_destino',
          operador_id: '',
          operador_nome: '',
          rota: rotaCliente,
          cadeira: tipoCadeira,
        }
      }

      // Retomada de follow-up: validar a atribuicao historica contra a matriz atual.
      // A retomada antecipada anterior permitia que um reagendamento permanecesse com
      // um operador depois que a cadeira de rota/funcao fosse alterada.
      if (reagendamentoVencidoPendente) {
        const destinoReagendamento = resolverDestinoRoteamentov3(reagendamentoVencidoPendente)
        if (destinoReagendamento.operador_id === userId) {
          try {
            reagendamentoVencidoPendente.set('estado', 'reservado')
            reagendamentoVencidoPendente.set('operador', userId)
            reagendamentoVencidoPendente.set('lock_timestamp', now.toISOString())
            reagendamentoVencidoPendente.set('retomada_servida_em', now.toISOString())
            $app.save(reagendamentoVencidoPendente)
            return e.json(200, {
              cliente: reagendamentoVencidoPendente,
              ja_reservado: false,
              carteira_esgotada: false,
              filtro_origem: 'reagendamento_proprio',
              message: 'Reagendamento vencido retomado apos validar rota e funcao atuais.',
            })
          } catch (retomadaErr) {
            console.log('[queue_reserve] Erro ao retomar reagendamento validado: ' + retomadaErr.message)
          }
        } else {
          try {
            reagendamentoVencidoPendente.set('estado', 'reagendado')
            reagendamentoVencidoPendente.set('operador', '')
            reagendamentoVencidoPendente.set('lock_timestamp', null)
            reagendamentoVencidoPendente.set(
              'reagendado_operador',
              destinoReagendamento.operador_id || '',
            )
            $app.save(reagendamentoVencidoPendente)
            console.log(
              `[queue_reserve] Reagendamento vencido ${reagendamentoVencidoPendente.getString('codigo')} redirecionado para ${destinoReagendamento.operador_nome || 'sem titular ativo'} pela matriz atual (${destinoReagendamento.rota}/${destinoReagendamento.cadeira}).`,
            )
          } catch (redirecionarErr) {
            console.log('[queue_reserve] Erro ao redirecionar reagendamento vencido: ' + redirecionarErr.message)
          }
        }
      }

      const isCandidatoRepetidoRecente = (c) => {
        if (!c) return true
        if (idsExcluidosNestaChamada.includes(c.id)) return true

        const cEstado = c.getString('estado')
        const cAtivoFora = c.getBool('ativo_fora_base')
        const cBaseCat = c.getString('base_categoria')
        if (
          cAtivoFora ||
          cBaseCat === 'cliente_final' ||
          cBaseCat === 'atacado_fora_mapa' ||
          cEstado === 'ativo_fora_base' ||
          cEstado === 'sem_contato' ||
          cEstado === 'venda_perdida' ||
          cEstado === 'compra_terceiros' ||
          cEstado === 'nao_quer_negociar' ||
          cEstado === 'restricao_financeira' ||
          cEstado === 'duplicado'
        ) {
          return true
        }

        const retomadaServida = c.getString('retomada_servida_em')
        const reagOp = c.getString('reagendado_operador')
        if (reagOp === userId && retomadaServida) {
          const retDate = new Date(retomadaServida)
          if (!isNaN(retDate.getTime())) {
            const diffH = (now.getTime() - retDate.getTime()) / (1000 * 60 * 60)
            if (diffH >= 0 && diffH < 12) {
              return true
            }
          }
        }

        try {
          const ultimasInt = $app.findRecordsByFilter(
            'interacoes',
            `cliente = '${c.id}' && operador = '${userId}' && desfecho != '' && desfecho != 'transferido'`,
            '-created',
            1,
            0,
          )
          if (ultimasInt && ultimasInt.length > 0) {
            const intData = ultimasInt[0].getString('created')
            if (intData) {
              const pData = new Date(intData)
              if (!isNaN(pData.getTime())) {
                const diffHInt = (now.getTime() - pData.getTime()) / (1000 * 60 * 60)
                if (diffHInt >= 0 && diffHInt < 12) {
                  return true
                }
              }
            }
          }
        } catch (_) {}

        return false
      }

      // Ordenação determinística EM MEMÓRIA do topo da fila:
      // REGRA OBRIGATÓRIA DO PROJETO GUERRA:
      // "a ordem de aplicação de cadastro, sempre do mais recente, para o mais antigo" (-created)
      const ordenarPoolPorPrioridade = (pool) => {
        if (!pool || pool.length < 2) return pool
        return pool.slice().sort((a, b) => {
          const dA = a.getInt('dias_sem_faturar') || 0
          const dB = b.getInt('dias_sem_faturar') || 0
          if (dB !== dA) return dB - dA
          const cA = a.getString('created') || ''
          const cB = b.getString('created') || ''
          if (cB !== cA) return cB > cA ? 1 : -1
          const codA = a.getString('codigo') || ''
          const codB = b.getString('codigo') || ''
          return codA < codB ? -1 : codA > codB ? 1 : 0
        })
      }

      let cand = null
      let filtroOrigemAtendido = ''

      // =========================================================================
      // ETAPA A: REAGENDADOS VENCIDOS (Follow-ups do próprio operador)
      // =========================================================================
      let reagFilter = `estado = 'reagendado' && reagendado_para != '' && reagendado_para <= '${endOfToday}' && ativo_fora_base != true && base_categoria != 'cliente_final' && base_categoria != 'atacado_fora_mapa'`
      // Blindagem: encerrados como "não quer negociar" e em quarentena vigente nunca são candidatos
      reagFilter += ` && estado != 'nao_quer_negociar' && (quarentena_ate = '' || quarentena_ate = null || quarentena_ate <= '${endOfToday}')`
      if (isRepescagem) {
        reagFilter += " && (faixa = '90_plus' || dias_sem_faturar >= 90)"
      }
      if (filtroSegmento && filtroSegmento !== 'todos') {
        reagFilter += ` && segmento = '${filtroSegmento}'`
      }

      try {
        const reagendados = $app.findRecordsByFilter(
          'clientes',
          reagFilter,
          '-prioridade_transferencia,reagendado_para',
          50,
          0,
        )
        if (reagendados && reagendados.length > 0) {
          const myReags = reagendados.filter((r) => {
            if (r.getString('estado') === 'nao_quer_negociar') return false
            const qAteReag = r.getString('quarentena_ate')
            if (
              qAteReag &&
              !isNaN(new Date(qAteReag).getTime()) &&
              new Date(qAteReag).getTime() > now.getTime()
            ) {
              return false
            }
            if (!isAtacado && isClienteAtacado(r)) {
              console.log(
                `[queue_reserve] Reagendado ignorado (perfil atacado não elegível para operador ${userName}): ${r.id} (${r.getString('codigo')})`,
              )
              return false
            }
            const destinoAtual = resolverDestinoRoteamentov3(r)
            if (!destinoAtual.operador_id) return false
            if (r.getString('reagendado_operador') !== destinoAtual.operador_id) {
              r.set('reagendado_operador', destinoAtual.operador_id)
              $app.save(r)
              console.log(
                `[queue_reserve] Follow-up ${r.getString('codigo')} redirecionado para ${destinoAtual.operador_nome} pela configuração de rota/função (${destinoAtual.rota}/${destinoAtual.cadeira}).`,
              )
            }
            if (destinoAtual.operador_id !== userId) return false
            if (r.getBool('prioridade_transferencia') === true) return true
            return !isCandidatoRepetidoRecente(r)
          })
          if (myReags.length > 0) {
            const transferido = myReags.find((r) => r.getBool('prioridade_transferencia') === true)
            cand = transferido || myReags[0]
            filtroOrigemAtendido = 'reagendado'
          }
        }
      } catch (reagErr) {
        console.log('[queue_reserve] Aviso ao buscar reagendados: ' + reagErr.message)
      }

      // =========================================================================
      // ETAPA B: ATACADO E REPESCAGEM
      // =========================================================================
      let contagemAtacadoTotalSemFiltroInatividade = 0
      if (!cand && isAtacado && (userRole === 'operador' || userRole === 'lider')) {
        let sortExpr = '-score'
        if (ordenacaoEscolhida === 'antigos') sortExpr = '-dias_sem_faturar'
        else if (ordenacaoEscolhida === 'novos') sortExpr = 'dias_sem_faturar'

        const nowIsoQueue = now.toISOString()
        let atacadoFilter = `estado = 'na_base' && dias_sem_faturar >= 60 && regiao = 'ATACADO' && telefone_invalido != true && ativo_fora_base != true && base_categoria != 'cliente_final' && base_categoria != 'atacado_fora_mapa' && (standby_ate = '' || standby_ate = null || standby_ate <= '${nowIsoQueue}')`
        if (filtroSegmento && filtroSegmento !== 'todos') {
          atacadoFilter += ` && segmento = '${filtroSegmento}'`
        }
        if (maxDiasInatividade !== null) {
          atacadoFilter += ` && dias_sem_faturar <= ${maxDiasInatividade}`
        }

        try {
          const poolAtacado = $app.findRecordsByFilter('clientes', atacadoFilter, sortExpr, 500, 0)
          const poolNaoRepetido = poolAtacado.filter((c) => !isCandidatoRepetidoRecente(c))
          const poolOperador = poolNaoRepetido.filter((c) => {
            const ddd = extrairDddCliente(c)
            return atacadoDddsPermitidos.includes(ddd)
          })

          const poolOperadorOrdenado = ordenarPoolPorPrioridade(poolOperador)
          if (poolOperadorOrdenado.length > 0) {
            if (ordenacaoEscolhida === 'antigos') {
              cand = poolOperadorOrdenado
                .slice()
                .sort((a, b) => b.getInt('dias_sem_faturar') - a.getInt('dias_sem_faturar'))[0]
            } else if (ordenacaoEscolhida === 'novos') {
              cand = poolOperadorOrdenado
                .slice()
                .sort((a, b) => a.getInt('dias_sem_faturar') - b.getInt('dias_sem_faturar'))[0]
            } else {
              cand = poolOperadorOrdenado[0]
            }
            filtroOrigemAtendido = 'atacado_ddd'
          }

          // Se não encontrou e havia corte de inatividade, verifica se há clientes sem o corte
          if (!cand && maxDiasInatividade !== null) {
            try {
              let fAtacadoSemCorte = `estado = 'na_base' && regiao = 'ATACADO' && telefone_invalido != true && ativo_fora_base != true && base_categoria != 'cliente_final' && base_categoria != 'atacado_fora_mapa' && (standby_ate = '' || standby_ate = null || standby_ate <= '${nowIsoQueue}')`
              if (filtroSegmento && filtroSegmento !== 'todos') {
                fAtacadoSemCorte += ` && segmento = '${filtroSegmento}'`
              }
              const pAtacadoSemCorte = $app.findRecordsByFilter(
                'clientes',
                fAtacadoSemCorte,
                '-score',
                500,
                0,
              )
              const pNaoRepSemCorte = pAtacadoSemCorte.filter((c) => !isCandidatoRepetidoRecente(c))
              const pOpSemCorte = pNaoRepSemCorte.filter((c) => {
                const ddd = extrairDddCliente(c)
                return atacadoDddsPermitidos.includes(ddd)
              })
              contagemAtacadoTotalSemFiltroInatividade = pOpSemCorte.length
            } catch (_) {}
          }
        } catch (atacadoErr) {
          console.log('[queue_reserve] Erro na fila do Atacado: ' + atacadoErr.message)
        }
      }

      // =========================================================================
      // ETAPA B: REPESCAGEM 120+ (Operadora Priscila Faria)
      // "para priscila, a partir de 120 dias ate o mais antigo" — SOMENTE VAREJO
      // (NÃO incluir atacado, NÃO incluir ativo_fora_base, REMOVER jaContatadoPeloVendedorOriginal).
      // Ordenação: dias_sem_faturar ASC (início em 121+ dias até o mais antigo). Desempate: created DESC (-created).
      // =========================================================================
      if (!cand && isRepescagem) {
        const nowIsoQueue = now.toISOString()
        let repescagemFilter = `estado = 'na_base' && regiao != 'ATACADO' && tipo_vendedor != 'ATACADO' && vendedor !~ 'ATR' && vendedor !~ 'ATACADO' && canal != 'ATACADO' && telefone_invalido != true && ativo_fora_base != true && base_categoria != 'cliente_final' && base_categoria != 'atacado_fora_mapa' && dias_sem_faturar > 120 && (standby_ate = '' || standby_ate = null || standby_ate <= '${nowIsoQueue}')`
        if (filtroSegmento && filtroSegmento !== 'todos') {
          repescagemFilter += ` && segmento = '${filtroSegmento}'`
        }

        const ordenarPoolRepescagemInatividade = (pool) => {
          if (!pool || pool.length < 2) return pool
          return pool.slice().sort((a, b) => {
            const diasA = a.getInt('dias_sem_faturar') || 0
            const diasB = b.getInt('dias_sem_faturar') || 0
            if (diasA !== diasB) return diasA - diasB
            const cA = a.getString('created') || ''
            const cB = b.getString('created') || ''
            if (cB !== cA) return cB > cA ? 1 : -1
            const codA = a.getString('codigo') || ''
            const codB = b.getString('codigo') || ''
            return codA < codB ? -1 : codA > codB ? 1 : 0
          })
        }

        try {
          const poolRepescagem = $app.findRecordsByFilter(
            'clientes',
            repescagemFilter,
            '+dias_sem_faturar,-created',
            1000,
            0,
          )
          const poolNaoRepetido = poolRepescagem.filter((c) => !isCandidatoRepetidoRecente(c))
          const poolOrdenadoRepescagem = ordenarPoolRepescagemInatividade(poolNaoRepetido)
          let puladosPorAtacado = 0

          for (let m = 0; m < poolOrdenadoRepescagem.length; m++) {
            const item = poolOrdenadoRepescagem[m]
            if (isClienteAtacado(item)) {
              puladosPorAtacado++
              continue
            }
            cand = item
            filtroOrigemAtendido = 'repescagem'
            break
          }

          console.log(
            `[queue_reserve] Repescagem 120+ avaliada para ${userName}: ${poolRepescagem.length} registros no filtro SQL, ${puladosPorAtacado} pulados por atacado, candidato encontrado: ${cand ? cand.getString('codigo') : 'NENHUM'}`,
          )
        } catch (repErr) {
          const repMsg = repErr && repErr.message ? repErr.message : String(repErr)
          console.error('[queue_reserve] Erro interno na fila da Repescagem: ' + repMsg)
          return e.json(500, { error: 'Falha interna na fila da Repescagem: ' + repMsg })
        }
      }

      // =========================================================================
      // MOTOR DE FILA VAREJO — NOVA CASCATA DE 3 NÍVEIS
      // Regra textual do usuário:
      // "operadores recebem primeiro os proprios clientes ate 90 dias,
      // acabou, começa a receber até 120 dias,
      // acabou, entra todos os antigos da rota desse operador e da especialidade dele
      // (vare, vcorp, etc...), independente de ser de vendedor anterior na mesma rota"
      // Nível 1: Clientes próprios nominais com inatividade <= 90 dias
      // Nível 2: Clientes próprios nominais com inatividade <= 120 dias
      // Nível 3: TODOS os antigos da MESMA ROTA + MESMA ESPECIALIDADE (incluindo vendedores anteriores)
      // Ordenação em todas as filas: -created (mais recente para o mais antigo)
      // =========================================================================
      let contagemCarteiraNominalSemFiltroSegmento = 0
      let contagemCarteiraTotalSemFiltroInatividade = 0
      const isVarejo = !isAtacado && !isRepescagem
      let rotasDoOperador = userRegioes.filter(
        (r) => r.toUpperCase() !== 'ATACADO' && r.toUpperCase() !== 'REPESCAGEM',
      )

      if (!cand && isVarejo) {
        const sortExpr = '-created'
        const nowIsoQueue = now.toISOString()
        const vendedorTokens = buildVendedorSqlTerms(userName)

        const selecionarMelhorCandidato = (pool) => {
          if (!pool || pool.length === 0) return null
          const poolOrdenado = ordenarPoolPorPrioridade(pool)
          return poolOrdenado[0]
        }

        const montarFilterNominal = (comSegmento, maxDias) => {
          let f = `estado = 'na_base' && dias_sem_faturar >= 60 && regiao != 'ATACADO' && telefone_invalido != true && ativo_fora_base != true && base_categoria != 'cliente_final' && base_categoria != 'atacado_fora_mapa' && (standby_ate = '' || standby_ate = null || standby_ate <= '${nowIsoQueue}')`
          if (comSegmento && filtroSegmento && filtroSegmento !== 'todos') {
            f += ` && segmento = '${filtroSegmento}'`
          }
          if (maxDias !== null && maxDias !== undefined) {
            f += ` && dias_sem_faturar <= ${maxDias}`
          }
          if (vendedorTokens.length > 0) {
            const vConds = vendedorTokens.map((t) => `vendedor ~ '${t}'`)
            f += ` && (${vConds.join(' || ')})`
          }
          return f
        }

        // Blindagem de não-atendíveis no motor: encerrados como "não quer negociar" (blacklist
        // de venda perdida) e clientes em quarentena NUNCA entram na oferta da fila.
        const nowIsoBlind = now.toISOString()
        const blindNaoAtendivel = ` && estado != 'nao_quer_negociar' && (quarentena_ate = '' || quarentena_ate = null || quarentena_ate <= '${nowIsoBlind}')`

        // NÍVEL 1: CLIENTES PRÓPRIOS NOMINAIS ATÉ 90 DIAS
        const maxNivel1 = maxDiasInatividade !== null ? Math.min(maxDiasInatividade, 90) : 90
        let poolNivel1 = []
        try {
          const fNom90 = montarFilterNominal(true, maxNivel1)
          poolNivel1 = $app.findRecordsByFilter('clientes', fNom90, sortExpr, 500, 0)
        } catch (fnErr) {
          console.log('[queue_reserve] Erro busca nominal nível 1 (<=90d): ' + fnErr.message)
        }

        const poolNivel1Valida = poolNivel1.filter((c) => {
          if (isCandidatoRepetidoRecente(c)) return false
          if (isClienteAtacado(c)) return false
          if (c.getString('estado') === 'nao_quer_negociar') return false
          const qAte = c.getString('quarentena_ate')
          if (qAte && !isNaN(new Date(qAte).getTime()) && new Date(qAte).getTime() > now.getTime())
            return false
          if (resolverDestinoRoteamentov3(c).operador_id !== userId) return false
          const dias = c.getInt('dias_sem_faturar')
          return dias <= maxNivel1
        })

        if (poolNivel1Valida.length > 0) {
          cand = selecionarMelhorCandidato(poolNivel1Valida)
          filtroOrigemAtendido = 'nivel1_proprios_90'
        }

        // NÍVEL 2: CLIENTES PRÓPRIOS NOMINAIS ATÉ 120 DIAS (se nível 1 esgotado)
        if (!cand && (maxDiasInatividade === null || maxDiasInatividade > 90)) {
          const maxNivel2 = maxDiasInatividade !== null ? Math.min(maxDiasInatividade, 120) : 120
          let poolNivel2 = []
          try {
            const fNom120 = montarFilterNominal(true, maxNivel2)
            poolNivel2 = $app.findRecordsByFilter('clientes', fNom120, sortExpr, 500, 0)
          } catch (fnErr2) {
            console.log('[queue_reserve] Erro busca nominal nível 2 (<=120d): ' + fnErr2.message)
          }

          const poolNivel2Valida = poolNivel2.filter((c) => {
            if (isCandidatoRepetidoRecente(c)) return false
            if (isClienteAtacado(c)) return false
            if (c.getString('estado') === 'nao_quer_negociar') return false
            const qAte = c.getString('quarentena_ate')
            if (
              qAte &&
              !isNaN(new Date(qAte).getTime()) &&
              new Date(qAte).getTime() > now.getTime()
            )
              return false
            if (resolverDestinoRoteamentov3(c).operador_id !== userId) return false
            const dias = c.getInt('dias_sem_faturar')
            return dias <= maxNivel2
          })

          if (poolNivel2Valida.length > 0) {
            cand = selecionarMelhorCandidato(poolNivel2Valida)
            filtroOrigemAtendido = 'nivel2_proprios_120'
          }
        }

        // NÍVEL 3: TODOS OS ANTIGOS DA ROTA DESSE OPERADOR E DA ESPECIALIDADE DELE
        // independente de ser de vendedor anterior na mesma rota
        if (!cand && rotasDoOperador.length > 0) {
          let fNivel3 = `estado = 'na_base' && dias_sem_faturar >= 60 && regiao != 'ATACADO' && telefone_invalido != true && ativo_fora_base != true && base_categoria != 'cliente_final' && base_categoria != 'atacado_fora_mapa'${blindNaoAtendivel} && (standby_ate = '' || standby_ate = null || standby_ate <= '${nowIsoQueue}')`
          const filtrosRotas = rotasDoOperador.map((rota) => {
            const chave = normalizarRotaCanonica(rota)
            if (chave === 'POCOS DE CALDAS') return "(regiao = 'POCOS CALDAS' || regiao = 'POCOS DE CALDAS' || regiao = 'POÇOS DE CALDAS')"
            if (chave === 'BRAGANCA') return "(regiao = 'BRAGANÇA' || regiao = 'BRAGANCA' || regiao = 'BRAGANÇA PAULISTA' || regiao = 'BRAGANCA PAULISTA')"
            if (chave === 'CAMBUI') return "(regiao = 'CAMBUÍ' || regiao = 'CAMBUI' || regiao = 'MICRO-REGIÃO' || regiao = 'MICRO-REGIAO')"
            return `regiao = '${String(rota).replace(/'/g, '')}'`
          })
          fNivel3 += ` && (${filtrosRotas.join(' || ')})`
          if (filtroSegmento && filtroSegmento !== 'todos') {
            fNivel3 += ` && segmento = '${filtroSegmento}'`
          }
          if (maxDiasInatividade !== null) {
            fNivel3 += ` && dias_sem_faturar <= ${maxDiasInatividade}`
          }

          let poolNivel3Geral = []
          try {
            poolNivel3Geral = $app.findRecordsByFilter('clientes', fNivel3, sortExpr, 1000, 0)
          } catch (cgErr) {
            console.log(
              '[queue_reserve] Erro ao buscar pool nível 3 rota+especialidade: ' + cgErr.message,
            )
          }

          const poolNivel3Valida = []
          let diagNivel3Repetido = 0
          let diagNivel3Atacado = 0
          let diagNivel3Rota = 0
          let diagNivel3Funcao = 0
          for (let pIdx = 0; pIdx < poolNivel3Geral.length; pIdx++) {
            const cli = poolNivel3Geral[pIdx]
            if (isCandidatoRepetidoRecente(cli)) {
              diagNivel3Repetido++
              continue
            }
            if (isClienteAtacado(cli)) {
              diagNivel3Atacado++
              continue
            }

            // 1. Rota do cliente deve coincidir com as rotas do operador
            const rotaCli = resolverRotaDoCliente(cli)
            const bateuRota = rotasDoOperador.some((r) => {
              const rNorm = normalizarRotaCanonica(r)
              return (
                rotaCli === rNorm ||
                (rotaCli && (rNorm.includes(rotaCli) || rotaCli.includes(rNorm)))
              )
            })
            if (!bateuRota) continue
            diagNivel3Rota++

            // 2. Especialidade deve coincidir com a especialidade do operador
            const destinoConfigurado = resolverDestinoRoteamentov3(cli)
            const bateuEspecialidade = destinoConfigurado.operador_id === userId

            if (bateuEspecialidade) {
              diagNivel3Funcao++
              poolNivel3Valida.push(cli)
            }
          }

          if (poolNivel3Valida.length === 0) {
            console.log(
              `[queue_reserve] Diagnóstico detalhado ${userName}: pool=${poolNivel3Geral.length}, repetidos=${diagNivel3Repetido}, atacado=${diagNivel3Atacado}, rota=${diagNivel3Rota}, destinos_pela_cadeira_configurada=${diagNivel3Funcao}, rotas=${rotasDoOperador.join('|')}, matriz=${Object.keys(matrizCadeirasPorRota).join('|')}, regioes_amostra=${poolNivel3Geral.slice(0, 5).map((x) => x.getString('regiao')).join('|')}`,
            )
          }

          if (poolNivel3Valida.length > 0) {
            cand = selecionarMelhorCandidato(poolNivel3Valida)
            filtroOrigemAtendido = 'nivel3_rota_especialidade'
          }
        }

        // Contabilização de diagnóstico e filtros se cand continuar nulo
        if (!cand && filtroSegmento && filtroSegmento !== 'todos') {
          try {
            const fSemSeg = montarFilterNominal(false, null)
            const pSemSeg = $app.findRecordsByFilter('clientes', fSemSeg, '-created', 500, 0)
            contagemCarteiraNominalSemFiltroSegmento = pSemSeg.filter((c) => {
              if (isCandidatoRepetidoRecente(c)) return false
              if (isClienteAtacado(c)) return false
              return matchesCarteiraVendedorTolerante(c, userName)
            }).length
          } catch (_) {}
        }

        if (!cand) {
          try {
            let fBaseSemCorte = `estado = 'na_base' && dias_sem_faturar >= 60 && regiao != 'ATACADO' && telefone_invalido != true && ativo_fora_base != true && base_categoria != 'cliente_final' && base_categoria != 'atacado_fora_mapa'${blindNaoAtendivel} && (standby_ate = '' || standby_ate = null || standby_ate <= '${nowIsoQueue}')`
            if (filtroSegmento && filtroSegmento !== 'todos') {
              fBaseSemCorte += ` && segmento = '${filtroSegmento}'`
            }
            const pSemCorte = $app.findRecordsByFilter(
              'clientes',
              fBaseSemCorte,
              '-created',
              1000,
              0,
            )
            let totalElegivelSemCorte = 0
            for (let scIdx = 0; scIdx < pSemCorte.length; scIdx++) {
              const cSc = pSemCorte[scIdx]
              if (isCandidatoRepetidoRecente(cSc)) continue
              if (isClienteAtacado(cSc)) continue

              const ehNominal = resolverDestinoRoteamentov3(cSc).operador_id === userId
              if (ehNominal) {
                totalElegivelSemCorte++
                continue
              }

              const rotaCli = resolverRotaDoCliente(cSc)
              const bateuRota = rotasDoOperador.some((r) => {
                const rNorm = normalizarRotaCanonica(r)
                return (
                  rotaCli === rNorm ||
                  (rotaCli && (rNorm.includes(rotaCli) || rotaCli.includes(rNorm)))
                )
              })
              if (bateuRota) {
                const bateuEspecialidade = resolverDestinoRoteamentov3(cSc).operador_id === userId
                if (bateuEspecialidade) {
                  totalElegivelSemCorte++
                }
              }
            }
            contagemCarteiraTotalSemFiltroInatividade = totalElegivelSemCorte
          } catch (scErr) {
            console.log(
              '[queue_reserve] Erro ao contar clientes sem corte de inatividade: ' + scErr.message,
            )
          }
        }
      }

      // NENHUM CANDIDATO ENCONTRADO
      if (!cand) {
        const temFiltroSegmentoAtivo = filtroSegmento && filtroSegmento !== 'todos'
        if (temFiltroSegmentoAtivo && contagemCarteiraNominalSemFiltroSegmento > 0) {
          return e.json(200, {
            cliente: null,
            carteira_esgotada: false,
            segmento_zerado: true,
            filtro_inatividade_zerado: false,
            max_dias_inatividade: maxDiasInatividade,
            total_carteira_sem_filtro: contagemCarteiraNominalSemFiltroSegmento,
            total_acima_do_corte: contagemCarteiraNominalSemFiltroSegmento,
            message: `Nenhum cliente disponível no segmento selecionado. Selecione 'Todos os Segmentos' para acessar os ${contagemCarteiraNominalSemFiltroSegmento} clientes da sua carteira.`,
          })
        }

        // REGRA DE SEGURANÇA: se o operador escolheu um limite (ex.: até 90) e a base nesse recorte acabou,
        // a mensagem deve ser clara de que acabou DENTRO DAQUELE FILTRO e sugerir ampliar — NÃO genericamente "carteira esgotada".
        const totalDisponivelSemInatividade = isAtacado
          ? contagemAtacadoTotalSemFiltroInatividade
          : contagemCarteiraTotalSemFiltroInatividade

        if (totalDisponivelSemInatividade > 0) {
          if (maxDiasInatividade !== null) {
            return e.json(200, {
              cliente: null,
              carteira_esgotada: false,
              segmento_zerado: false,
              filtro_inatividade_zerado: true,
              max_dias_inatividade: maxDiasInatividade,
              total_carteira_sem_filtro: totalDisponivelSemInatividade,
              total_acima_do_corte: totalDisponivelSemInatividade,
              message: `Nenhum cliente até ${maxDiasInatividade} dias de inatividade na sua carteira (${totalDisponivelSemInatividade} clientes disponíveis com mais de ${maxDiasInatividade} dias) — ajuste o filtro ou puxe sem limite.`,
            })
          } else {
            return e.json(200, {
              cliente: null,
              carteira_esgotada: false,
              filtro_inatividade_zerado: false,
              carteira_indisponivel: true,
              segmento_zerado: false,
              max_dias_inatividade: null,
              total_carteira_sem_filtro: totalDisponivelSemInatividade,
              total_acima_do_corte: totalDisponivelSemInatividade,
              message: `Existem ${totalDisponivelSemInatividade} clientes na sua carteira, mas todos estão em atendimento, standby ou aguardando retorno agora. Tente novamente mais tarde.`,
            })
          }
        }

        // Diagnóstico da carteira vazia antes do retorno genérico final
        try {
          let diagReservados = 0
          let diagAtendidos = 0
          let diagStandby = 0
          let diagReagendados = 0

          const vTokensDiag = buildVendedorSqlTerms(userName)
          let fDiag = `regiao != 'ATACADO' && telefone_invalido != true && ativo_fora_base != true && base_categoria != 'cliente_final' && base_categoria != 'atacado_fora_mapa'`
          if (vTokensDiag.length > 0) {
            const vCondsDiag = vTokensDiag.map((t) => `vendedor ~ '${t}'`)
            fDiag += ` && (${vCondsDiag.join(' || ')})`
          }
          const poolDiag = $app.findRecordsByFilter('clientes', fDiag, '-updated', 300, 0)
          for (let dIdx = 0; dIdx < poolDiag.length; dIdx++) {
            const dCli = poolDiag[dIdx]
            const dEst = dCli.getString('estado')
            const dSb = dCli.getString('standby_ate')
            if (dSb && dSb > now.toISOString()) {
              diagStandby++
            } else if (dEst === 'reservado') {
              diagReservados++
            } else if (dEst === 'em_atendimento' || dEst === 'contatado') {
              diagAtendidos++
            } else if (dEst === 'reagendado') {
              diagReagendados++
            }
          }
          console.log(
            `[queue_reserve] Diagnóstico carteira vazia: ${userName} — elegíveis_sem_corte=${totalDisponivelSemInatividade}, reservados=${diagReservados}, atendidos=${diagAtendidos}, standby=${diagStandby}, reagendados=${diagReagendados}`,
          )
        } catch (diagErr) {
          console.log(
            `[queue_reserve] Diagnóstico carteira vazia: ${userName} — elegíveis_sem_corte=${totalDisponivelSemInatividade} (erro diagnóstico: ${diagErr.message})`,
          )
        }

        const isCarteiraVazia = userRole === 'operador' || userRole === 'lider'
        let msg = 'Fila de atendimento vazia para o seu perfil no momento.'

        if (isRepescagem) {
          msg = 'Nenhum cliente disponível na fila da Repescagem (120+ dias) no momento.'
        } else if (isAtacado && isCarteiraVazia) {
          msg = `Carteira esgotada para os seus DDDs (${atacadoDddsPermitidos.join(', ')}). Nenhum cliente disponível no seu mapa no momento.`
        } else if (isCarteiraVazia) {
          msg = `Carteira esgotada: não há clientes próprios nominais até 90/120 dias nem clientes antigos da sua rota (${rotasDoOperador.join(', ') || 'sua rota'}) e especialidade no momento.`
        }

        return e.json(200, {
          cliente: null,
          carteira_esgotada: isCarteiraVazia,
          segmento_zerado: false,
          filtro_inatividade_zerado: false,
          carteira_indisponivel: false,
          max_dias_inatividade: maxDiasInatividade,
          total_carteira_sem_filtro: 0,
          total_acima_do_corte: 0,
          message: msg,
        })
      }

      // TRAVA DE SEGURANÇA MÁXIMA EM MEMÓRIA:
      if (!isAtacado && isClienteAtacado(cand)) {
        console.error(
          `[queue_reserve] BLOQUEIO CRÍTICO: tentativa de servir cliente de ATACADO (${cand.id} - ${cand.getString('codigo')}) para operador sem região ATACADO (${userName} - ${userId}). Reserva cancelada.`,
        )
        return e.json(200, {
          cliente: null,
          carteira_esgotada: true,
          segmento_zerado: false,
          total_carteira_sem_filtro: 0,
          message: 'Fila de atendimento vazia para o seu perfil no momento.',
        })
      }

      const agoraReservaIso = new Date().toISOString()
      cand.set('estado', 'reservado')
      cand.set('operador', userId)
      cand.set('lock_timestamp', agoraReservaIso)
      if (cand.getString('reagendado_para')) {
        cand.set('retomada_servida_em', agoraReservaIso)
      }
      if (cand.getBool('prioridade_transferencia')) {
        cand.set('prioridade_transferencia', false)
      }
      $app.save(cand)

      console.log(
        `[queue_reserve] Cliente servido via filtro [${filtroOrigemAtendido}]: ${cand.id} (${cand.getString('codigo')}) para operador ${userName} (ID: ${userId}). Vendedor cadastro: "${cand.getString('vendedor')}", Cidade/End: "${cand.getString('endereco')}"`,
      )

      // Registra evento de auditoria
      try {
        const colEv = $app.findCollectionByNameOrId('eventos_log')
        const ev = new Record(colEv)
        ev.set('cliente', cand.id)
        ev.set('usuario', userId)
        ev.set('acao', isRepescagem ? 'lock_reservado_repescagem' : 'lock_reservado')
        ev.set('detalhes', {
          codigo: cand.getString('codigo'),
          regiao: cand.getString('regiao'),
          score: cand.getInt('score'),
          faixa: cand.getString('faixa'),
          vendedor_cadastro: cand.getString('vendedor'),
          tipo_vendedor: cand.getString('tipo_vendedor'),
          operador_atribuido: userName,
          operador_id: userId,
          funcao_operador: authRecord.getString('funcao'),
          regioes_operador: userRegioes,
          endereco: cand.getString('endereco'),
          cidade: cand.getString('cidade'),
          filtro_origem: filtroOrigemAtendido,
          ddd_telefone: cand.getString('ddd_telefone'),
          dias_sem_faturar: cand.getInt('dias_sem_faturar'),
          repescagem: isRepescagem,
          atacado: isAtacado,
          is_lider: isLider,
        })
        $app.save(ev)
      } catch (_) {}

      let mensagemOrigem = 'Novo contato reservado com sucesso.'
      if (filtroOrigemAtendido === 'nivel1_proprios_90') {
        mensagemOrigem = 'Contato reservado da sua carteira própria (Nível 1 - até 90 dias).'
      } else if (filtroOrigemAtendido === 'nivel2_proprios_120') {
        mensagemOrigem = 'Contato reservado da sua carteira própria (Nível 2 - até 120 dias).'
      } else if (filtroOrigemAtendido === 'nivel3_rota_especialidade') {
        mensagemOrigem =
          'Contato reservado da sua rota e especialidade (Nível 3 - Rota + Especialidade).'
      } else if (filtroOrigemAtendido === 'primario_nominal') {
        mensagemOrigem = 'Contato reservado da sua carteira nominal.'
      } else if (filtroOrigemAtendido === 'secundario_tipo') {
        mensagemOrigem = 'Contato reservado pelo tipo de vendedor da sua cadeira.'
      } else if (filtroOrigemAtendido === 'terciario_regiao') {
        mensagemOrigem = 'Contato reservado pela região da sua rota.'
      } else if (filtroOrigemAtendido === 'repescagem') {
        mensagemOrigem = 'Contato reservado da fila de Repescagem 120+.'
      }

      return e.json(200, {
        cliente: cand,
        ja_reservado: false,
        carteira_esgotada: false,
        filtro_origem: filtroOrigemAtendido,
        message: mensagemOrigem,
      })
    } catch (err) {
      const errMsg = err && err.message ? err.message : String(err)
      console.error('[queue_reserve] Erro crítico em reserve-next: ' + errMsg)
      return e.json(500, { error: 'Falha ao reservar cliente na fila: ' + errMsg })
    }
  },
  $apis.requireAuth(),
)
