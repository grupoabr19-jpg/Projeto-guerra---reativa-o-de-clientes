// pocketbase/hooks/queue_transfer.js
// Transferência de clientes entre operadores da mesma região/rota
// Implementa as 7 correções da auditoria 0080

routerAdd(
  'POST',
  '/backend/v1/queue/transfer-client',
  (e) => {
    function normalizarTextoNFD(str) {
      return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim()
    }

    function normalizarRegiaoCanonica(r) {
      const norm = normalizarTextoNFD(r)
      if (!norm) return ''
      if (norm === 'BRAGANCA' || norm === 'BRAGANCA PAULISTA' || norm.includes('BRAGANCA')) {
        return 'BRAGANÇA'
      }
      if (
        norm === 'CAMBUI' ||
        norm === 'MICRO-REGIAO' ||
        norm === 'MICRO REGIAO' ||
        norm === 'MICROREGIAO' ||
        norm.includes('CAMBUI')
      ) {
        return 'CAMBUÍ'
      }
      if (
        norm === 'POCOS DE CALDAS' ||
        norm === 'POCOS CALDAS' ||
        norm === 'POCOS' ||
        norm.includes('POCOS') ||
        norm.includes('CALDAS')
      ) {
        return 'POÇOS DE CALDAS'
      }
      if (norm === 'JUNDIAI' || norm.includes('JUNDIAI')) {
        return 'JUNDIAÍ'
      }
      if (norm === 'ITAJUBA' || norm.includes('ITAJUBA')) {
        return 'ITAJUBÁ'
      }
      if (norm === 'VARGINHA' || norm.includes('VARGINHA')) {
        return 'VARGINHA'
      }
      if (norm === 'POUSO ALEGRE' || norm.includes('POUSO')) {
        return 'POUSO ALEGRE'
      }
      if (norm === 'EXTREMA' || norm.includes('EXTREMA')) {
        return 'EXTREMA'
      }
      if (norm === 'ATACADO') {
        return 'ATACADO'
      }
      if (norm === 'REPESCAGEM') {
        return 'REPESCAGEM'
      }
      return norm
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

    try {
      const authRecord = e.auth
      if (!authRecord || !authRecord.id) {
        return e.json(401, { error: 'Autenticação obrigatória' })
      }

      const userId = authRecord.id
      const userName = authRecord.getString('name') || authRecord.getString('email') || 'Operador'
      const userRole = authRecord.getString('role')

      // Expurgo de locks antes de processar transferência
      expurgarLocksExpiradosAtomicamente($app)

      let body = {}
      try {
        body = e.requestInfo().body || {}
      } catch (_) {}

      const clienteId = body.cliente_id ? String(body.cliente_id).trim() : ''
      const destinoOperadorId = body.destino_operador_id
        ? String(body.destino_operador_id).trim()
        : ''
      const motivo = body.motivo ? String(body.motivo).trim() : 'Transferência de carteira/região'

      if (!clienteId) {
        return e.json(400, { error: 'cliente_id é obrigatório' })
      }
      if (!destinoOperadorId) {
        return e.json(400, { error: 'destino_operador_id é obrigatório' })
      }
      if (destinoOperadorId === userId) {
        return e.json(400, { error: 'Não é possível transferir o cliente para você mesmo' })
      }

      const cliente = $app.findRecordById('clientes', clienteId)
      if (!cliente) {
        return e.json(404, { error: 'Cliente não encontrado' })
      }

      // Validar operador de destino
      const destinoUser = $app.findRecordById('users', destinoOperadorId)
      if (!destinoUser) {
        return e.json(404, { error: 'Operador de destino não encontrado' })
      }

      // Validar se colaborador de destino está ativo (se o campo existir no usuário)
      const destinoAtivo = destinoUser.getBool('ativo')
      if (destinoAtivo === false) {
        return e.json(400, {
          error: 'O colaborador de destino está desativado. Selecione um colaborador ativo.',
        })
      }

      const destinoNome =
        destinoUser.getString('name') || destinoUser.getString('email') || 'Colega'

      // Transferências não podem contornar a matriz de rota e função configurada.
      // Atacado e Repescagem seguem seus escopos próprios.
      const routeKey = (value) => {
        const valueNorm = normalizarTextoNFD(value).replace(/[_.]+/g, ' ').replace(/\s+/g, ' ')
        if (valueNorm.includes('ATACADO')) return 'ATACADO'
        if (valueNorm.includes('REPESCAGEM')) return 'REPESCAGEM'
        if (valueNorm.includes('BRAGANCA')) return 'BRAGANCA'
        if (valueNorm.includes('CAMBUI') || valueNorm.includes('MICRO REGIAO')) return 'CAMBUI'
        if (valueNorm.includes('POCOS') || valueNorm.includes('CALDAS')) return 'POCOS DE CALDAS'
        if (valueNorm.includes('JUNDIAI')) return 'JUNDIAI'
        if (valueNorm.includes('VARGINHA')) return 'VARGINHA'
        if (valueNorm.includes('POUSO')) return 'POUSO ALEGRE'
        if (valueNorm.includes('ITAJUBA')) return 'ITAJUBA'
        if (valueNorm.includes('EXTREMA')) return 'EXTREMA'
        return valueNorm
      }
      const clienteRota = routeKey(cliente.getString('regiao'))
      const destinoRegioes = (destinoUser.getStringSlice('regioes') || []).map(routeKey)
      const vendedorNorm = normalizarTextoNFD(cliente.getString('vendedor'))
      const tipoVendedorNorm = normalizarTextoNFD(cliente.getString('tipo_vendedor'))
      const isAtacadoCliente =
        clienteRota === 'ATACADO' ||
        tipoVendedorNorm.includes('ATACADO') ||
        vendedorNorm.startsWith('ATR') ||
        vendedorNorm.includes('ATACADO')
      const destinoEhRepescagem = destinoRegioes.includes('REPESCAGEM')

      if (isAtacadoCliente && !destinoRegioes.includes('ATACADO')) {
        return e.json(400, {
          error: 'Transferência bloqueada: clientes do Atacado só podem ser atribuídos a perfis configurados para Atacado.',
        })
      }
      if (destinoEhRepescagem && (isAtacadoCliente || cliente.getInt('dias_sem_faturar') < 120)) {
        return e.json(400, {
          error: 'Transferência bloqueada: a Repescagem recebe apenas clientes de Varejo com mais de 120 dias sem faturar.',
        })
      }

      if (!isAtacadoCliente && !destinoEhRepescagem && clienteRota && clienteRota !== 'REPESCAGEM') {
        if (!destinoRegioes.includes(clienteRota)) {
          return e.json(400, {
            error: `Transferência bloqueada: este cliente pertence à rota ${cliente.getString('regiao')}. Selecione um colaborador configurado para essa rota.`,
          })
        }

        let cadeiraCampo = 'especialista'
        let cadeiraLabel = 'VARE'
        if (
          vendedorNorm.startsWith('VARC') ||
          tipoVendedorNorm === 'VARC' ||
          tipoVendedorNorm.includes('CONSTRUCAO CIVIL')
        ) {
          cadeiraCampo = 'construcao_civil'
          cadeiraLabel = 'VARC'
        } else if (
          vendedorNorm.startsWith('VCORP') ||
          tipoVendedorNorm === 'VCORP' ||
          tipoVendedorNorm.includes('CORPORATIVO')
        ) {
          cadeiraCampo = 'corporativo'
          cadeiraLabel = 'VCORP'
        } else if (
          vendedorNorm.startsWith('VAREXT') ||
          tipoVendedorNorm === 'VAREXT' ||
          tipoVendedorNorm.includes('VENDEDOR EXTERNO')
        ) {
          cadeiraCampo = 'vendedor_externo'
          cadeiraLabel = 'VAREXT'
        }

        let rotaConfigurada = null
        try {
          const rotas = $app.findRecordsByFilter('regioes', 'ativo = true', 'ordem', 100, 0)
          rotaConfigurada = rotas.find((reg) => routeKey(reg.getString('nome')) === clienteRota) || null
        } catch (_) {}

        if (!rotaConfigurada) {
          return e.json(400, { error: 'Transferência bloqueada: a rota do cliente não está configurada.' })
        }

        const titularConfigurado = normalizarTextoNFD(rotaConfigurada.getString(cadeiraCampo))
        const nomeDestinoNorm = normalizarTextoNFD(destinoNome)
        const primeiroNomeTitular = titularConfigurado.split(/[\s,()/-]+/)[0] || ''
        const primeiroNomeDestino = nomeDestinoNorm.split(/[\s,()/-]+/)[0] || ''
        const destinoOcupaCadeira = Boolean(
          titularConfigurado &&
          (titularConfigurado === nomeDestinoNorm ||
            (primeiroNomeTitular.length >= 4 && primeiroNomeTitular === primeiroNomeDestino)),
        )

        if (!destinoOcupaCadeira) {
          return e.json(400, {
            error: `Transferência bloqueada: a cadeira ${cadeiraLabel} da rota ${cliente.getString('regiao')} está atribuída a ${rotaConfigurada.getString(cadeiraCampo) || 'ninguém'}.`,
          })
        }
      }

      // Helper para obter variantes do nome de origem e substituir preservando prefixos (VCORP -, ESPECIALISTA -, etc.)
      function obterVariantesNomeOrigem(nomeCompleto) {
        const norm = normalizarTextoNFD(nomeCompleto)
        const partes = norm.split(/[\s,()/-]+/).filter((p) => p.length >= 2)
        const variantes = new Set()

        if (norm) {
          variantes.add(norm)
        }

        if (partes.length > 0 && partes[0].length >= 3) {
          variantes.add(partes[0])
        }

        if (partes.length >= 2) {
          variantes.add(partes[0] + ' ' + partes[1])
        }

        const stopWords = ['DE', 'DA', 'DO', 'DOS', 'DAS', 'E']
        const partesSignificativas = partes.filter((p) => !stopWords.includes(p) && p.length >= 3)
        for (let i = 0; i < partesSignificativas.length; i++) {
          variantes.add(partesSignificativas[i])
        }

        return Array.from(variantes).sort((a, b) => b.length - a.length)
      }

      function substituirNomeNoVendedor(vendedorOriginal, nomeOrigem, nomeDestino) {
        if (!vendedorOriginal) return normalizarTextoNFD(nomeDestino)

        const prefixoMatch = vendedorOriginal.match(/^([A-Za-z0-9_/]+(?:\s*-\s*|\s*:\s*|\s+))(.+)$/)
        let prefixo = ''
        let restoNome = vendedorOriginal.trim()

        if (prefixoMatch) {
          prefixo = prefixoMatch[1]
          restoNome = prefixoMatch[2].trim()
        }

        const variantes = obterVariantesNomeOrigem(nomeOrigem)
        const restoNorm = normalizarTextoNFD(restoNome)

        let casou = false
        for (let i = 0; i < variantes.length; i++) {
          const v = variantes[i]
          if (v.length < 3) continue
          if (restoNorm.includes(v)) {
            casou = true
            break
          }
        }

        if (casou) {
          return (prefixo + normalizarTextoNFD(nomeDestino)).trim()
        }

        const vendNorm = normalizarTextoNFD(vendedorOriginal)
        for (let j = 0; j < variantes.length; j++) {
          const v = variantes[j]
          if (v.length >= 3 && vendNorm.includes(v)) {
            if (prefixo) {
              return (prefixo + normalizarTextoNFD(nomeDestino)).trim()
            }
            return normalizarTextoNFD(nomeDestino)
          }
        }

        // Se havia prefixo mas o nome do vendedor original não continha o nome da conta que transferiu,
        // substitui o resto mantendo o prefixo
        if (prefixo) {
          return (prefixo + normalizarTextoNFD(nomeDestino)).trim()
        }

        return normalizarTextoNFD(nomeDestino)
      }

      // Blindagem de standby na transferência: 60 dias
      const estadoCli = cliente.getString('estado')
      const standbyAteStr = cliente.getString('standby_ate')
      let emStandby = false
      if (standbyAteStr) {
        const parsedStandby = new Date(standbyAteStr)
        if (!isNaN(parsedStandby.getTime()) && parsedStandby.getTime() > new Date().getTime()) {
          emStandby = true
        }
      }
      if ((estadoCli === 'reativado' || emStandby) && emStandby && userRole !== 'admin') {
        return e.json(400, {
          error:
            'Este cliente foi reativado e está no período de standby de 60 dias. Não pode ser transferido ou colocado como reagendado na fila.',
        })
      }

      const estadoAnterior = cliente.getString('estado')
      const now = new Date()
      const hojeIso = now.toISOString()

      // Atualizar campo vendedor preservando prefixo (VCORP -, ESPECIALISTA -, EXT -, etc.)
      const vendedorOriginal = cliente.getString('vendedor') || ''
      const vendedorNovo = substituirNomeNoVendedor(vendedorOriginal, userName, destinoNome)

      // Liberar lock atual e atribuir reagendamento prioritário
      cliente.set('estado', 'reagendado')
      cliente.set('operador', '')
      cliente.set('lock_timestamp', null)
      cliente.set('reagendado_operador', destinoOperadorId)
      cliente.set('reagendado_para', hojeIso)
      cliente.set('prioridade_transferencia', true)
      cliente.set('retomada_servida_em', null)
      if (vendedorNovo) {
        cliente.set('vendedor', vendedorNovo)
      }

      if (body.rascunho_respostas) {
        cliente.set('rascunho_respostas', body.rascunho_respostas)
      }

      $app.save(cliente)

      // Registrar interação de histórico
      try {
        const colInteracoes = $app.findCollectionByNameOrId('interacoes')
        const it = new Record(colInteracoes)
        it.set('cliente', cliente.id)
        it.set('operador', userId)
        it.set('tipo', 'status')
        it.set('desfecho', 'transferido')
        it.set('motivo', motivo)
        it.set(
          'conteudo',
          `Cliente transferido por ${userName} para ${destinoNome}.\nMotivo: ${motivo}\nPrioridade imediata aplicada para o colega de rota.`,
        )
        it.set('reagendado_para', hojeIso)
        it.set('estado_anterior', estadoAnterior)
        it.set('estado_novo', 'reagendado')
        $app.save(it)
      } catch (itErr) {
        console.log('[transfer-client] Erro ao registrar interacao: ' + itErr.message)
      }

      // Registrar evento de log
      try {
        const colEv = $app.findCollectionByNameOrId('eventos_log')
        const ev = new Record(colEv)
        ev.set('cliente', cliente.id)
        ev.set('usuario', userId)
        ev.set('acao', 'cliente_transferido')
        ev.set('detalhes', {
          origem_usuario_id: userId,
          origem_usuario_nome: userName,
          destino_operador_id: destinoOperadorId,
          destino_operador_nome: destinoNome,
          vendedor_anterior: vendedorOriginal,
          vendedor_novo: vendedorNovo,
          motivo: motivo,
          timestamp: hojeIso,
          regiao_cliente: cliente.getString('regiao'),
        })
        $app.save(ev)
      } catch (_) {}

      return e.json(200, {
        ok: true,
        message: `Cliente transferido com sucesso para ${destinoNome}! Aparecerá como prioridade nos follow-ups dele.`,
        cliente: cliente,
      })
    } catch (err) {
      return e.json(500, { error: err.message })
    }
  },
  $apis.requireAuth(),
)
