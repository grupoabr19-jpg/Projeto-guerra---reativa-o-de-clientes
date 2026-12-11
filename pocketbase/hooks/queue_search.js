// pocketbase/hooks/queue_search.js
// Busca na carteira, abertura de cliente específico e destrave/edição administrativa
// No Goja runtime do PocketBase, callbacks rodam em VM pool isolada.
// Todas as funções auxiliares são declaradas inline dentro do corpo de cada callback.

/**
 * 1. POST /backend/v1/queue/search-carteira
 * Busca clientes restrita à carteira do operador, região ou Repescagem
 */
routerAdd(
  'POST',
  '/backend/v1/queue/search-carteira',
  (e) => {
    function normalizarTextoNFD(str) {
      return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim()
    }

    function normalizarRotaCanonica(str) {
      const n = normalizarTextoNFD(str).replace(/[_.]+/g, ' ').replace(/\s+/g, ' ')
      if (!n) return ''
      if (n === 'BRAGANCA' || n === 'BRAGANCA PAULISTA' || n.includes('BRAGANCA')) return 'BRAGANCA'
      if (n === 'CAMBUI' || n === 'MICRO REGIAO' || n === 'MICROREGIAO' || n.includes('CAMBUI')) return 'CAMBUI'
      if (n === 'POCOS' || n === 'POCOS CALDAS' || n === 'POCOS DE CALDAS' || n.includes('POCOS')) return 'POCOS DE CALDAS'
      return n
    }

    function buildRegiaoSqlFilter(regiaoStr) {
      const norm = normalizarTextoNFD(regiaoStr)
      if (norm === 'BRAGANCA' || norm === 'BRAGANCA PAULISTA' || norm.includes('BRAGANCA')) {
        return "(regiao = 'BRAGANÇA' || regiao = 'BRAGANCA' || regiao = 'BRAGANÇA PAULISTA' || regiao = 'BRAGANCA PAULISTA' || regiao ~ 'BRAGANCA' || regiao ~ 'BRAGANÇA')"
      }
      if (
        norm === 'CAMBUI' ||
        norm === 'MICRO-REGIAO' ||
        norm === 'MICRO REGIAO' ||
        norm === 'MICROREGIAO' ||
        norm.includes('CAMBUI')
      ) {
        return "(regiao = 'CAMBUÍ' || regiao = 'CAMBUI' || regiao = 'MICRO-REGIÃO' || regiao = 'MICRO REGIAO' || regiao ~ 'CAMBUI' || regiao ~ 'CAMBUÍ')"
      }
      if (
        norm === 'POCOS DE CALDAS' ||
        norm === 'POCOS CALDAS' ||
        norm === 'POCOS' ||
        norm.includes('POCOS') ||
        norm.includes('CALDAS')
      ) {
        return "(regiao = 'POÇOS DE CALDAS' || regiao = 'POCOS DE CALDAS' || regiao = 'POÇOS CALDAS' || regiao = 'POCOS CALDAS' || regiao ~ 'POCOS' || regiao ~ 'POÇOS')"
      }
      if (norm === 'JUNDIAI' || norm.includes('JUNDIAI')) {
        return "(regiao = 'JUNDIAÍ' || regiao = 'JUNDIAI' || regiao ~ 'JUNDIAI' || regiao ~ 'JUNDIAÍ')"
      }
      if (norm === 'ITAJUBA' || norm.includes('ITAJUBA')) {
        return "(regiao = 'ITAJUBÁ' || regiao = 'ITAJUBA' || regiao ~ 'ITAJUBA' || regiao ~ 'ITAJUBÁ')"
      }
      if (norm === 'VARGINHA' || norm.includes('VARGINHA')) {
        return "(regiao = 'VARGINHA' || regiao ~ 'VARGINHA')"
      }
      if (norm === 'POUSO ALEGRE' || norm.includes('POUSO')) {
        return "(regiao = 'POUSO ALEGRE' || regiao ~ 'POUSO ALEGRE')"
      }
      if (norm === 'EXTREMA' || norm.includes('EXTREMA')) {
        return "(regiao = 'EXTREMA' || regiao ~ 'EXTREMA')"
      }
      if (norm === 'ATACADO') {
        return "regiao = 'ATACADO'"
      }
      if (norm === 'REPESCAGEM') {
        return "regiao = 'REPESCAGEM'"
      }
      return `(regiao = '${norm}' || regiao ~ '${norm}')`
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
      // Se tiver sufixo de rota após hífen (ex.: "FERNANDA SANTOS - ITAJUBA" ou "CAMILA GUIMENTI - ITAJUBA")
      // Remove o sufixo de rota se for nome de rota conhecida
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

      // Apelidos e sinonímias consolidados de equipe / cadeiras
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
      // Josiane: cadeira histórica "JOSIANE FRAZAO" == conta/vendedor "JOSIANE LIMA"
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

      // Separa palavras para adicionar tokens isolados (mínimo 3 letras, ignorando stopwords)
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

      // Caso especial fundamental: Josiane Frazão (cadeira) == Josiane Lima (usuário/cliente)
      const aEhJosiane = aNorm.includes('JOSIANE') || aNorm.includes('FRAZAO')
      const bEhJosiane = bNorm.includes('JOSIANE') || bNorm.includes('FRAZAO')
      if (aEhJosiane && bEhJosiane) {
        return true
      }

      // Caso especial Jéssica Santos / JESSICA.S
      const aEhJessica = aNorm.includes('JESSICA') || aNorm.includes('JESSIKA')
      const bEhJessica = bNorm.includes('JESSICA') || bNorm.includes('JESSIKA')
      if (aEhJessica && bEhJessica) {
        return true
      }

      // Caso especial Alessandro Farias / Japa
      const aEhJapa = aNorm.includes('ALESSANDRO') || aNorm.includes('JAPA')
      const bEhJapa = bNorm.includes('ALESSANDRO') || bNorm.includes('JAPA')
      if (aEhJapa && bEhJapa) {
        return true
      }

      // Caso especial José Felipe
      const aEhFelipe = aNorm.includes('JOSE FELIPE') || aNorm.includes('FELIPE')
      const bEhFelipe = bNorm.includes('JOSE FELIPE') || bNorm.includes('FELIPE')
      if (aEhFelipe && bEhFelipe) {
        return true
      }

      // Comparação por primeiro nome tolerante (primeira palavra com >= 4 letras)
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

      // Checagem cruzada por variantes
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
      if (vNorm.startsWith('VARC') || vNorm.includes('VARC') || tNorm === 'VARC' || tNorm.includes('CONSTRUCAO CIVIL')) {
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

    function operadorOcupaCadeiraDaRota(configRota, cadeira, nomeOperador) {
      if (!configRota || !cadeira || !nomeOperador) return false
      const campoPorCadeira = {
        vendedor_externo: 'vendedor_externo',
        especialista: 'especialista',
        corporativo: 'corporativo',
        construcao_civil: 'construcao_civil',
      }
      const campo = campoPorCadeira[cadeira]
      const titular = campo ? configRota[campo] : ''
      return Boolean(titular && nomesSaoCompativeis(titular, nomeOperador))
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

      const termoBusca = (body.termo || '').trim()
      if (termoBusca.length < 3) {
        return e.json(400, {
          error: 'Digite pelo menos 3 caracteres para buscar na sua carteira.',
          items: [],
          total: 0,
        })
      }

      // Filtro opcional de Dias de Inatividade na busca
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

      // Expurgo atômico imediato de locks antes de operações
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

      const isRepescagem = userRegioes.some((r) => r.toUpperCase() === 'REPESCAGEM')
      const isAtacado = userRegioes.some((r) => r.toUpperCase() === 'ATACADO')
      const userNameNorm = normalizarTextoNFD(userName)

      // Mapa de DDDs do ATACADO por equipe configurada (sem regras por nome fixo):
      let atacadoDddsPermitidos = []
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

      // Sanitiza termo de busca para SQLite filter
      const cleanTerm = termoBusca.replace(/['"\\]/g, '')

      let filterExpr = `(nome ~ '${cleanTerm}' || codigo ~ '${cleanTerm}') && dias_sem_faturar >= 60 && ativo_fora_base != true && base_categoria != 'cliente_final' && base_categoria != 'atacado_fora_mapa'`
      if (maxDiasInatividade !== null && !isRepescagem) {
        filterExpr += ` && dias_sem_faturar <= ${maxDiasInatividade}`
      }
      if (userRole !== 'admin') {
        const nowIso = new Date().toISOString()
        // Clientes com pedido_em_aberto=true podem ser buscados (serão filtrados para o dono/admin abaixo)
        filterExpr += ` && (pedido_em_aberto = true || estado != 'reativado' || standby_ate = '' || standby_ate = null || standby_ate <= '${nowIso}')`
        // Blindagem: clientes não atendíveis NUNCA aparecem na oferta de busca da carteira
        filterExpr += ` && estado != 'nao_quer_negociar' && (quarentena_ate = '' || quarentena_ate = null || quarentena_ate <= '${nowIso}')`
      }

      // Restrições de perfil/região
      if (isRepescagem) {
        filterExpr +=
          " && regiao != 'ATACADO' && tipo_vendedor != 'ATACADO' && vendedor !~ 'ATR' && vendedor !~ 'ATACADO' && canal != 'ATACADO' && dias_sem_faturar > 120"
      } else if (userRole === 'operador' || userRole === 'lider') {
        if (userRegioes.length > 0) {
          const parts = userRegioes.map((r) => buildRegiaoSqlFilter(r))
          filterExpr += ` && (${parts.join(' || ')})`
        }
      } else if (userRegioes.length > 0) {
        const parts = userRegioes.map((r) => buildRegiaoSqlFilter(r))
        filterExpr += ` && (${parts.join(' || ')})`
      }

      // Buscar registros no PocketBase ordenados:
      // - Repescagem: dias_sem_faturar ASC (+dias_sem_faturar,-created) a partir de 120 dias
      // - Varejo / Atacado: cadastro mais recente (-created)
      let pool = []
      const sortExpr = isRepescagem ? '+dias_sem_faturar,-created' : '-created'
      try {
        pool = $app.findRecordsByFilter('clientes', filterExpr, sortExpr, 120, 0)
      } catch (err) {
        console.log('[queue_search] Erro ao buscar: ' + err.message)
      }

      // Filtrar estritamente pela carteira no servidor
      let resultados = []
      if (pool && pool.length > 0) {
        if (isRepescagem) {
          const poolRepescagem = pool.filter((c) => {
            if (isClienteAtacado(c)) return false
            return c.getInt('dias_sem_faturar') > 120
          })
          resultados = poolRepescagem.slice().sort((a, b) => {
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
        } else if (isAtacado && (userRole === 'operador' || userRole === 'lider')) {
          resultados = pool.filter((c) => {
            const ddd = extrairDddCliente(c)
            return atacadoDddsPermitidos.includes(ddd)
          })
        } else if (userRole === 'operador' || userRole === 'lider') {
          // VAREJO — NOVA CASCATA (Próprios nominais até 90/120 OU Rota + Especialidade)
          let regioesComerciaisRecs = []
          try {
            regioesComerciaisRecs = $app.findRecordsByFilter(
              'regioes',
              "tipo = 'comercial' && ativo = true",
              'ordem',
              50,
              0,
            )
          } catch (_) {}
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

          let cidadesRotasRecs = []
          try {
            cidadesRotasRecs = $app.findRecordsByFilter(
              'cidades_rotas',
              'ativo = true',
              'cidade',
              1000,
              0,
            )
          } catch (_) {}
          const mapaCidadeParaRota = {}
          for (let crIdx = 0; crIdx < cidadesRotasRecs.length; crIdx++) {
            const cRec = cidadesRotasRecs[crIdx]
            const cn = normalizarTextoNFD(cRec.getString('cidade_normalizada'))
            if (cn) mapaCidadeParaRota[cn] = normalizarRotaCanonica(cRec.getString('rota'))
          }

          const rotasDoOperador = userRegioes.filter(
            (r) => r.toUpperCase() !== 'ATACADO' && r.toUpperCase() !== 'REPESCAGEM',
          )

          const resolverRotaDoCliente = (clienteRec) => {
            const cidCli = extrairCidadeCliente(clienteRec)
            const regCliNorm = normalizarRotaCanonica(clienteRec.getString('regiao'))
            if (regCliNorm && matrizCadeirasPorRota[regCliNorm]) return regCliNorm
            if (cidCli && mapaCidadeParaRota[cidCli]) return mapaCidadeParaRota[cidCli]
            return ''
          }

          resultados = pool.filter((c) => {
            if (isClienteAtacado(c)) return false

            // 1. Cliente nominal próprio
            // Rota + função comercial; o vendedor gravado é apenas histórico.
            const rotaCli = resolverRotaDoCliente(c)
            const bateuRota = rotasDoOperador.some((r) => {
              const rNorm = normalizarRotaCanonica(r)
              return (
                rotaCli === rNorm ||
                (rotaCli && (rNorm.includes(rotaCli) || rotaCli.includes(rNorm)))
              )
            })
            if (!bateuRota) return false

            const vRaw = c.getString('vendedor') || ''
            const tipoVendRaw = c.getString('tipo_vendedor') || ''
            const cadRotaCli = matrizCadeirasPorRota[rotaCli]
            const tipoCadeiraCli =
              classificarTipoCadeiraCliente(vRaw, tipoVendRaw) ||
              inferirCadeiraPelaConfiguracao(vRaw, cadRotaCli)
            const bateuEspecialidade = operadorOcupaCadeiraDaRota(
              cadRotaCli,
              tipoCadeiraCli,
              userName,
            )

            return bateuEspecialidade
          })
        } else {
          resultados = pool
        }
      }

      // Filtrar resultados adicionais para garantir que se standby_ate estiver no futuro e não for admin, NUNCA apareça
      // EXCETO se pedido_em_aberto=true E o usuário for o operador responsável (dono do pedido)
      let resultadosFiltrados = resultados
      if (userRole !== 'admin') {
        const nowTime = new Date().getTime()
        resultadosFiltrados = resultados.filter((c) => {
          const temPedidoAberto = c.getBool('pedido_em_aberto')
          if (temPedidoAberto) {
            // Se tem pedido em aberto: VISÍVEL apenas para o dono (operador_reativacao ou operador)
            const opReat = c.getString('operador_reativacao')
            const opAtual = c.getString('operador')
            const ehDono =
              opReat === userId ||
              opAtual === userId ||
              matchesCarteiraVendedorTolerante(c, userName)
            return ehDono
          }

          const est = c.getString('estado')
          const stStr = c.getString('standby_ate')
          if (est === 'reativado' && stStr) {
            const stDate = new Date(stStr)
            if (!isNaN(stDate.getTime()) && stDate.getTime() > nowTime) {
              return false
            }
          }
          return true
        })
      }

      // Limitar a 20 resultados mais relevantes
      const sliced = resultadosFiltrados.slice(0, 20)

      // Formatar saída enxuta
      const itemsFormatados = sliced.map((c) => {
        let ultimoContatoStr = '—'
        const ultFat = c.getString('ultimo_faturamento_data')
        const ultComp = c.getString('ultima_compra')
        const formatarDataIsoBrl = (isoStr) => {
          if (!isoStr) return '—'
          try {
            const d = new Date(isoStr)
            if (isNaN(d.getTime())) return isoStr
            return d.toISOString().slice(0, 10).split('-').reverse().join('/')
          } catch (_) {
            return isoStr
          }
        }
        if (ultFat) {
          ultimoContatoStr = formatarDataIsoBrl(ultFat)
        } else if (ultComp) {
          ultimoContatoStr = formatarDataIsoBrl(ultComp)
        }

        const stStr = c.getString('standby_ate')
        const estStr = c.getString('estado')
        let emStandby = false
        if (stStr) {
          const stDate = new Date(stStr)
          if (!isNaN(stDate.getTime()) && stDate.getTime() > new Date().getTime()) {
            emStandby = true
          }
        }

        const temPedidoEmAberto = c.getBool('pedido_em_aberto')
        const statusFaturamento = c.getString('status_faturamento')
        const operadorReativacao = c.getString('operador_reativacao')

        return {
          id: c.id,
          codigo: c.getString('codigo'),
          nome: c.getString('nome'),
          regiao: c.getString('regiao'),
          vendedor: c.getString('vendedor'),
          segmento: c.getString('segmento'),
          dias_sem_faturar: c.getInt('dias_sem_faturar'),
          faixa: c.getString('faixa'),
          score: c.getInt('score'),
          estado: estStr,
          operador: c.getString('operador'),
          operador_reativacao: operadorReativacao,
          lock_timestamp: c.getString('lock_timestamp'),
          ultimo_faturamento_data: ultFat || ultComp || '',
          ultimo_contato: ultimoContatoStr,
          telefone: c.getString('telefone'),
          whatsapp: c.getString('whatsapp'),
          standby_ate: stStr,
          reativado_em: c.getString('reativado_em'),
          em_standby: emStandby,
          pedido_em_aberto: temPedidoEmAberto,
          status_faturamento: statusFaturamento,
          pedido_reativacao: c.getString('pedido_reativacao'),
        }
      })

      return e.json(200, {
        items: itemsFormatados,
        total: resultados.length,
        termo: cleanTerm,
      })
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      console.error('[queue_search] Erro: ' + msg)
      return e.json(500, { error: 'Falha ao buscar clientes na carteira: ' + msg })
    }
  },
  $apis.requireAuth(),
)

/**
 * 2. POST /backend/v1/queue/reserve-specific
 * Reserva um cliente específico buscado na carteira
 */
routerAdd(
  'POST',
  '/backend/v1/queue/reserve-specific',
  (e) => {
    function normalizarTextoNFD(str) {
      return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim()
    }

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
      if (vNorm.startsWith('VARC') || vNorm.includes('VARC') || tNorm === 'VARC' || tNorm.includes('CONSTRUCAO CIVIL')) {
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

    function operadorOcupaCadeiraDaRota(configRota, cadeira, nomeOperador) {
      if (!configRota || !cadeira || !nomeOperador) return false
      const campoPorCadeira = {
        vendedor_externo: 'vendedor_externo',
        especialista: 'especialista',
        corporativo: 'corporativo',
        construcao_civil: 'construcao_civil',
      }
      const campo = campoPorCadeira[cadeira]
      const titular = campo ? configRota[campo] : ''
      return Boolean(titular && nomesSaoCompativeis(titular, nomeOperador))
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

      // Helper INLINE obrigatório neste callback (Goja/pb_hooks: helpers não vazam entre routerAdd's).
      // Sem esta definição, todo operador de varejo tomava "matchesCarteiraVendedorTolerante is not defined"
      // ao abrir qualquer cliente via busca da carteira (erro idêntico para clientes diferentes).
      function matchesCarteiraVendedorTolerante(clienteRecTol, userNameTol) {
        if (!userNameTol) return true
        const vRawTol = clienteRecTol.getString('vendedor') || ''
        const tipoVendTol = clienteRecTol.getString('tipo_vendedor') || ''
        if (!vRawTol && !tipoVendTol) return false

        const vLimpoTol = limparPrefixoVendedor(vRawTol)
        const userNormTol = normalizarTextoNFD(userNameTol)

        return nomesSaoCompativeis(vLimpoTol, userNormTol)
      }

      const userId = authRecord.id
      const userName = (authRecord.getString('name') || '').trim()
      const userRole = authRecord.getString('role')

      // Expurgo atômico imediato de locks
      expurgarLocksExpiradosAtomicamente($app)

      let body = {}
      try {
        body = e.requestInfo().body || {}
      } catch (_) {}

      const clienteId = (body.cliente_id || '').trim()
      if (!clienteId) {
        return e.json(400, { error: 'cliente_id é obrigatório' })
      }

      const cliente = $app.findRecordById('clientes', clienteId)
      if (!cliente) {
        return e.json(404, { error: 'Cliente não encontrado' })
      }

      // Se já saiu como ativo fora da base
      if (cliente.getBool('ativo_fora_base')) {
        return e.json(400, {
          error: 'Este cliente já foi retirado da base como Ativo Fora da Base.',
        })
      }

      // Blindagens de clientes NÃO atendíveis (não-admin): mensagem humana e específica, nunca erro técnico
      const formatarDataBrBloqueio = (isoStr) => {
        try {
          if (!isoStr) return ''
          const dBlq = new Date(isoStr)
          if (isNaN(dBlq.getTime())) return ''
          return dBlq.toISOString().slice(0, 10).split('-').reverse().join('/')
        } catch (_) {
          return ''
        }
      }
      const quarentenaBloqueio = cliente.getString('quarentena_ate') || ''
      const estadoBloqueio = cliente.getString('estado') || ''
      if (userRole !== 'admin') {
        const baseCategoriaCli = cliente.getString('base_categoria') || ''
        if (baseCategoriaCli === 'cliente_final') {
          return e.json(403, {
            error:
              'Este cliente é CLIENTE FINAL e não participa da fila de reativação (a fila atende apenas clientes que já compraram com a ABR).',
          })
        }
        if (baseCategoriaCli === 'atacado_fora_mapa') {
          return e.json(403, {
            error:
              'Este cliente de ATACADO está fora do mapa de DDDs atendidos e não pode ser oferecido na fila.',
          })
        }
        if (
          quarentenaBloqueio &&
          !isNaN(new Date(quarentenaBloqueio).getTime()) &&
          new Date(quarentenaBloqueio).getTime() > Date.now()
        ) {
          return e.json(403, {
            error:
              'Cliente em quarentena até ' +
              formatarDataBrBloqueio(quarentenaBloqueio) +
              ' — ele volta automaticamente para a fila nessa data.',
          })
        }
        if (estadoBloqueio === 'nao_quer_negociar') {
          return e.json(403, {
            error:
              'Cliente fora da fila: encerrado como "Não quer negociar" (venda perdida)' +
              (quarentenaBloqueio
                ? ' e em quarentena até ' + formatarDataBrBloqueio(quarentenaBloqueio)
                : '') +
              '. Se necessário, solicite ao administrador a revisão desse bloqueio.',
          })
        }
      }

      // Blindagem de Standby estrita: 60 dias
      const estadoCli = cliente.getString('estado')
      const standbyAteStr = cliente.getString('standby_ate')
      const reativadoEmStr = cliente.getString('reativado_em')
      let emStandby = false
      if (standbyAteStr) {
        const parsedStandby = new Date(standbyAteStr)
        if (!isNaN(parsedStandby.getTime()) && parsedStandby.getTime() > new Date().getTime()) {
          emStandby = true
        }
      }

      const temPedidoAberto = cliente.getBool('pedido_em_aberto')
      const opReativacao = cliente.getString('operador_reativacao')
      const ehDonoDoPedido = opReativacao === userId || cliente.getString('operador') === userId

      if ((estadoCli === 'reativado' || emStandby) && emStandby && userRole !== 'admin') {
        // Se tem pedido em aberto e o usuário é o dono, PERMITE abrir para complementar faturamento!
        if (temPedidoAberto && ehDonoDoPedido) {
          // Permissão concedida para o dono complementar faturamento
        } else {
          return e.json(403, {
            error:
              'Este cliente foi reativado recentemente e está no período de standby de 60 dias fora da fila. Somente o administrador pode destravar ou acessar esta ficha.',
            is_standby: true,
            standby_ate: standbyAteStr,
            reativado_em: reativadoEmStr,
            cliente_id: cliente.id,
            cliente_nome: cliente.getString('nome'),
            cliente_codigo: cliente.getString('codigo'),
          })
        }
      }

      // Checa lock de 30 min de outro operador
      const now = new Date()
      const cutoffTime = new Date(now.getTime() - 30 * 60 * 1000).toISOString()
      const currentOp = cliente.getString('operador')
      const estadoAtual = cliente.getString('estado')
      const lockTimestamp = cliente.getString('lock_timestamp')

      if (
        currentOp &&
        currentOp !== userId &&
        (estadoAtual === 'reservado' || estadoAtual === 'em_atendimento') &&
        lockTimestamp &&
        lockTimestamp >= cutoffTime
      ) {
        return e.json(409, {
          error: 'Este cliente já está em atendimento por outro operador no momento.',
        })
      }

      // Validação de carteira do operador logado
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

      const isRepescagem = userRegioes.some((r) => r.toUpperCase() === 'REPESCAGEM')
      const isAtacado = userRegioes.some((r) => r.toUpperCase() === 'ATACADO')
      const userNameNorm = normalizarTextoNFD(userName)

      // Validar se cliente pertence à carteira
      if (userRole === 'operador' || userRole === 'lider') {
        if (isAtacado) {
          let atacadoDddsPermitidos = []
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
          } catch (_) {}

          const ddd = extrairDddCliente(cliente)
          if (!atacadoDddsPermitidos.includes(ddd)) {
            return e.json(403, {
              error: `Este cliente pertence a outro DDD do Atacado e não está na sua carteira (${atacadoDddsPermitidos.join(', ')}).`,
            })
          }
        } else if (isRepescagem) {
          // Trava em memória: Repescagem não pode abrir clientes de Atacado nem clientes com <=120 dias
          if (isClienteAtacado(cliente)) {
            return e.json(403, {
              error:
                'Este cliente pertence à fila exclusiva do ATACADO e não pode ser atendido pela Repescagem.',
            })
          }
          if (cliente.getInt('dias_sem_faturar') <= 120) {
            return e.json(403, {
              error: 'A Repescagem atende apenas clientes com mais de 120 dias de inatividade.',
            })
          }
        } else {
          // Trava em memória: operador que não é Atacado NUNCA pode abrir cliente de Atacado
          if (isClienteAtacado(cliente)) {
            return e.json(403, {
              error:
                'Este cliente pertence à fila exclusiva do ATACADO e não pode ser atendido por operadores de varejo.',
            })
          }

          // Varejo — Nova Cascata de 3 níveis:
          // O operador pode abrir se:
          // 1) O cliente é da carteira própria nominal dele; OU
          // 2) O cliente pertence à mesma rota do operador E à mesma especialidade (incluindo vendedores anteriores)
           let podeAbrir = false

          if (!podeAbrir) {
            let regioesComerciaisRecs = []
            try {
              regioesComerciaisRecs = $app.findRecordsByFilter(
                'regioes',
                "tipo = 'comercial' && ativo = true",
                'ordem',
                50,
                0,
              )
            } catch (_) {}
            const matrizCadeirasPorRota = {}
            for (let rgI = 0; rgI < regioesComerciaisRecs.length; rgI++) {
              const rg = regioesComerciaisRecs[rgI]
              matrizCadeirasPorRota[normalizarRotaCanonica(rg.getString('nome'))] = {
                corporativo: rg.getString('corporativo') || '',
                especialista: rg.getString('especialista') || '',
                vendedor_externo: rg.getString('vendedor_externo') || '',
                construcao_civil: rg.getString('construcao_civil') || '',
              }
            }

            let cidadesRotasRecs = []
            try {
              cidadesRotasRecs = $app.findRecordsByFilter(
                'cidades_rotas',
                'ativo = true',
                'cidade',
                1000,
                0,
              )
            } catch (_) {}
            const mapaCidadeParaRota = {}
            for (let crIdx = 0; crIdx < cidadesRotasRecs.length; crIdx++) {
              const cRec = cidadesRotasRecs[crIdx]
              const cn = normalizarTextoNFD(cRec.getString('cidade_normalizada'))
              if (cn) mapaCidadeParaRota[cn] = normalizarRotaCanonica(cRec.getString('rota'))
            }

            const rotasDoOperador = userRegioes.filter(
              (r) => r.toUpperCase() !== 'ATACADO' && r.toUpperCase() !== 'REPESCAGEM',
            )

            const resolverRotaDoCliente = (clienteRec) => {
              const cidCli = extrairCidadeCliente(clienteRec)
              const regCliNorm = normalizarRotaCanonica(clienteRec.getString('regiao'))
              if (regCliNorm && matrizCadeirasPorRota[regCliNorm]) return regCliNorm
              if (cidCli && mapaCidadeParaRota[cidCli]) return mapaCidadeParaRota[cidCli]
              return ''
            }

            const rotaCli = resolverRotaDoCliente(cliente)
            const bateuRota = rotasDoOperador.some((r) => {
              const rNorm = normalizarRotaCanonica(r)
              return (
                rotaCli === rNorm ||
                (rotaCli && (rNorm.includes(rotaCli) || rotaCli.includes(rNorm)))
              )
            })

            if (bateuRota) {
              const vRaw = cliente.getString('vendedor') || ''
              const tipoVendRaw = cliente.getString('tipo_vendedor') || ''
              const tipoCadeiraCli =
                classificarTipoCadeiraCliente(vRaw, tipoVendRaw) ||
                inferirCadeiraPelaConfiguracao(vRaw, matrizCadeirasPorRota[rotaCli])
              const cadRotaCli = matrizCadeirasPorRota[rotaCli]
              const bateuEspecialidade = operadorOcupaCadeiraDaRota(
                cadRotaCli,
                tipoCadeiraCli,
                userName,
              )
              if (bateuEspecialidade) {
                podeAbrir = true
              }
            }
          }

          if (!podeAbrir) {
            return e.json(403, {
              error: 'Este cliente pertence à rota ou especialidade de outro operador no varejo.',
            })
          }
        }
      }

      // Se o operador já tiver OUTRO cliente em lock, libera o anterior de volta para 'na_base'
      try {
        const currentLocked = $app.findRecordsByFilter(
          'clientes',
          `operador = '${userId}' && (estado = 'reservado' || estado = 'em_atendimento') && id != '${cliente.id}' && lock_timestamp >= '${cutoffTime}'`,
          '-lock_timestamp',
          5,
          0,
        )
        if (currentLocked && currentLocked.length > 0) {
          for (let k = 0; k < currentLocked.length; k++) {
            const outro = currentLocked[k]
            outro.set('estado', 'na_base')
            outro.set('operador', '')
            outro.set('lock_timestamp', null)
            $app.save(outro)
          }
        }
      } catch (lockErr) {
        console.log('[queue_search] Aviso ao liberar lock anterior: ' + lockErr.message)
      }

      // Aplica lock no cliente solicitado
      cliente.set('estado', 'em_atendimento')
      cliente.set('operador', userId)
      cliente.set('lock_timestamp', new Date().toISOString())
      $app.save(cliente)

      // Registra evento de auditoria
      try {
        const colEv = $app.findCollectionByNameOrId('eventos_log')
        const ev = new Record(colEv)
        ev.set('cliente', cliente.id)
        ev.set('usuario', userId)
        ev.set('acao', 'lock_busca_carteira')
        ev.set('detalhes', {
          codigo: cliente.getString('codigo'),
          nome: cliente.getString('nome'),
          regiao: cliente.getString('regiao'),
          vendedor: cliente.getString('vendedor'),
          motivo: 'atendimento_iniciado_por_busca_direta_carteira',
        })
        $app.save(ev)
      } catch (_) {}

      return e.json(200, {
        cliente: cliente,
        message: 'Cliente aberto da sua carteira com sucesso.',
      })
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      console.error('[queue_search] Erro em reserve-specific: ' + msg)
      return e.json(500, { error: 'Falha ao abrir cliente: ' + msg })
    }
  },
  $apis.requireAuth(),
)

/**
 * 3. POST /backend/v1/queue/destravar-standby
 * Endpoint para DESTRAVAR / remover standby de cliente
 * Exclusivo para role = 'admin'.
 */
routerAdd(
  'POST',
  '/backend/v1/queue/destravar-standby',
  (e) => {
    try {
      const authRecord = e.auth
      if (!authRecord || !authRecord.id) {
        return e.json(401, { error: 'Autenticação obrigatória' })
      }

      const userRole = authRecord.getString('role')
      if (userRole !== 'admin') {
        return e.json(403, {
          error:
            'Permissão negada. Apenas o perfil administrador pode destravar clientes em standby.',
        })
      }

      let body = {}
      try {
        body = e.requestInfo().body || {}
      } catch (_) {}

      const clienteId = (body.cliente_id || '').trim()
      const motivo = (
        body.motivo || 'Destrave manual de standby autorizado por administrador'
      ).trim()

      if (!clienteId) {
        return e.json(400, { error: 'cliente_id é obrigatório' })
      }

      const cliente = $app.findRecordById('clientes', clienteId)
      if (!cliente) {
        return e.json(404, { error: 'Cliente não encontrado' })
      }

      const estadoAnterior = cliente.getString('estado')
      const standbyAnterior = cliente.getString('standby_ate')
      const reativadoEmAnterior = cliente.getString('reativado_em')

      // Zerar standby e reativação
      cliente.set('standby_ate', null)
      cliente.set('reativado_em', null)

      if (estadoAnterior === 'reativado') {
        cliente.set('estado', 'na_base')
        cliente.set('operador', '')
        cliente.set('lock_timestamp', null)
      }

      $app.save(cliente)

      // 1. Gravar registro em eventos_log para auditoria
      try {
        const colEv = $app.findCollectionByNameOrId('eventos_log')
        const ev = new Record(colEv)
        ev.set('cliente', cliente.id)
        ev.set('usuario', authRecord.id)
        ev.set('acao', 'destrave_standby_admin')
        ev.set('detalhes', {
          codigo: cliente.getString('codigo'),
          nome: cliente.getString('nome'),
          regiao: cliente.getString('regiao'),
          vendedor: cliente.getString('vendedor'),
          admin_id: authRecord.id,
          admin_nome: authRecord.getString('name') || authRecord.getString('email'),
          admin_email: authRecord.getString('email'),
          estado_anterior: estadoAnterior,
          estado_novo: cliente.getString('estado'),
          standby_ate_anterior: standbyAnterior,
          reativado_em_anterior: reativadoEmAnterior,
          motivo: motivo,
          timestamp: new Date().toISOString(),
        })
        $app.save(ev)
      } catch (evErr) {
        console.log('[queue_search] Aviso ao registrar auditoria eventos_log: ' + evErr.message)
      }

      // 2. Gravar interação na timeline do cliente
      try {
        const colIt = $app.findCollectionByNameOrId('interacoes')
        const it = new Record(colIt)
        it.set('cliente', cliente.id)
        it.set('operador', authRecord.id)
        it.set('tipo', 'status')
        it.set('desfecho', 'destravado_admin')
        it.set('motivo', motivo)
        it.set(
          'conteudo',
          `Cliente destravado pelo Administrador ${authRecord.getString('name') || authRecord.getString('email')}. Standby de 60 dias removido. O cliente está liberado para atendimento normal pela carteira/fila.`,
        )
        it.set('estado_anterior', estadoAnterior)
        it.set('estado_novo', cliente.getString('estado'))
        $app.save(it)
      } catch (itErr) {
        console.log('[queue_search] Aviso ao registrar interacao de destrave: ' + itErr.message)
      }

      return e.json(200, {
        ok: true,
        message: `Cliente ${cliente.getString('nome')} (${cliente.getString('codigo')}) destravado com sucesso pelo administrador.`,
        cliente: cliente,
      })
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      console.error('[queue_search] Erro ao destravar standby: ' + msg)
      return e.json(500, { error: 'Falha ao destravar cliente: ' + msg })
    }
  },
  $apis.requireAuth(),
)

/**
 * 4. POST /backend/v1/queue/editar-atendimento-fechado
 * Endpoint para EDITAR ATENDIMENTO FECHADO (incluso em standby)
 * Exclusivo para role = 'admin'.
 */
routerAdd(
  'POST',
  '/backend/v1/queue/editar-atendimento-fechado',
  (e) => {
    // Normalizador de peso e unidade alinhado com unit_normalizer.js (unidade canônica: kg)
    function normalizarPesoEUnidadeLocal(
      valorInput,
      pesoInput,
      rawValorStr,
      rawPesoStr,
      unidadeForcada,
    ) {
      function parseNumeroLimpoPtBr(val, rawStr) {
        var str = ''
        if (rawStr !== undefined && rawStr !== null && String(rawStr).trim() !== '') {
          str = String(rawStr).trim()
        } else if (val !== undefined && val !== null) {
          str = String(val).trim()
        }
        if (!str) return 0

        if (str.indexOf('.') !== -1 && str.indexOf(',') !== -1) {
          if (str.indexOf('.') < str.indexOf(',')) {
            str = str.replace(/\./g, '').replace(',', '.')
          } else {
            str = str.replace(/,/g, '')
          }
        } else if (str.indexOf(',') !== -1) {
          str = str.replace(',', '.')
        } else if (str.indexOf('.') !== -1) {
          var partes = str.split('.')
          if (
            partes.length === 2 &&
            partes[1].length === 3 &&
            partes[0].length >= 1 &&
            partes[0].length <= 3
          ) {
            str = partes[0] + partes[1]
          }
        }

        str = str.replace(/[^\d.]/g, '')
        var n = parseFloat(str)
        return isNaN(n) ? 0 : Number(n.toFixed(6))
      }

      var v = parseNumeroLimpoPtBr(valorInput, rawValorStr)
      var rawPStr = String(
        rawPesoStr !== undefined && rawPesoStr !== null ? rawPesoStr : pesoInput || '',
      ).trim()

      var matchKg = rawPStr.match(/(\d+([.,]\d+)?)\s*(?:kg|quilos?|kilos?)/i)
      var matchTon = rawPStr.match(/(\d+([.,]\d+)?)\s*(?:t|ton|tons|toneladas?)/i)

      var p = parseNumeroLimpoPtBr(pesoInput, rawPesoStr)
      var unidade = 'kg' // Canônica: kg

      var uForcada = String(unidadeForcada || '')
        .toLowerCase()
        .trim()
      if (
        uForcada === 'ton' ||
        uForcada === 'tonelada' ||
        uForcada === 'toneladas' ||
        uForcada === 't'
      ) {
        unidade = 'ton'
      } else if (uForcada === 'kg' || uForcada === 'quilo' || uForcada === 'quilos') {
        unidade = 'kg'
      } else if (matchTon) {
        unidade = 'ton'
        if (matchTon[1]) p = parseNumeroLimpoPtBr(null, matchTon[1])
      } else if (matchKg) {
        unidade = 'kg'
        if (matchKg[1]) p = parseNumeroLimpoPtBr(null, matchKg[1])
      }

      var pesoKg = 0
      var pesoTon = 0

      if (p > 0) {
        if (unidade === 'ton') {
          pesoTon = Number(p.toFixed(6))
          pesoKg = Number((p * 1000).toFixed(6))
        } else {
          pesoKg = Number(p.toFixed(6))
          pesoTon = Number((p / 1000).toFixed(6))
        }
      }

      var precoKg = v > 0 && pesoKg > 0 ? Number((v / pesoKg).toFixed(4)) : 0
      var precoTon = v > 0 && pesoTon > 0 ? Number((v / pesoTon).toFixed(2)) : 0

      return {
        kg: pesoKg,
        toneladas: pesoTon,
        unidade_detectada: unidade,
        valor_bruto: v,
        peso_bruto: p,
        preco_por_kg: precoKg,
        preco_por_ton: precoTon,
      }
    }

    try {
      const authRecord = e.auth
      if (!authRecord || !authRecord.id) {
        return e.json(401, { error: 'Autenticação obrigatória' })
      }

      const userRole = authRecord.getString('role')
      if (userRole !== 'admin') {
        return e.json(403, {
          error: 'Permissão negada. Apenas administradores podem editar atendimentos fechados.',
        })
      }

      let body = {}
      try {
        body = e.requestInfo().body || {}
      } catch (_) {}

      const clienteId = (body.cliente_id || '').trim()
      if (!clienteId) {
        return e.json(400, { error: 'cliente_id é obrigatório' })
      }

      const motivoEdicao = (body.motivo_edicao || '').trim()
      if (!motivoEdicao) {
        return e.json(400, { error: 'motivo_edicao é obrigatório' })
      }

      const cliente = $app.findRecordById('clientes', clienteId)
      if (!cliente) {
        return e.json(404, { error: 'Cliente não encontrado' })
      }

      const desfechoAnterior = cliente.getString('desfecho') || ''
      const desfechoNovo = (body.desfecho || desfechoAnterior || '').trim()
      const observacoes =
        body.observacoes !== undefined
          ? String(body.observacoes || '')
          : cliente.getString('observacoes')
      const respostas = body.respostas && typeof body.respostas === 'object' ? body.respostas : {}

      let valorPotencial = undefined
      let toneladasPotencial = undefined

      const q3Val =
        respostas.q3 !== undefined && respostas.q3 !== null ? String(respostas.q3).trim() : ''
      const fezOrcamento = q3Val.toLowerCase() === 'sim'
      const naoFezOrcamento = q3Val.toLowerCase() === 'não' || q3Val.toLowerCase() === 'nao'

      if (naoFezOrcamento) {
        // Quando Q3 = "Não", garante que campos de valor e peso fiquem limpos
        delete respostas.q15
        delete respostas.q16
        valorPotencial = null
        toneladasPotencial = null
      } else if (
        body.valor_potencial !== undefined &&
        body.valor_potencial !== null &&
        body.valor_potencial !== ''
      ) {
        const num = Number(body.valor_potencial)
        if (!isNaN(num)) valorPotencial = num
      }

      if (
        !naoFezOrcamento &&
        body.toneladas_potencial !== undefined &&
        body.toneladas_potencial !== null &&
        body.toneladas_potencial !== ''
      ) {
        const valRef = valorPotencial !== undefined && valorPotencial !== null ? valorPotencial : 0
        const rawPesoInput = body.toneladas_potencial
        const rawValorInput = body.valor_potencial !== undefined ? body.valor_potencial : valRef
        const uForcada = body.unidade_peso || body.q16_unidade || ''

        const normRes =
          typeof normalizarPesoEUnidade === 'function'
            ? normalizarPesoEUnidade(valRef, rawPesoInput, rawValorInput, rawPesoInput, uForcada)
            : normalizarPesoEUnidadeLocal(
                valRef,
                rawPesoInput,
                rawValorInput,
                rawPesoInput,
                uForcada,
              )

        if (normRes) {
          respostas.q16 = normRes.peso_bruto // mantém raw em q16
          respostas.q16_unidade_detectada = normRes.unidade_detectada
          respostas.q16_toneladas_normalizadas = normRes.toneladas
          // Unidade canônica: kg
          toneladasPotencial = normRes.kg
        }
      }

      const adminId = authRecord.id
      const adminNome =
        authRecord.getString('name') || authRecord.getString('email') || 'Administrador'

      // Buscar último registro em respostas_formulario deste cliente
      let ultResp = null
      try {
        const respList = $app.findRecordsByFilter(
          'respostas_formulario',
          `cliente = '${cliente.id}'`,
          '-created',
          1,
          0,
        )
        if (respList && respList.length > 0) {
          ultResp = respList[0]
        }
      } catch (rfErr) {
        console.log('[queue_search] Aviso ao buscar respostas_formulario: ' + rfErr.message)
      }

      if (ultResp) {
        if (body.desfecho) ultResp.set('desfecho', desfechoNovo)
        ultResp.set('respostas', respostas)
        if (valorPotencial !== undefined) ultResp.set('valor_potencial', valorPotencial)
        if (toneladasPotencial !== undefined) ultResp.set('toneladas_potencial', toneladasPotencial)
        $app.save(ultResp)
      } else {
        try {
          const colRf = $app.findCollectionByNameOrId('respostas_formulario')
          const novaResp = new Record(colRf)
          novaResp.set('cliente', cliente.id)
          novaResp.set('operador', adminId)
          novaResp.set('desfecho', desfechoNovo)
          novaResp.set('respostas', respostas)
          if (valorPotencial !== undefined) novaResp.set('valor_potencial', valorPotencial)
          if (toneladasPotencial !== undefined)
            novaResp.set('toneladas_potencial', toneladasPotencial)
          $app.save(novaResp)
        } catch (rfCreateErr) {
          console.log('[queue_search] Aviso ao criar respostas_formulario: ' + rfCreateErr.message)
        }
      }

      if (body.desfecho) {
        cliente.set('desfecho', desfechoNovo)
      }
      cliente.set('rascunho_respostas', respostas)
      if (body.observacoes !== undefined) {
        cliente.set('observacoes', observacoes)
      }
      $app.save(cliente)

      const timestamp = new Date().toISOString()

      // 1. Auditoria eventos_log
      try {
        const colEv = $app.findCollectionByNameOrId('eventos_log')
        const ev = new Record(colEv)
        ev.set('cliente', cliente.id)
        ev.set('usuario', adminId)
        ev.set('acao', 'edicao_atendimento_fechado_admin')
        ev.set('detalhes', {
          cliente_id: cliente.id,
          codigo: cliente.getString('codigo'),
          nome: cliente.getString('nome'),
          desfecho_anterior: desfechoAnterior,
          desfecho_novo: desfechoNovo,
          admin_id: adminId,
          admin_nome: adminNome,
          motivo_edicao: motivoEdicao,
          timestamp: timestamp,
        })
        $app.save(ev)
      } catch (evErr) {
        console.log('[queue_search] Aviso ao registrar auditoria eventos_log: ' + evErr.message)
      }

      // 2. Auditoria interacoes
      try {
        const colIt = $app.findCollectionByNameOrId('interacoes')
        const it = new Record(colIt)
        it.set('cliente', cliente.id)
        it.set('operador', adminId)
        it.set('tipo', 'edicao_admin')
        it.set('desfecho', desfechoNovo)
        it.set('motivo', motivoEdicao)
        it.set(
          'conteudo',
          `Atendimento editado pelo Administrador ${adminNome}. Desfecho: ${desfechoAnterior || 'nenhum'} → ${desfechoNovo}. Motivo: ${motivoEdicao}.`,
        )
        if (body.observacoes !== undefined) {
          it.set('observacoes', observacoes)
        }
        $app.save(it)
      } catch (itErr) {
        console.log('[queue_search] Aviso ao registrar interacao de edicao: ' + itErr.message)
      }

      return e.json(200, {
        ok: true,
        message: 'Atendimento fechado editado com sucesso pelo administrador.',
        cliente: cliente,
      })
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      console.error('[queue_search] Erro ao editar atendimento fechado: ' + msg)
      return e.json(500, { error: 'Falha ao editar atendimento: ' + msg })
    }
  },
  $apis.requireAuth(),
)

/**
 * 5. POST /backend/v1/queue/concluir-faturamento
 * Conclui faturamento de pedido em aberto.
 * Valida permissão: dono do pedido (operador_reativacao ou operador) OU admin/supervisor.
 * Recebe: cliente_id, data_faturamento, numero_nf_fatura, valor_faturado, observacoes
 */
routerAdd(
  'POST',
  '/backend/v1/queue/concluir-faturamento',
  (e) => {
    try {
      const authRecord = e.auth
      if (!authRecord || !authRecord.id) {
        return e.json(401, { error: 'Autenticação obrigatória' })
      }

      const userId = authRecord.id
      const userName = authRecord.getString('name') || authRecord.getString('email') || 'Usuário'
      const userRole = authRecord.getString('role')

      let body = {}
      try {
        body = e.requestInfo().body || {}
      } catch (_) {}

      const clienteId = (body.cliente_id || '').trim()
      if (!clienteId) {
        return e.json(400, { error: 'cliente_id é obrigatório' })
      }

      const rawDataFat = (body.data_faturamento || '').trim()
      if (!rawDataFat) {
        return e.json(400, { error: 'data_faturamento é obrigatória' })
      }

      const dataFatDate = new Date(rawDataFat)
      if (isNaN(dataFatDate.getTime())) {
        return e.json(400, { error: 'data_faturamento inválida. Utilize formato ISO/data válida.' })
      }

      const valorFaturadoNum = Number(body.valor_faturado)
      if (isNaN(valorFaturadoNum) || valorFaturadoNum <= 0) {
        return e.json(400, { error: 'valor_faturado é obrigatório e deve ser maior que zero (R$)' })
      }

      const numeroNfFatura = String(body.numero_nf_fatura || '').trim()
      const observacoes = String(body.observacoes || '').trim()

      // Peso do pedido/NF em KG (canônico — ERP/pedidos sempre em QUILOS).
      // Aceita formatos pt-BR ("253,08", "1.234,56") e en-US ("1234.56"/"1,234.56").
      const parsePesoKgLocal = (v) => {
        if (typeof v === 'number') return isNaN(v) ? 0 : v
        let s = String(v || '').trim()
        if (!s) return 0
        s = s.replace(/[^\d.,-]/g, '')
        const hasComma = s.indexOf(',') >= 0
        const hasDot = s.indexOf('.') >= 0
        if (hasComma && hasDot) {
          if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
            s = s.replace(/\./g, '').replace(',', '.') // pt-BR: 1.234,56
          } else {
            s = s.replace(/,/g, '') // en-US: 1,234.56
          }
        } else if (hasComma) {
          s = s.replace(/,/g, '.') // pt-BR decimal: 253,08
        }
        const n = parseFloat(s)
        return isNaN(n) ? 0 : n
      }
      const pesoKgFaturado = parsePesoKgLocal(
        body.peso_kg !== undefined && body.peso_kg !== null && body.peso_kg !== ''
          ? body.peso_kg
          : body.peso,
      )

      const cliente = $app.findRecordById('clientes', clienteId)
      if (!cliente) {
        return e.json(404, { error: 'Cliente não encontrado' })
      }

      // Validação de permissão: dono da reativação, operador atual ou admin/supervisor
      const opReativacao = cliente.getString('operador_reativacao')
      const opAtual = cliente.getString('operador')
      const ehDono = opReativacao === userId || opAtual === userId
      const ehPrivilegiado = userRole === 'admin' || userRole === 'supervisor'

      if (!ehDono && !ehPrivilegiado) {
        return e.json(403, {
          error:
            'Permissão negada. Apenas o operador responsável pelo pedido ou administrador podem concluir o faturamento.',
        })
      }

      const valorAnterior = cliente.getFloat('valor_faturado') || 0
      const statusAnterior = cliente.getString('status_faturamento') || 'pendente'

      // Atualiza cliente
      cliente.set('pedido_em_aberto', false)
      cliente.set('status_faturamento', 'faturado')
      cliente.set('data_faturamento', dataFatDate.toISOString())
      cliente.set('valor_faturado', valorFaturadoNum)
      if (numeroNfFatura) {
        cliente.set('numero_nf_fatura', numeroNfFatura)
      }
      // Atualiza dados de faturamento geral do cliente também
      cliente.set('ultimo_faturamento_data', dataFatDate.toISOString())
      cliente.set('ultima_compra', dataFatDate.toISOString())
      cliente.set('valor_ultima_compra', valorFaturadoNum)
      cliente.set('dias_sem_faturar', 0)
      cliente.set('faixa', 'recente')
      if (pesoKgFaturado > 0) {
        // kg é canônico em toneladas_historico; peso_nf_tonelagem segue como espelho em toneladas
        cliente.set('toneladas_historico', Number(pesoKgFaturado.toFixed(4)))
        const tonMirror = Number((pesoKgFaturado / 1000).toFixed(6))
        if (tonMirror > 0) {
          cliente.set('peso_nf_tonelagem', tonMirror)
        }
      }
      $app.save(cliente)

      const agoraIso = new Date().toISOString()

      // Registrar auditoria em interacoes
      try {
        const colIt = $app.findCollectionByNameOrId('interacoes')
        const it = new Record(colIt)
        it.set('cliente', cliente.id)
        it.set('operador', userId)
        it.set('tipo', 'status')
        it.set('desfecho', 'faturamento_concluido')
        it.set('motivo', 'Conclusão e complementação de faturamento de pedido em aberto')
        const formatarMoedaLocal = (num) => {
          const val = Number(num) || 0
          const fixed = val.toFixed(2)
          const parts = fixed.split('.')
          const inteira = parts[0]
          const decimal = parts[1] || '00'
          let formatada = ''
          const len = inteira.length
          for (let i = 0; i < len; i++) {
            if (i > 0 && (len - i) % 3 === 0) {
              formatada += '.'
            }
            formatada += inteira.charAt(i)
          }
          return formatada + ',' + decimal
        }
        const dataFatStr = dataFatDate.toISOString().slice(0, 10).split('-').reverse().join('/')
        it.set(
          'conteudo',
          `Faturamento concluído por ${userName}.\nData Faturamento: ${dataFatStr}\nValor Faturado: R$ ${formatarMoedaLocal(valorFaturadoNum)}${numeroNfFatura ? `\nNF/Fatura: ${numeroNfFatura}` : ''}${observacoes ? `\nObservações: ${observacoes}` : ''}`,
        )
        it.set('estado_anterior', cliente.getString('estado'))
        it.set('estado_novo', cliente.getString('estado'))
        if (numeroNfFatura) {
          it.set('numero_pedido', numeroNfFatura)
        }
        $app.save(it)
      } catch (itErr) {
        console.log('[concluir_faturamento] Aviso ao criar interacao: ' + itErr.message)
      }

      // Registrar em eventos_log
      try {
        const colEv = $app.findCollectionByNameOrId('eventos_log')
        const ev = new Record(colEv)
        ev.set('cliente', cliente.id)
        ev.set('usuario', userId)
        ev.set('acao', 'faturamento_concluido')
        ev.set('detalhes', {
          codigo: cliente.getString('codigo'),
          nome: cliente.getString('nome'),
          status_anterior: statusAnterior,
          status_novo: 'faturado',
          data_faturamento: dataFatDate.toISOString(),
          valor_faturado: valorFaturadoNum,
          numero_nf_fatura: numeroNfFatura,
          peso_kg: pesoKgFaturado > 0 ? Number(pesoKgFaturado.toFixed(4)) : 0,
          observacoes: observacoes,
          operador_id: userId,
          operador_nome: userName,
          executado_em: agoraIso,
        })
        $app.save(ev)
      } catch (evErr) {
        console.log('[concluir_faturamento] Aviso ao criar eventos_log: ' + evErr.message)
      }

      return e.json(200, {
        ok: true,
        message: `Faturamento do cliente ${cliente.getString('nome')} (${cliente.getString('codigo')}) concluído com sucesso!`,
        cliente: cliente,
      })
    } catch (err) {
      const msg = err && err.message ? err.message : String(err)
      console.error('[concluir_faturamento] Erro: ' + msg)
      return e.json(500, { error: 'Falha ao concluir faturamento: ' + msg })
    }
  },
  $apis.requireAuth(),
)
