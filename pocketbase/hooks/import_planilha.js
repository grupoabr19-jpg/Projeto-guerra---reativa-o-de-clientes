routerAdd(
  'POST',
  '/backend/v1/import/process-rows',
  (e) => {
    try {
      const userId = e.auth && e.auth.id ? e.auth.id : null
      if (!userId) return e.unauthorizedError('auth required')

      const body = e.requestInfo().body || {}
      const rows = body.rows || []
      const fileName = body.fileName || 'planilha.xlsx'
      const substituicaoTotal = Boolean(body.substituicaoTotal)
      // Modos: 'base_mestre' | 'faturamento_reconciliacao' | 'enriquecimento_margem'
      let modoImportacao = body.modoImportacao || 'base_mestre'
      if (
        !['base_mestre', 'faturamento_reconciliacao', 'enriquecimento_margem'].includes(
          modoImportacao,
        )
      ) {
        modoImportacao = 'base_mestre'
      }

      if (!Array.isArray(rows) || rows.length === 0) {
        return e.badRequestError('Nenhuma linha fornecida para importação.')
      }

      const colClientes = $app.findCollectionByNameOrId('clientes')
      const colImportacoes = $app.findCollectionByNameOrId('importacoes')

      let countNovas = 0
      let countAtualizadas = 0
      let countInalteradas = 0
      let countRejeitadas = 0
      let countMatchesNome = 0
      let countSemCorrespondencia = 0
      let countReconciliadosFaturaram = 0
      let countPedidosValidados = 0
      let countPedidosDivergentes = 0
      let countPuladosAtivoForaBase = 0
      const erros = []
      const divergencias = []
      const semCorrespondenciaLista = []
      const importedCodigos = new Set()

      // Helper inline para normalizar strings de texto (remove acentos, pontuação e espaços múltiplos)
      const normalizeClean = (str) => {
        if (!str) return ''
        return String(str)
          .toUpperCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^A-Z0-9]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      }

      // Helper inline: parse numérico pt-BR/en-US — mesmo algoritmo de src/lib/numeros.ts.
      // Aceita "253,08" / "1.234,56" / "1,234.56" / "R$ 1 234,56" e numbers.
      // OBRIGATÓRIO inline no callback (Goja bloqueia helper top-level/globalThis).
      const parseNumeroPtBr = (v) => {
        if (typeof v === 'number') return isNaN(v) ? 0 : v
        let s = String(v === null || v === undefined ? '' : v)
          .trim()
          .replace(/[^\d.,-]/g, '')
        if (!s) return 0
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

      // Helper inline para comparação de números (trata null/undefined como 0 ou compara com tolerância)
      const numbersDifferent = (a, b) => {
        const numA = a === null || a === undefined || a === '' ? 0 : Number(a)
        const numB = b === null || b === undefined || b === '' ? 0 : Number(b)
        return Math.abs(numA - numB) > 0.0001
      }

      // Helper inline para comparar strings ignorando espaços extras
      const stringsDifferent = (a, b) => {
        const sA = a === null || a === undefined ? '' : String(a).trim()
        const sB = b === null || b === undefined ? '' : String(b).trim()
        return sA !== sB
      }

      // Helper inline para comparar datas (formato YYYY-MM-DD ou ISO)
      const datesDifferent = (a, b) => {
        if (!a && !b) return false
        if (!a || !b) return true
        const sA = String(a).slice(0, 10)
        const sB = String(b).slice(0, 10)
        return sA !== sB
      }

      // Helper inline seguro para sanitização e validação de datas
      const safeParseDate = (raw) => {
        if (!raw) return null
        const str = String(raw).trim()
        if (!str || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return null
        // Se parece número puro ou formato estranho
        const d = new Date(str)
        if (isNaN(d.getTime())) return null
        const yr = d.getFullYear()
        if (yr < 1990 || yr > 2100) return null
        return d
      }

      // Sincroniza a planilha de produção com o pipeline novo exclusivamente pelo número do pedido.
      // Nome/CNPJ não são usados para criar vínculo de pedido, evitando cruzamentos incorretos.
      const sincronizarPedidoVenda = (row, cliente) => {
        if (modoImportacao !== 'faturamento_reconciliacao') return
        const numero = String(row.pedido || row.numero_pedido || row.ultimo_pedido_numero || '').trim()
        if (!numero || !cliente || row.ignorar_pipeline === true) return
        $app.runInTransaction((tx) => {
          let pedido = null
          try { pedido = tx.findFirstRecordByFilter('venda_pedidos', `numero_pedido = '${numero.replace(/'/g, "''")}'`) } catch (_) { return }
          if (!pedido) return
          const venda = tx.findRecordById('vendas', pedido.getString('venda'))
          if (venda.getString('cliente') !== cliente.id) throw new Error('Pedido pertence a outro cliente')
          const valor = parseNumeroPtBr(row.valor_faturado ?? row.valor_ultima_compra ?? 0)
          const pesoRaw = parseNumeroPtBr(row.peso_faturado_kg ?? row.toneladas_historico ?? row.peso_nf_tonelagem ?? 0)
          const pesoKg = row.peso_nf_tonelagem && !row.peso_faturado_kg && !row.toneladas_historico ? pesoRaw * 1000 : pesoRaw
          const nf = String(row.numero_nf_fatura || row.numero_nf || row.nf || '').trim()
          const data = safeParseDate(row.data_faturamento || row.ultima_compra || row.ultimo_pedido_data)
          const origem = 'planilha_gestao_producao'
          const dataBanco = data ? data.toISOString().replace('T', ' ') : ''
          if (!nf && !valor && !pesoKg && !data) return
          const filtro = nf ? 'numero_nf = {:nf}' :
            "pedido = {:pedido} && origem = {:origem} && numero_nf = '' && data_faturamento = {:data} && valor = {:valor} && peso_kg = {:peso}"
          const params = nf ? { nf } : { pedido: pedido.id, origem, data: dataBanco, valor, peso: pesoKg }
          const encontrados = tx.findRecordsByFilter('venda_faturamentos', filtro, 'created', 1, 0, params)
          let fat = encontrados[0]
          if (fat && fat.getString('pedido') !== pedido.id) throw new Error('NF vinculada a outro pedido')
          if (valor > 0) pedido.set('valor_faturado', valor)
          if (pesoKg > 0) pedido.set('peso_faturado_kg', pesoKg)
          if (valor > 0 || pesoKg > 0 || nf || data) pedido.set('status', 'faturado')
          tx.save(pedido)
          if (nf || valor > 0 || pesoKg > 0 || data) {
            const colFat = tx.findCollectionByNameOrId('venda_faturamentos')
            if (!fat) { fat = new Record(colFat); fat.set('pedido', pedido.id) }
            fat.set('numero_nf', nf); fat.set('data_faturamento', data ? data.toISOString() : ''); fat.set('valor', valor); fat.set('peso_kg', pesoKg); fat.set('origem', 'planilha_gestao_producao')
            tx.save(fat)
          }
          if (nf) {
            const totais = new DynamicModel({ valor: 0.0, peso: 0.0 })
            tx.db().newQuery("SELECT COALESCE(SUM(valor),0) valor, COALESCE(SUM(peso_kg),0) peso FROM venda_faturamentos WHERE pedido={:pedido} AND numero_nf!=''")
              .bind({ pedido: pedido.id }).one(totais)
            pedido.set('valor_faturado', totais.valor)
            pedido.set('peso_faturado_kg', totais.peso)
            pedido.set('status', pedido.getFloat('valor') > totais.valor ? 'parcialmente_faturado' : 'faturado')
            tx.save(pedido)
          }
          {
            const pedidosVenda = tx.findRecordsByFilter('venda_pedidos', `venda = '${venda.id}'`, 'created', 100, 0)
            let totalPedido = 0; let totalPeso = 0; let totalFat = 0; let totalPesoFat = 0; let algumFat = false
            for (const p of pedidosVenda) { totalPedido += p.getFloat('valor'); totalPeso += p.getFloat('peso_kg'); totalFat += p.getFloat('valor_faturado'); totalPesoFat += p.getFloat('peso_faturado_kg'); if (p.getString('status') === 'faturado' || p.getFloat('valor_faturado') > 0) algumFat = true }
            venda.set('valor_pedido', totalPedido); venda.set('peso_pedido_kg', totalPeso); venda.set('valor_faturado', totalFat); venda.set('peso_faturado_kg', totalPesoFat); venda.set('status', totalFat >= totalPedido && totalPedido > 0 ? 'faturado' : algumFat ? 'faturamento_parcial' : venda.getString('status')); tx.save(venda)
          }
        })
      }

      // Consulta DIRECIONADA otimizada: busca no banco apenas os clientes referenciados neste lote
      // Evita o recarregamento dos ~23.000 clientes da base a cada bloco de 500 linhas.
      const loteCodigosSet = new Set()
      const loteNomesNormSet = new Set()

      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const rItem = rows[rIdx]
        const cod = String(rItem.codigo || '')
          .trim()
          .toUpperCase()
        if (cod) loteCodigosSet.add(cod)
        const nom = String(rItem.nome || '').trim()
        const normN = normalizeClean(nom)
        if (normN) loteNomesNormSet.add(normN)
      }

      const clientsByCode = {}
      const clientsByNameKey = {}
      const clientsByNameOnly = {}

      const indexRecord = (cRec) => {
        if (!cRec) return
        const cCode = cRec.getString('codigo')
        const cNome = cRec.getString('nome')
        const cEndereco = cRec.getString('endereco')

        if (cCode) {
          clientsByCode[cCode.toUpperCase()] = cRec
        }

        const normNome = normalizeClean(cNome)
        if (normNome) {
          let cCity = ''
          if (cEndereco && cEndereco.includes('-')) {
            cCity = normalizeClean(cEndereco.split('-')[0])
          } else if (cEndereco) {
            cCity = normalizeClean(cEndereco)
          }

          if (cCity) {
            clientsByNameKey[normNome + '::' + cCity] = cRec
          }
          if (!clientsByNameOnly[normNome]) {
            clientsByNameOnly[normNome] = cRec
          }
        }
      }

      // 1. Busca direcionada por CÓDIGO em sub-blocos de até 100 itens para não estourar a cláusula IN/OR
      const codigosArr = Array.from(loteCodigosSet)
      const CHUNK_SIZE = 80
      for (let cIdx = 0; cIdx < codigosArr.length; cIdx += CHUNK_SIZE) {
        const sliceCod = codigosArr.slice(cIdx, cIdx + CHUNK_SIZE)
        const filterCod = sliceCod.map((c) => `codigo = '${c.replace(/'/g, "''")}'`).join(' || ')
        if (filterCod) {
          try {
            const foundRecs = $app.findRecordsByFilter(
              'clientes',
              filterCod,
              '',
              sliceCod.length * 2,
              0,
            )
            for (let f = 0; f < foundRecs.length; f++) {
              indexRecord(foundRecs[f])
            }
          } catch (findCodErr) {
            console.log(
              '[import_planilha] Aviso na busca direcionada por código: ' + findCodErr.message,
            )
          }
        }
      }

      // 2. Se for modo Faturamento ou Margem e houver nomes sem código indexado, busca por nomes do lote
      if (modoImportacao !== 'base_mestre' && loteNomesNormSet.size > 0) {
        const nomesArr = Array.from(loteNomesNormSet).slice(0, 100) // limita para performance
        for (let nIdx = 0; nIdx < nomesArr.length; nIdx += CHUNK_SIZE) {
          const sliceNom = nomesArr.slice(nIdx, nIdx + CHUNK_SIZE)
          const filterNom = sliceNom
            .map((n) => `nome ~ '${n.replace(/['"\\]/g, '').slice(0, 30)}'`)
            .join(' || ')
          if (filterNom) {
            try {
              const foundRecs = $app.findRecordsByFilter(
                'clientes',
                filterNom,
                '',
                sliceNom.length * 2,
                0,
              )
              for (let f = 0; f < foundRecs.length; f++) {
                indexRecord(foundRecs[f])
              }
            } catch (_) {}
          }
        }
      }

      // Cache de regiões para atribuição de vendedor externo padrão
      const regioesList = $app.findRecordsByFilter('regioes', '1=1', '', 100, 0)
      const regioesMap = {}
      for (let r = 0; r < regioesList.length; r++) {
        const rRec = regioesList[r]
        const rNome = rRec.getString('nome')
        if (rNome) regioesMap[rNome.toUpperCase()] = rRec
      }

      // Resolve o vendedor padrão pela cadeira configurada na região e pelo
      // tipo da linha. VARE (especialista) e VAREXT (externo) são funções distintas.
      const vendedorPadraoDaRegiao = (regiao, tipoVendedor) => {
        const reg = regioesMap[String(regiao || '').toUpperCase()]
        if (!reg) return ''
        const tipo = normalizeClean(tipoVendedor)
        let campo = ''
        let prefixo = ''
        if (tipo === 'VCORP' || tipo.includes('CORPORATIVO')) {
          campo = 'corporativo'
          prefixo = 'VCORP'
        } else if (tipo === 'VARC' || tipo.includes('CONSTRUCAO CIVIL')) {
          campo = 'construcao_civil'
          prefixo = 'VARC'
        } else if (tipo === 'VAREXT' || tipo.includes('VENDEDOR EXTERNO')) {
          campo = 'vendedor_externo'
          prefixo = 'VAREXT'
        } else if (tipo === 'VARE' || tipo === 'ESPECIALISTA') {
          campo = 'especialista'
          prefixo = 'VARE'
        }
        if (!campo) return ''
        const titular = reg.getString(campo).trim()
        return titular ? `${prefixo} - ${titular}` : ''
      }

      // Ler pesos de score
      let pesos = {
        recencia: 30,
        frequencia: 25,
        ticket_tonelagem: 20,
        segmento: 10,
        tentativas_penalidade: 15,
      }
      try {
        const cfg = $app.findFirstRecordByData('configuracoes', 'chave', 'pesos_score')
        if (cfg && cfg.get('valor')) pesos = cfg.get('valor')
      } catch (_) {}

      const now = new Date()

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]
        const linhaNum = i + 2 // cabeçalho = linha 1

        try {
          const rawCodigo = String(row.codigo || '')
            .trim()
            .toUpperCase()
          const rawNome = String(row.nome || '').trim()
          const rawCidade = String(row.cidade || '').trim()
          const rawEstado = String(row.estado || row.uf || '').trim()

          // Validação conforme modo
          if (modoImportacao === 'base_mestre') {
            if (!rawCodigo) {
              countRejeitadas++
              erros.push({
                linha: linhaNum,
                codigo: '',
                erro: "Coluna 'Código do Cliente' obrigatória para Base Mestre está vazia.",
              })
              continue
            }
            if (!rawNome) {
              countRejeitadas++
              erros.push({
                linha: linhaNum,
                codigo: rawCodigo,
                erro: "Coluna 'Nome' obrigatória está vazia.",
              })
              continue
            }
          } else {
            // Modos Faturamento e Margem: ao menos um dos dois
            if (!rawCodigo && !rawNome) {
              countRejeitadas++
              erros.push({
                linha: linhaNum,
                codigo: '',
                erro: 'Linha ignorada: é necessário informar ao menos Código do Cliente ou Razão Social / Nome.',
              })
              continue
            }
          }

          // Busca do cliente existente:
          // No modo Base Mestre a correspondência é feita prioritariamente por CÓDIGO
          // Nos modos Faturamento/Reconciliação e Margem, também por código se existir ou por NOME (+ cidade/UF)
          let targetRec = null
          let matchBy = '' // 'code' | 'name_city' | 'name_only'

          if (rawCodigo && clientsByCode[rawCodigo]) {
            targetRec = clientsByCode[rawCodigo]
            matchBy = 'code'
          } else if (rawNome) {
            const normNome = normalizeClean(rawNome)
            const normCidade = normalizeClean(rawCidade)
            // No modo de faturamento/reconciliação, casamento por NOME SOZINHO foi removido
            // para evitar vincular pedidos de clientes homônimos/diferentes (ex: JPA COMERCIO x SS ESTRUTURA).
            // Apenas correspondência forte (Código ou Nome + Cidade/UF) é aceita para vincular.
            if (normCidade && clientsByNameKey[normNome + '::' + normCidade]) {
              targetRec = clientsByNameKey[normNome + '::' + normCidade]
              matchBy = 'name_city'
            } else if (
              modoImportacao !== 'faturamento_reconciliacao' &&
              clientsByNameOnly[normNome]
            ) {
              targetRec = clientsByNameOnly[normNome]
              matchBy = 'name_only'
            }
          }

          // REGRA MANDATÓRIA: Se o cliente foi marcado como "Cliente Ativo - Fora da Base" (ativo_fora_base = true ou estado = 'ativo_fora_base'),
          // a importação DEVE PRESERVAR essa flag e NÃO pode reativá-lo, nem trazê-lo de volta para a fila/base de inativos.
          // O cliente é pulado em TODOS os modos.
          sincronizarPedidoVenda(row, targetRec)
          if (
            targetRec &&
            (targetRec.getString('estado') === 'ativo_fora_base' ||
              targetRec.getBool('ativo_fora_base'))
          ) {
            countPuladosAtivoForaBase++
            countInalteradas++
            if (modoImportacao === 'base_mestre') {
              importedCodigos.add(rawCodigo)
            }
            continue
          }

          // ==========================================
          // MODO 1: FATURAMENTO / RECONCILIAÇÃO
          // ==========================================
          if (modoImportacao === 'faturamento_reconciliacao') {
            if (!targetRec) {
              countSemCorrespondencia++
              if (semCorrespondenciaLista.length < 50) {
                semCorrespondenciaLista.push({
                  linha: linhaNum,
                  nome: rawNome,
                  cidade: rawCidade,
                  uf: rawEstado,
                  pedido: String(row.pedido || row.numero_pedido || ''),
                  valor: row.valor_ultima_compra || row.fat_12m_reais || 0,
                })
              }
              continue
            }

            countMatchesNome++

            const fatValor = parseNumeroPtBr(row.valor_ultima_compra || 0)

            const temTonCol =
              row.toneladas_historico !== undefined &&
              row.toneladas_historico !== null &&
              String(row.toneladas_historico).trim() !== ''
            const pesoVal = parseNumeroPtBr(row.toneladas_historico || row.peso_nf_tonelagem || 0)
            // peso_nf_tonelagem vem da sincronização ERP em TONELADAS
            const pesoNfVal =
              row.peso_nf_tonelagem !== undefined && row.peso_nf_tonelagem !== null
                ? parseNumeroPtBr(row.peso_nf_tonelagem)
                : 0

            const numPedido = String(
              row.pedido || row.numero_pedido || row.ultimo_pedido_numero || '',
            ).trim()
            let rawDataPedido = String(row.ultima_compra || row.ultimo_pedido_data || '').trim()

            // REGRA 1: PEDIDO ÚNICO POR CLIENTE NA RECONCILIAÇÃO
            // Se a linha da planilha trouxer um número de pedido que já pertença a OUTRO cliente no banco:
            // 1) NÃO atribuir o pedido ao cliente candidato.
            // 2) NÃO alterar estado nem faturamento do candidato.
            // 3) Registrar DIVERGÊNCIA de reconciliação para auditoria.
            // 4) O pedido fica estritamente com o dono original.
            let pedidoConflitante = false
            if (numPedido) {
              try {
                const safeNumPedido = numPedido.replace(/'/g, "''")
                const outroClienteComPedido = $app.findFirstRecordByFilter(
                  'clientes',
                  `id != '${targetRec.id}' && (pedido_reativacao = '${safeNumPedido}' || ultimo_pedido_numero = '${safeNumPedido}')`,
                )
                if (outroClienteComPedido) {
                  pedidoConflitante = true
                  countPedidosDivergentes++
                  divergencias.push({
                    codigo: targetRec.getString('codigo') || rawCodigo,
                    nome: targetRec.getString('nome') || rawNome,
                    pedidoEsperado: `Dono original: ${outroClienteComPedido.getString('codigo')} - ${outroClienteComPedido.getString('nome')}`,
                    pedidoPlanilha: numPedido,
                    tipo: 'pedido_duplicado_outro_cliente',
                    clienteDonoCodigo: outroClienteComPedido.getString('codigo'),
                    clienteDonoNome: outroClienteComPedido.getString('nome'),
                    clienteDonoId: outroClienteComPedido.id,
                  })

                  // Log explícito no servidor para rastreamento de auditoria
                  console.warn(
                    `[RECONCILIAÇÃO] Conflito de pedido detectado: pedido ${numPedido} já pertence a ${outroClienteComPedido.getString('codigo')} (${outroClienteComPedido.getString('nome')}). Ignorando atribuição para ${targetRec.getString('codigo')} (${targetRec.getString('nome')}).`,
                  )
                }
              } catch (_) {
                // Nenhum outro cliente com esse pedido encontrado -> segue fluxo normal
              }
            }

            if (pedidoConflitante) {
              // Conflito de pedido entre clientes detectado: pula o candidato sem mudar seu estado
              countInalteradas++
              continue
            }

            // Detecção de mudanças / dados alterados para gravação cirúrgica
            let mudou = false

            if (fatValor > 0) {
              if (numbersDifferent(targetRec.getFloat('valor_ultima_compra'), fatValor)) {
                targetRec.set('valor_ultima_compra', fatValor)
                mudou = true
              }
              if (numbersDifferent(targetRec.getFloat('fat_12m_reais'), fatValor)) {
                targetRec.set('fat_12m_reais', fatValor)
                mudou = true
              }
            }

            // Unidade canônica: toneladas_historico em KG; peso_nf_tonelagem em TONELADAS.
            // Coluna de toneladas própria (kg) atualiza o histórico; sem coluna,
            // fallback peso_nf (t) * 1000 somente quando o histórico está vazio/zero.
            if (temTonCol && pesoVal > 0) {
              if (numbersDifferent(targetRec.getFloat('toneladas_historico'), pesoVal)) {
                targetRec.set('toneladas_historico', pesoVal)
                mudou = true
              }
            } else if (!temTonCol) {
              const tonAtualRec = targetRec.getFloat('toneladas_historico') || 0
              const pesoNfEfetivo = pesoNfVal > 0 ? pesoNfVal : pesoVal
              if (tonAtualRec <= 0 && pesoNfEfetivo > 0) {
                const fallbackKg = Number((pesoNfEfetivo * 1000).toFixed(4))
                if (numbersDifferent(targetRec.getFloat('toneladas_historico'), fallbackKg)) {
                  targetRec.set('toneladas_historico', fallbackKg)
                  mudou = true
                }
              }
            }
            // Fallback de replicação do ERP: coluna de toneladas presente mas vazia/zero
            // na linha reconciliada (ex.: GRISANTE). peso_nf_tonelagem (t) > 0 e
            // toneladas_historico = 0 => replica kg; nunca sobrescreve kg > 0 com 0
            // e nunca inventa peso ausente (caso FERMUNK permanece 0).
            const tonFallbackRec = targetRec.getFloat('toneladas_historico') || 0
            if (temTonCol && tonFallbackRec <= 0 && pesoNfVal > 0) {
              const fallbackKgNf = Number((pesoNfVal * 1000).toFixed(4))
              if (numbersDifferent(targetRec.getFloat('toneladas_historico'), fallbackKgNf)) {
                targetRec.set('toneladas_historico', fallbackKgNf)
                mudou = true
              }
            }
            if (
              pesoNfVal > 0 &&
              numbersDifferent(targetRec.getFloat('peso_nf_tonelagem'), pesoNfVal)
            ) {
              targetRec.set('peso_nf_tonelagem', pesoNfVal)
              mudou = true
            }

            if (
              numPedido &&
              stringsDifferent(targetRec.getString('ultimo_pedido_numero'), numPedido)
            ) {
              targetRec.set('ultimo_pedido_numero', numPedido)
              mudou = true
            }

            let diasCalculados = targetRec.getInt('dias_sem_faturar')

            if (rawDataPedido) {
              const parsed = safeParseDate(rawDataPedido)
              if (parsed) {
                const isoFull = parsed.toISOString()
                const isoDate = isoFull.split('T')[0]
                if (datesDifferent(targetRec.getString('ultima_compra'), isoFull)) {
                  targetRec.set('ultima_compra', isoFull)
                  mudou = true
                }
                if (datesDifferent(targetRec.getString('ultimo_faturamento_data'), isoFull)) {
                  targetRec.set('ultimo_faturamento_data', isoFull)
                  mudou = true
                }
                if (datesDifferent(targetRec.getString('ultimo_pedido_data'), isoDate)) {
                  targetRec.set('ultimo_pedido_data', isoDate)
                  mudou = true
                }
                const diffMs = now.getTime() - parsed.getTime()
                diasCalculados = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)))
                if (targetRec.getInt('dias_sem_faturar') !== diasCalculados) {
                  targetRec.set('dias_sem_faturar', diasCalculados)
                  mudou = true
                }
                const novaFaixa =
                  diasCalculados < 60 ? 'recente' : diasCalculados <= 89 ? '60_89' : '90_plus'
                if (targetRec.getString('faixa') !== novaFaixa) {
                  targetRec.set('faixa', novaFaixa)
                  mudou = true
                }
              }
            }

            if (
              row.canal &&
              stringsDifferent(targetRec.getString('canal'), String(row.canal).trim())
            ) {
              targetRec.set('canal', String(row.canal).trim())
              mudou = true
            }
            if (row.vendedor) {
              let vReconc = String(row.vendedor).trim()
              if (stringsDifferent(targetRec.getString('vendedor'), vReconc)) {
                targetRec.set('vendedor', vReconc)
                mudou = true
              }
            }
            if (row.regiao) {
              let regStr = String(row.regiao).trim().toUpperCase()
              if (regStr === 'BRAGANÇA PAULISTA' || regStr === 'BRAGANCA PAULISTA') {
                regStr = 'BRAGANÇA'
              } else if (
                regStr === 'MICRO-REGIÃO' ||
                regStr === 'MICRO REGIAO' ||
                regStr === 'MICRO-REGIAO'
              ) {
                regStr = 'CAMBUÍ'
              } else if (regStr === 'ATACADO') {
                regStr = 'ATACADO'
              }
              if (regStr && stringsDifferent(targetRec.getString('regiao'), regStr)) {
                targetRec.set('regiao', regStr)
                mudou = true
              }
            }

            // REGRA 2: RECONCILIAÇÃO NUNCA MUDA ESTADO PARA "reativado" SOZINHA
            // A importação/reconciliação de faturamento pode ATUALIZAR DADOS DE FATURAMENTO (valor, NF, data de faturamento),
            // mas jamais alterar o estado do cliente para "reativado" nem contar conversão. Reativação só nasce de atendimento real.
            const estadoAtual = targetRec.getString('estado')
            if (estadoAtual === 'reativado') {
              const standbyAteStr = targetRec.getString('standby_ate')
              let emStandby = false
              if (standbyAteStr) {
                const parsedStandby = new Date(standbyAteStr)
                if (!isNaN(parsedStandby.getTime()) && parsedStandby.getTime() > now.getTime()) {
                  emStandby = true
                }
              }

              if (emStandby) {
                // Em standby válido: mantém 'reativado', sem operador nem lock
                if (targetRec.getString('operador') || targetRec.getString('lock_timestamp')) {
                  targetRec.set('operador', '')
                  targetRec.set('lock_timestamp', null)
                  mudou = true
                }
              } else {
                // Standby venceu (ou não configurado) e não faturou recentemente:
                const pedidoConfirmado = targetRec.getBool('pedido_confirmado')
                if (!pedidoConfirmado) {
                  targetRec.set('estado', 'na_base')
                  targetRec.set('operador', '')
                  targetRec.set('lock_timestamp', null)
                  targetRec.set('standby_ate', null)
                  targetRec.set('reativado_em', null)
                  mudou = true
                }
              }
            }

            // Validação de divergência de pedido de reativação salvo para o mesmo cliente
            const pedidoSalvo = targetRec.getString('pedido_reativacao')
            if (pedidoSalvo && numPedido) {
              if (numPedido === pedidoSalvo) {
                if (!targetRec.getBool('pedido_confirmado')) {
                  targetRec.set('pedido_confirmado', true)
                  mudou = true
                }
                countPedidosValidados++
              } else {
                countPedidosDivergentes++
                divergencias.push({
                  codigo: targetRec.getString('codigo') || rawCodigo,
                  nome: targetRec.getString('nome') || rawNome,
                  pedidoEsperado: pedidoSalvo,
                  pedidoPlanilha: numPedido,
                })
              }
            }

            if (mudou) {
              $app.save(targetRec)
              countAtualizadas++
            } else {
              countInalteradas++
            }
            continue
          }

          // ==========================================
          // MODO 2: ENRIQUECIMENTO (MARGEM)
          // ==========================================
          if (modoImportacao === 'enriquecimento_margem') {
            if (!targetRec) {
              countSemCorrespondencia++
              continue
            }

            if (matchBy.startsWith('name')) {
              countMatchesNome++
            }

            let mudou = false

            let targetMargemPerc = null
            if (row.margem_media_perc !== undefined && row.margem_media_perc !== null) {
              targetMargemPerc = parseNumeroPtBr(row.margem_media_perc)
            } else if (row.margem_perc !== undefined && row.margem_perc !== null) {
              targetMargemPerc = parseNumeroPtBr(row.margem_perc)
            }

            let targetMargemReais = null
            if (row.margem_reais !== undefined && row.margem_reais !== null) {
              targetMargemReais = parseNumeroPtBr(row.margem_reais)
            } else if (row.margem_valor !== undefined && row.margem_valor !== null) {
              targetMargemReais = parseNumeroPtBr(row.margem_valor)
            }

            if (
              targetMargemPerc !== null &&
              !isNaN(targetMargemPerc) &&
              numbersDifferent(targetRec.getFloat('margem_media_perc'), targetMargemPerc)
            ) {
              targetRec.set('margem_media_perc', targetMargemPerc)
              mudou = true
            }

            if (
              targetMargemReais !== null &&
              !isNaN(targetMargemReais) &&
              numbersDifferent(targetRec.getFloat('margem_reais'), targetMargemReais)
            ) {
              targetRec.set('margem_reais', targetMargemReais)
              mudou = true
            }

            // Bônus de score se tiver margem > 20%
            const currentScore = targetRec.getInt('score') || 50
            const effMargemPerc =
              targetMargemPerc !== null
                ? targetMargemPerc
                : targetRec.getFloat('margem_media_perc') || 0
            if (effMargemPerc > 20) {
              const novoScore = Math.min(100, currentScore + 10)
              if (novoScore !== currentScore) {
                targetRec.set('score', novoScore)
                mudou = true
              }
            }

            if (mudou) {
              $app.save(targetRec)
              countAtualizadas++
            } else {
              countInalteradas++
            }
            continue
          }

          // ==========================================
          // MODO 3: BASE MESTRE (comportamento completo)
          // ==========================================
          importedCodigos.add(rawCodigo)

          const valorUltimaCompra = parseNumeroPtBr(row.valor_ultima_compra || 0)
          const toneladasHistorico = parseNumeroPtBr(row.toneladas_historico || 0)
          const valorHistorico = parseNumeroPtBr(row.valor_historico || 0)
          const comprasCount = parseInt(row.compras_count || 1, 10) || 1

          let ultimaCompraDate = null
          let diasSemFaturar = 90

          const rawDiasSemFaturar = String(row.dias_sem_faturar || '').trim()
          if (rawDiasSemFaturar) {
            const numDias = parseInt(rawDiasSemFaturar.replace(/\D/g, ''), 10)
            if (!isNaN(numDias)) {
              diasSemFaturar = numDias
            } else if (/novo|sem venda/i.test(rawDiasSemFaturar)) {
              diasSemFaturar = 180
            }
          } else if (row.ultima_compra) {
            const parsed = safeParseDate(row.ultima_compra)
            if (parsed) {
              ultimaCompraDate = parsed.toISOString()
              const diffMs = now.getTime() - parsed.getTime()
              diasSemFaturar = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)))
            }
          }

          const rawFaixa = String(row.faixa || '')
            .toLowerCase()
            .trim()
          let faixa = '90_plus'
          if (rawFaixa.includes('60') && rawFaixa.includes('89')) {
            faixa = '60_89'
          } else if (rawFaixa.includes('90') || rawFaixa.includes('sem venda')) {
            faixa = '90_plus'
          } else if (
            rawFaixa.includes('recente') ||
            rawFaixa.includes('30') ||
            rawFaixa.includes('menor que 60')
          ) {
            faixa = 'recente'
          } else {
            if (diasSemFaturar < 60) {
              faixa = 'recente'
            } else if (diasSemFaturar >= 60 && diasSemFaturar <= 89) {
              faixa = '60_89'
            } else {
              faixa = '90_plus'
            }
          }

          const scoreRecencia = Math.min(100, Math.round((diasSemFaturar / 180) * 100))
          const scoreFreq = Math.min(100, comprasCount * 12)
          const ticketMedio = comprasCount > 0 ? valorHistorico / comprasCount : valorUltimaCompra
          const scoreTicket = Math.min(100, Math.round((ticketMedio / 100000) * 100))
          const scoreSeg = 70

          const calcScore = Math.min(
            100,
            Math.max(
              0,
              Math.round(
                (scoreRecencia * (pesos.recencia || 30)) / 100 +
                  (scoreFreq * (pesos.frequencia || 25)) / 100 +
                  (scoreTicket * (pesos.ticket_tonelagem || 20)) / 100 +
                  (scoreSeg * (pesos.segmento || 10)) / 100,
              ),
            ),
          )

          let rec = targetRec
          const isNew = !rec

          if (isNew) {
            rec = new Record(colClientes)
            rec.set('codigo', rawCodigo)
            rec.set('nome', rawNome)
            if (row.cpf_cnpj) rec.set('cpf_cnpj', String(row.cpf_cnpj).trim())
            if (row.telefone) rec.set('telefone', String(row.telefone).replace(/\D/g, ''))
            if (row.whatsapp) rec.set('whatsapp', String(row.whatsapp).replace(/\D/g, ''))
            if (row.email) rec.set('email', String(row.email).trim())

            let locStr = ''
            if (rawCidade || rawEstado) {
              locStr = [rawCidade, rawEstado].filter(Boolean).join(' - ')
            } else if (row.endereco) {
              locStr = String(row.endereco).trim()
            }
            if (locStr) rec.set('endereco', locStr)

            const rawCanal = String(row.canal || '')
              .trim()
              .toUpperCase()
            const rawReg = String(row.regiao || '').trim()
            let parsedReg = rawReg ? rawReg.toUpperCase() : 'Sem Região'
            if (rawCanal === 'ATACADO') {
              // Regra da Frente 1: canal ATACADO -> regiao ATACADO independente do que vier na planilha
              parsedReg = 'ATACADO'
            } else if (parsedReg === 'BRAGANÇA PAULISTA' || parsedReg === 'BRAGANCA PAULISTA') {
              parsedReg = 'BRAGANÇA'
            } else if (
              parsedReg === 'MICRO-REGIÃO' ||
              parsedReg === 'MICRO REGIAO' ||
              parsedReg === 'MICRO-REGIAO'
            ) {
              parsedReg = 'CAMBUÍ'
            } else if (parsedReg === 'ATACADO') {
              parsedReg = 'ATACADO'
            }
            rec.set('regiao', parsedReg)

            let vendedorRow = String(row.vendedor || '').trim()
            if (!vendedorRow && parsedReg !== 'Sem Região' && regioesMap[parsedReg]) {
              vendedorRow = vendedorPadraoDaRegiao(parsedReg, row.tipo_vendedor)
            }
            if (vendedorRow) {
              rec.set('vendedor', vendedorRow)
            }

            let segNorm = ''
            if (row.segmento) {
              const segRaw = String(row.segmento).trim()
              segNorm = segRaw
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[._\-\/\\,;:]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()

              let finalSeg = segRaw
              if (
                segNorm.includes('ind trans') ||
                segNorm.includes('industria de transf') ||
                segNorm.includes('transformacao') ||
                segNorm.includes('ind man') ||
                segNorm.includes('metalurg') ||
                segNorm.includes('industrial') ||
                segNorm.includes('manufat')
              ) {
                finalSeg = 'Indústria de transformação'
              } else if (
                segNorm === 'lmc' ||
                segNorm === 'l m c' ||
                segNorm.includes('loja de mat') ||
                segNorm.includes('loja mat') ||
                segNorm.includes('material de const') ||
                segNorm.includes('mat construcao') ||
                segNorm.includes('materiais de const')
              ) {
                finalSeg = 'Loja de Material de Construção'
              } else if (
                segNorm.includes('deposito') ||
                segNorm.includes('armador') ||
                segNorm.includes('corte e dobra') ||
                segNorm.includes('corte dobra')
              ) {
                finalSeg = 'Depósito (armadores)'
              } else if (segNorm.includes('estrutur') || segNorm.includes('estrutura metal')) {
                finalSeg = 'Estruturista'
              } else if (segNorm.includes('calheir') || segNorm.includes('calha')) {
                finalSeg = 'Calheiros'
              } else if (
                segNorm.includes('construt') ||
                segNorm.includes('engenh') ||
                segNorm.includes('obra')
              ) {
                finalSeg = 'Construtora'
              } else if (segNorm.includes('distrib')) {
                finalSeg = 'Distribuidor'
              } else if (segNorm.includes('investid') || segNorm.includes('incorporad')) {
                finalSeg = 'Investidor'
              } else if (
                segNorm.includes('laje') ||
                segNorm.includes('pre mold') ||
                segNorm.includes('premold')
              ) {
                finalSeg = 'Lajeiro'
              } else if (segNorm.includes('pedreir') || segNorm.includes('mestre de obra')) {
                finalSeg = 'Pedreiro'
              } else if (
                segNorm.includes('rural') ||
                segNorm.includes('agric') ||
                segNorm.includes('agro') ||
                segNorm.includes('produtor') ||
                segNorm.includes('fazend')
              ) {
                finalSeg = 'Produtor rural'
              } else if (segNorm.includes('revend') || segNorm.includes('comercio varej')) {
                finalSeg = 'Revenda'
              } else if (segNorm.includes('serralh') || segNorm.includes('ferrag')) {
                finalSeg = 'Serralheiro'
              } else if (
                segNorm.includes('cliente final') ||
                segNorm.includes('consumidor final') ||
                segNorm.includes('pessoa fisica') ||
                segNorm.includes('consumidor') ||
                segNorm === 'final'
              ) {
                finalSeg = 'Cliente final'
              }
              rec.set('segmento', finalSeg)
            }

            if (ultimaCompraDate) {
              rec.set('ultima_compra', ultimaCompraDate)
              rec.set('ultimo_faturamento_data', ultimaCompraDate)
            }
            rec.set('valor_ultima_compra', valorUltimaCompra)
            rec.set('toneladas_historico', toneladasHistorico)
            rec.set('valor_historico', valorHistorico)
            rec.set('compras_count', comprasCount)
            rec.set('dias_sem_faturar', diasSemFaturar)
            rec.set('faixa', faixa)

            if (row.canal) rec.set('canal', String(row.canal).trim())
            if (row.margem_media_perc !== undefined && row.margem_media_perc !== null) {
              rec.set('margem_media_perc', parseNumeroPtBr(row.margem_media_perc))
            }
            if (row.margem_reais !== undefined && row.margem_reais !== null) {
              rec.set('margem_reais', parseNumeroPtBr(row.margem_reais))
            }
            if (row.peso_nf_tonelagem !== undefined && row.peso_nf_tonelagem !== null) {
              rec.set('peso_nf_tonelagem', parseNumeroPtBr(row.peso_nf_tonelagem))
            }
            if (row.fat_12m_reais !== undefined && row.fat_12m_reais !== null) {
              rec.set('fat_12m_reais', parseNumeroPtBr(row.fat_12m_reais))
            }
            if (row.frequencia_compras_12m !== undefined && row.frequencia_compras_12m !== null) {
              rec.set('frequencia_compras_12m', parseNumeroPtBr(row.frequencia_compras_12m))
            }
            if (row.tipo_vendedor) rec.set('tipo_vendedor', String(row.tipo_vendedor).trim())
            if (row.ultimo_pedido_numero || row.pedido) {
              rec.set('ultimo_pedido_numero', String(row.ultimo_pedido_numero || row.pedido).trim())
            }
            if (row.ultimo_pedido_data) {
              const dPed = safeParseDate(row.ultimo_pedido_data)
              if (dPed) {
                rec.set('ultimo_pedido_data', dPed.toISOString().split('T')[0])
              }
            }

            rec.set('score', calcScore)

            // Extração de DDD do telefone / whatsapp
            const telDddRaw = (
              rec.getString('telefone') ||
              rec.getString('whatsapp') ||
              ''
            ).replace(/\D/g, '')
            let dddCalculado = ''
            if (telDddRaw) {
              let sDdd = telDddRaw
              if (sDdd.startsWith('0')) sDdd = sDdd.slice(1)
              if (sDdd.startsWith('55') && sDdd.length >= 12) sDdd = sDdd.slice(2)
              dddCalculado = sDdd.slice(0, 2)
            }
            rec.set('ddd_telefone', dddCalculado)

            // Classificação da base_categoria:
            // 1. ATACADO fora do mapa: ddd fora de 11,12,13,14,15,16,17,18,19
            // 2. Base Cliente Final: documento CPF ou não identificado E <= 2 compras nos últimos 24 meses
            const cleanDoc = String(rec.getString('cpf_cnpj') || '').replace(/\D/g, '')
            const isCpfOuNaoIdentificado = cleanDoc.length === 11 || !cleanDoc
            const isClienteFinalComportamento =
              isCpfOuNaoIdentificado &&
              comprasCount <= 2 &&
              (segNorm === 'cliente final' ||
                segNorm.includes('cliente final') ||
                segNorm.includes('consumidor')) &&
              (diasSemFaturar <= 730 || diasSemFaturar === 0)

            if (
              parsedReg === 'ATACADO' &&
              (!dddCalculado ||
                !['11', '12', '13', '14', '15', '16', '17', '18', '19'].includes(dddCalculado))
            ) {
              rec.set('base_categoria', 'atacado_fora_mapa')
            } else if (isClienteFinalComportamento) {
              rec.set('base_categoria', 'cliente_final')
            } else {
              rec.set('base_categoria', 'normal')
            }

            // Resolução de dono por conjunto de pistas (Item A e D):
            // 1. Extração do vendedor sem prefixo de canal
            const vendUp = vendedorRow
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toUpperCase()
              .trim()
            let vNomeLimpo = vendUp
            const pfxList = ['VARE - ', 'VCORP - ', 'VAREXT - ', 'ATR - ', 'VARC - ']
            for (let px = 0; px < pfxList.length; px++) {
              if (vNomeLimpo.startsWith(pfxList[px])) {
                vNomeLimpo = vNomeLimpo.slice(pfxList[px].length).trim()
                break
              }
            }

            // Cruzamento com lista de membros ativos (nomes completos e primeiros nomes)
            const equipeNomesAtivos = [
              'ALESSANDRO',
              'LEIZ',
              'HELOA',
              'DYOVANA',
              'JOSIANE',
              'KAYLANE',
              'PETERSON',
              'BRUNA',
              'THAIS',
              'PAOLA',
              'VITORIA',
              'JOSE',
              'FELIPE',
              'MILENA',
              'CAMILA',
              'JENNIFER',
              'GABRIELA',
              'JESSICA',
              'GUSTAVO',
              'INAYARA',
              'TAINARA',
              'JULIANO',
              'EDMILA',
              'ARIANE',
              'MATHEUS',
              'JULIO',
              'LARISSA',
              'WILSON',
              'PRISCILA',
              'RAFAELA',
              'ANDERSON',
            ]
            let temDonoNaEquipe = false
            let regraCasou = ''
            if (!vendUp) {
              temDonoNaEquipe = true
              regraCasou = 'vendedor_vazio'
            } else if (
              vNomeLimpo === 'RAFAELA RESENDE' ||
              vNomeLimpo === 'RAFAELA' ||
              vNomeLimpo.includes('RAFAELA')
            ) {
              temDonoNaEquipe = true
              regraCasou = 'regra_1_ou_2_rafaela'
            } else if (
              equipeNomesAtivos.some((n) => vendUp.includes(n) || vNomeLimpo.includes(n))
            ) {
              temDonoNaEquipe = true
              regraCasou = 'regra_1_ou_2_equipe'
            } else if (parsedReg && regioesMap[parsedReg]) {
              const regObj = regioesMap[parsedReg]
              const tVend = String(row.tipo_vendedor || '').toUpperCase()
              const ve = (regObj.getString('vendedor_externo') || '').toUpperCase()
              const esp = (regObj.getString('especialista') || '').toUpperCase()
              const corp = (regObj.getString('corporativo') || '').toUpperCase()
              if (
                (tVend === 'VARE' || tVend === 'ESPECIALISTA') &&
                esp &&
                equipeNomesAtivos.some((n) => esp.includes(n))
              ) {
                temDonoNaEquipe = true
                regraCasou = 'regra_3_papel_especialista'
              } else if (tVend === 'VAREXT' && ve && equipeNomesAtivos.some((n) => ve.includes(n))) {
                temDonoNaEquipe = true
                regraCasou = 'regra_3_papel_vendedor_externo'
              } else if (
                tVend === 'VCORP' &&
                corp &&
                equipeNomesAtivos.some((n) => corp.includes(n))
              ) {
                temDonoNaEquipe = true
                regraCasou = 'regra_3_papel_corporativo'
              }
            }
            rec.set('sem_dono_equipe', !temDonoNaEquipe)

            // REGRA M3: A importação da Base Mestre NUNCA carimba estado 'reativado' sozinha.
            // Ela atualiza dados cadastrais e de faturamento apenas. Reativação exige operador real.
            // Se a linha trouxer faixa 'recente' (faturou < 60 dias), o cliente entra como 'na_base'
            // e é registrado em divergências/revisão para auditoria, sem virar reativado fantasma.
            rec.set('estado', 'na_base')
            if (faixa === 'recente') {
              divergencias.push({
                codigo: rawCodigo,
                nome: rawNome,
                tipo: 'base_mestre_faixa_recente',
                detalhe:
                  'Cliente novo na Base Mestre possui faturamento recente (<60 dias). Cadastrado como na_base sem operador; marcado para auditoria/revisão.',
              })
            }
            rec.set('origem', 'importacao')

            $app.save(rec)
            clientsByCode[rawCodigo] = rec
            countNovas++
          } else {
            // Cliente existente: comparação campo a campo (importação incremental real)
            let mudou = false

            if (stringsDifferent(rec.getString('nome'), rawNome)) {
              rec.set('nome', rawNome)
              mudou = true
            }
            if (
              row.cpf_cnpj &&
              stringsDifferent(rec.getString('cpf_cnpj'), String(row.cpf_cnpj).trim())
            ) {
              rec.set('cpf_cnpj', String(row.cpf_cnpj).trim())
              mudou = true
            }
            if (row.telefone) {
              const cleanTel = String(row.telefone).replace(/\D/g, '')
              if (cleanTel && stringsDifferent(rec.getString('telefone'), cleanTel)) {
                rec.set('telefone', cleanTel)
                mudou = true
              }
            }
            if (row.whatsapp) {
              const cleanWpp = String(row.whatsapp).replace(/\D/g, '')
              if (cleanWpp && stringsDifferent(rec.getString('whatsapp'), cleanWpp)) {
                rec.set('whatsapp', cleanWpp)
                mudou = true
              }
            }
            if (row.email && stringsDifferent(rec.getString('email'), String(row.email).trim())) {
              rec.set('email', String(row.email).trim())
              mudou = true
            }

            let newLoc = ''
            if (rawCidade || rawEstado) {
              newLoc = [rawCidade, rawEstado].filter(Boolean).join(' - ')
            } else if (row.endereco) {
              newLoc = String(row.endereco).trim()
            }
            if (newLoc && stringsDifferent(rec.getString('endereco'), newLoc)) {
              rec.set('endereco', newLoc)
              mudou = true
            }

            const rawCanalExistente = String(row.canal || rec.getString('canal') || '')
              .trim()
              .toUpperCase()
            const rawReg = String(row.regiao || '').trim()
            let parsedReg = rawReg ? rawReg.toUpperCase() : 'Sem Região'
            if (rawCanalExistente === 'ATACADO') {
              parsedReg = 'ATACADO'
            } else if (parsedReg === 'BRAGANÇA PAULISTA' || parsedReg === 'BRAGANCA PAULISTA') {
              parsedReg = 'BRAGANÇA'
            } else if (
              parsedReg === 'MICRO-REGIÃO' ||
              parsedReg === 'MICRO REGIAO' ||
              parsedReg === 'MICRO-REGIAO'
            ) {
              parsedReg = 'CAMBUÍ'
            } else if (parsedReg === 'ATACADO') {
              parsedReg = 'ATACADO'
            }
            if (stringsDifferent(rec.getString('regiao'), parsedReg)) {
              rec.set('regiao', parsedReg)
              mudou = true
            }

            let vendedorRow = String(row.vendedor || '').trim()
            if (!vendedorRow && parsedReg !== 'Sem Região' && regioesMap[parsedReg]) {
              vendedorRow = vendedorPadraoDaRegiao(parsedReg, row.tipo_vendedor || rec.getString('tipo_vendedor'))
            }
            if (vendedorRow) {
            }
            if (vendedorRow && stringsDifferent(rec.getString('vendedor'), vendedorRow)) {
              rec.set('vendedor', vendedorRow)
              mudou = true
            }

            // Atualização de ddd_telefone
            const telDddRawExist = (
              rec.getString('telefone') ||
              rec.getString('whatsapp') ||
              ''
            ).replace(/\D/g, '')
            let dddCalcExist = ''
            if (telDddRawExist) {
              let sDdd = telDddRawExist
              if (sDdd.startsWith('0')) sDdd = sDdd.slice(1)
              if (sDdd.startsWith('55') && sDdd.length >= 12) sDdd = sDdd.slice(2)
              dddCalcExist = sDdd.slice(0, 2)
            }
            if (stringsDifferent(rec.getString('ddd_telefone'), dddCalcExist)) {
              rec.set('ddd_telefone', dddCalcExist)
              mudou = true
            }

            // Atualização de base_categoria
            const cleanDocExist = String(rec.getString('cpf_cnpj') || '').replace(/\D/g, '')
            const isCpfOuNaoIdentificadoExist = cleanDocExist.length === 11 || !cleanDocExist
            const segAtualNorm = (rec.getString('segmento') || '')
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
            const isClienteFinalComportamentoExist =
              isCpfOuNaoIdentificadoExist &&
              comprasCount <= 2 &&
              (segAtualNorm === 'cliente final' ||
                segAtualNorm.includes('cliente final') ||
                segAtualNorm.includes('consumidor')) &&
              (diasSemFaturar <= 730 || diasSemFaturar === 0)

            let novaBaseCat = rec.getString('base_categoria') || 'normal'
            if (
              parsedReg === 'ATACADO' &&
              (!dddCalcExist ||
                !['11', '12', '13', '14', '15', '16', '17', '18', '19'].includes(dddCalcExist))
            ) {
              novaBaseCat = 'atacado_fora_mapa'
            } else if (isClienteFinalComportamentoExist && novaBaseCat !== 'atacado_fora_mapa') {
              novaBaseCat = 'cliente_final'
            }
            if (stringsDifferent(rec.getString('base_categoria'), novaBaseCat)) {
              rec.set('base_categoria', novaBaseCat)
              mudou = true
            }

            // Atualização de sem_dono_equipe por conjunto de pistas (Item A e D)
            const vendUpExist = (vendedorRow || rec.getString('vendedor') || '')
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toUpperCase()
              .trim()
            let vNomeLimpoExist = vendUpExist
            const pfxListExist = ['VARE - ', 'VCORP - ', 'VAREXT - ', 'ATR - ', 'VARC - ']
            for (let px = 0; px < pfxListExist.length; px++) {
              if (vNomeLimpoExist.startsWith(pfxListExist[px])) {
                vNomeLimpoExist = vNomeLimpoExist.slice(pfxListExist[px].length).trim()
                break
              }
            }

            const equipeNomesAtivosExist = [
              'ALESSANDRO',
              'LEIZ',
              'HELOA',
              'DYOVANA',
              'JOSIANE',
              'KAYLANE',
              'PETERSON',
              'BRUNA',
              'THAIS',
              'PAOLA',
              'VITORIA',
              'JOSE',
              'FELIPE',
              'MILENA',
              'CAMILA',
              'JENNIFER',
              'GABRIELA',
              'JESSICA',
              'GUSTAVO',
              'INAYARA',
              'TAINARA',
              'JULIANO',
              'EDMILA',
              'ARIANE',
              'MATHEUS',
              'JULIO',
              'LARISSA',
              'WILSON',
              'PRISCILA',
              'RAFAELA',
              'ANDERSON',
            ]
            let temDonoExist = false
            if (!vendUpExist) {
              temDonoExist = true
            } else if (
              vNomeLimpoExist === 'RAFAELA RESENDE' ||
              vNomeLimpoExist === 'RAFAELA' ||
              vNomeLimpoExist.includes('RAFAELA')
            ) {
              temDonoExist = true
            } else if (
              equipeNomesAtivosExist.some(
                (n) => vendUpExist.includes(n) || vNomeLimpoExist.includes(n),
              )
            ) {
              temDonoExist = true
            } else if (parsedReg && regioesMap[parsedReg]) {
              const regObj = regioesMap[parsedReg]
              const tVend = String(
                row.tipo_vendedor || rec.getString('tipo_vendedor') || '',
              ).toUpperCase()
              const ve = (regObj.getString('vendedor_externo') || '').toUpperCase()
              const esp = (regObj.getString('especialista') || '').toUpperCase()
              const corp = (regObj.getString('corporativo') || '').toUpperCase()
              if (
                (tVend === 'VARE' || tVend === 'ESPECIALISTA') &&
                esp &&
                equipeNomesAtivosExist.some((n) => esp.includes(n))
              ) {
                temDonoExist = true
              } else if (
                tVend === 'VAREXT' &&
                ve &&
                equipeNomesAtivosExist.some((n) => ve.includes(n))
              ) {
                temDonoExist = true
              } else if (
                tVend === 'VCORP' &&
                corp &&
                equipeNomesAtivosExist.some((n) => corp.includes(n))
              ) {
                temDonoExist = true
              }
            }
            if (rec.getBool('sem_dono_equipe') !== !temDonoExist) {
              rec.set('sem_dono_equipe', !temDonoExist)
              mudou = true
            }

            if (row.segmento) {
              const segRaw = String(row.segmento).trim()
              const segNorm = segRaw
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[._\-\/\\,;:]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()

              let finalSeg = segRaw
              if (
                segNorm.includes('ind trans') ||
                segNorm.includes('industria de transf') ||
                segNorm.includes('transformacao') ||
                segNorm.includes('ind man') ||
                segNorm.includes('metalurg') ||
                segNorm.includes('industrial') ||
                segNorm.includes('manufat')
              ) {
                finalSeg = 'Indústria de transformação'
              } else if (
                segNorm === 'lmc' ||
                segNorm === 'l m c' ||
                segNorm.includes('loja de mat') ||
                segNorm.includes('loja mat') ||
                segNorm.includes('material de const') ||
                segNorm.includes('mat construcao') ||
                segNorm.includes('materiais de const')
              ) {
                finalSeg = 'Loja de Material de Construção'
              } else if (
                segNorm.includes('deposito') ||
                segNorm.includes('armador') ||
                segNorm.includes('corte e dobra') ||
                segNorm.includes('corte dobra')
              ) {
                finalSeg = 'Depósito (armadores)'
              } else if (segNorm.includes('estrutur') || segNorm.includes('estrutura metal')) {
                finalSeg = 'Estruturista'
              } else if (segNorm.includes('calheir') || segNorm.includes('calha')) {
                finalSeg = 'Calheiros'
              } else if (
                segNorm.includes('construt') ||
                segNorm.includes('engenh') ||
                segNorm.includes('obra')
              ) {
                finalSeg = 'Construtora'
              } else if (segNorm.includes('distrib')) {
                finalSeg = 'Distribuidor'
              } else if (segNorm.includes('investid') || segNorm.includes('incorporad')) {
                finalSeg = 'Investidor'
              } else if (
                segNorm.includes('laje') ||
                segNorm.includes('pre mold') ||
                segNorm.includes('premold')
              ) {
                finalSeg = 'Lajeiro'
              } else if (segNorm.includes('pedreir') || segNorm.includes('mestre de obra')) {
                finalSeg = 'Pedreiro'
              } else if (
                segNorm.includes('rural') ||
                segNorm.includes('agric') ||
                segNorm.includes('agro') ||
                segNorm.includes('produtor') ||
                segNorm.includes('fazend')
              ) {
                finalSeg = 'Produtor rural'
              } else if (segNorm.includes('revend') || segNorm.includes('comercio varej')) {
                finalSeg = 'Revenda'
              } else if (segNorm.includes('serralh') || segNorm.includes('ferrag')) {
                finalSeg = 'Serralheiro'
              } else if (
                segNorm.includes('cliente final') ||
                segNorm.includes('consumidor final') ||
                segNorm.includes('pessoa fisica') ||
                segNorm.includes('consumidor') ||
                segNorm === 'final'
              ) {
                finalSeg = 'Cliente final'
              }
              if (stringsDifferent(rec.getString('segmento'), finalSeg)) {
                rec.set('segmento', finalSeg)
                mudou = true
              }
            }

            if (
              ultimaCompraDate &&
              datesDifferent(rec.getString('ultima_compra'), ultimaCompraDate)
            ) {
              rec.set('ultima_compra', ultimaCompraDate)
              rec.set('ultimo_faturamento_data', ultimaCompraDate)
              mudou = true
            }

            if (numbersDifferent(rec.getFloat('valor_ultima_compra'), valorUltimaCompra)) {
              rec.set('valor_ultima_compra', valorUltimaCompra)
              mudou = true
            }
            // toneladas_historico em kg (canônico): NUNCA sobrescrever valor > 0 com 0;
            // sem coluna/valor na planilha, fallback peso_nf (t) * 1000 quando histórico vazio.
            const tonHistoricoAtual = rec.getFloat('toneladas_historico') || 0
            if (toneladasHistorico > 0 && numbersDifferent(tonHistoricoAtual, toneladasHistorico)) {
              rec.set('toneladas_historico', toneladasHistorico)
              mudou = true
            } else if (toneladasHistorico <= 0 && tonHistoricoAtual <= 0) {
              const pesoNfLinha =
                row.peso_nf_tonelagem !== undefined && row.peso_nf_tonelagem !== null
                  ? parseNumeroPtBr(row.peso_nf_tonelagem)
                  : 0
              if (pesoNfLinha > 0) {
                const fallbackKgM3 = Number((pesoNfLinha * 1000).toFixed(4))
                if (numbersDifferent(tonHistoricoAtual, fallbackKgM3)) {
                  rec.set('toneladas_historico', fallbackKgM3)
                  mudou = true
                }
              }
            }
            if (numbersDifferent(rec.getFloat('valor_historico'), valorHistorico)) {
              rec.set('valor_historico', valorHistorico)
              mudou = true
            }
            if (rec.getInt('compras_count') !== comprasCount) {
              rec.set('compras_count', comprasCount)
              mudou = true
            }
            if (rec.getInt('dias_sem_faturar') !== diasSemFaturar) {
              rec.set('dias_sem_faturar', diasSemFaturar)
              mudou = true
            }
            if (stringsDifferent(rec.getString('faixa'), faixa)) {
              rec.set('faixa', faixa)
              mudou = true
            }

            if (row.canal && stringsDifferent(rec.getString('canal'), String(row.canal).trim())) {
              rec.set('canal', String(row.canal).trim())
              mudou = true
            }
            if (
              row.margem_media_perc !== undefined &&
              row.margem_media_perc !== null &&
              numbersDifferent(
                rec.getFloat('margem_media_perc'),
                parseNumeroPtBr(row.margem_media_perc),
              )
            ) {
              rec.set('margem_media_perc', parseNumeroPtBr(row.margem_media_perc))
              mudou = true
            }
            if (
              row.margem_reais !== undefined &&
              row.margem_reais !== null &&
              numbersDifferent(rec.getFloat('margem_reais'), parseNumeroPtBr(row.margem_reais))
            ) {
              rec.set('margem_reais', parseNumeroPtBr(row.margem_reais))
              mudou = true
            }
            if (
              row.peso_nf_tonelagem !== undefined &&
              row.peso_nf_tonelagem !== null &&
              numbersDifferent(
                rec.getFloat('peso_nf_tonelagem'),
                parseNumeroPtBr(row.peso_nf_tonelagem),
              )
            ) {
              rec.set('peso_nf_tonelagem', parseNumeroPtBr(row.peso_nf_tonelagem))
              mudou = true
            }
            if (
              row.fat_12m_reais !== undefined &&
              row.fat_12m_reais !== null &&
              numbersDifferent(rec.getFloat('fat_12m_reais'), parseNumeroPtBr(row.fat_12m_reais))
            ) {
              rec.set('fat_12m_reais', parseNumeroPtBr(row.fat_12m_reais))
              mudou = true
            }
            if (
              row.frequencia_compras_12m !== undefined &&
              row.frequencia_compras_12m !== null &&
              numbersDifferent(
                rec.getFloat('frequencia_compras_12m'),
                parseNumeroPtBr(row.frequencia_compras_12m),
              )
            ) {
              rec.set('frequencia_compras_12m', parseNumeroPtBr(row.frequencia_compras_12m))
              mudou = true
            }
            if (
              row.tipo_vendedor &&
              stringsDifferent(rec.getString('tipo_vendedor'), String(row.tipo_vendedor).trim())
            ) {
              rec.set('tipo_vendedor', String(row.tipo_vendedor).trim())
              mudou = true
            }
            const numPed = String(row.ultimo_pedido_numero || row.pedido || '').trim()
            if (numPed && stringsDifferent(rec.getString('ultimo_pedido_numero'), numPed)) {
              rec.set('ultimo_pedido_numero', numPed)
              mudou = true
            }
            if (row.ultimo_pedido_data) {
              const dPed = safeParseDate(row.ultimo_pedido_data)
              if (dPed) {
                const sPed = dPed.toISOString().split('T')[0]
                if (datesDifferent(rec.getString('ultimo_pedido_data'), sPed)) {
                  rec.set('ultimo_pedido_data', sPed)
                  mudou = true
                }
              }
            }

            const tentativas = rec.getInt('tentativas_sem_contato') || 0
            const finalScore = Math.max(0, calcScore - tentativas * 5)
            if (rec.getInt('score') !== finalScore) {
              rec.set('score', finalScore)
              mudou = true
            }

            const currentEstado = rec.getString('estado')
            const recTemPedidoEmAberto = rec.getBool('pedido_em_aberto')

            if (recTemPedidoEmAberto) {
              // Cliente possui pedido em aberto aguardando faturamento:
              // Preservar na base e manter operador responsável para complementação de dados.
            } else if (faixa === 'recente') {
              // REGRA M3: A importação da Base Mestre NUNCA muda estado para 'reativado'.
              // Mantém o estado atual do cliente e apenas registra divergência se não for reativado oficial.
              if (currentEstado !== 'reativado') {
                divergencias.push({
                  codigo: rawCodigo,
                  nome: rawNome,
                  tipo: 'base_mestre_faixa_recente_existente',
                  detalhe: `Cliente com faturamento recente (<60 dias) na Base Mestre. Estado preservado como '${currentEstado}'; registrado para auditoria/revisão sem virar reativado fantasma.`,
                })
              }
            } else if (currentEstado === 'reativado') {
              // Na Base Mestre para cliente existente que já era 'reativado' e a planilha trouxe faixa 60_89 ou 90_plus:
              // Preservar se estiver na janela de standby de 60 dias
              const standbyAteStr = rec.getString('standby_ate')
              let emStandby = false
              if (standbyAteStr) {
                const parsedStandby = new Date(standbyAteStr)
                if (!isNaN(parsedStandby.getTime()) && parsedStandby.getTime() > now.getTime()) {
                  emStandby = true
                }
              }
              if (emStandby) {
                if (rec.getString('operador') || rec.getString('lock_timestamp')) {
                  rec.set('operador', '')
                  rec.set('lock_timestamp', null)
                  mudou = true
                }
              } else {
                const pedidoConfirmado = rec.getBool('pedido_confirmado')
                if (!pedidoConfirmado) {
                  rec.set('estado', 'na_base')
                  rec.set('operador', '')
                  rec.set('lock_timestamp', null)
                  rec.set('standby_ate', null)
                  rec.set('reativado_em', null)
                  mudou = true
                }
              }
            }

            const pedidoSalvo = rec.getString('pedido_reativacao')
            const pedidoPlanilha = String(row.pedido || row.numero_pedido || '').trim()
            if (pedidoPlanilha) {
              try {
                const safePedMestre = pedidoPlanilha.replace(/'/g, "''")
                const outroClienteComPedidoMestre = $app.findFirstRecordByFilter(
                  'clientes',
                  `id != '${rec.id}' && (pedido_reativacao = '${safePedMestre}' || ultimo_pedido_numero = '${safePedMestre}')`,
                )
                if (outroClienteComPedidoMestre) {
                  countPedidosDivergentes++
                  divergencias.push({
                    codigo: rawCodigo,
                    nome: rawNome,
                    pedidoEsperado: `Dono original: ${outroClienteComPedidoMestre.getString('codigo')} - ${outroClienteComPedidoMestre.getString('nome')}`,
                    pedidoPlanilha: pedidoPlanilha,
                    tipo: 'pedido_duplicado_outro_cliente',
                    clienteDonoCodigo: outroClienteComPedidoMestre.getString('codigo'),
                    clienteDonoNome: outroClienteComPedidoMestre.getString('nome'),
                    clienteDonoId: outroClienteComPedidoMestre.id,
                  })
                }
              } catch (_) {}
            }
            if (pedidoSalvo) {
              if (pedidoPlanilha && pedidoPlanilha === pedidoSalvo) {
                if (!rec.getBool('pedido_confirmado')) {
                  rec.set('pedido_confirmado', true)
                  mudou = true
                }
                countPedidosValidados++
              } else if (pedidoPlanilha && pedidoPlanilha !== pedidoSalvo) {
                countPedidosDivergentes++
                divergencias.push({
                  codigo: rawCodigo,
                  nome: rawNome,
                  pedidoEsperado: pedidoSalvo,
                  pedidoPlanilha: pedidoPlanilha,
                })
              }
            }

            if (mudou) {
              $app.save(rec)
              countAtualizadas++
            } else {
              countInalteradas++
            }
            clientsByCode[rawCodigo] = rec
          }
        } catch (rowErr) {
          // Resiliência de registro individual: falhas em campos inválidos ou validação de formato
          // NÃO derrubam o lote inteiro. Rejeitam a linha com detalhe e continuam o lote.
          countRejeitadas++
          const cId = String((row && row.codigo) || '')
            .trim()
            .toUpperCase()
          console.error(
            `[import_planilha] Erro na linha ${linhaNum} (código: ${cId}): ${rowErr.message} | Dados: ${JSON.stringify(row)}`,
          )
          erros.push({
            linha: linhaNum,
            codigo: cId,
            erro: rowErr.message || 'Erro inesperado ao salvar registro',
          })
        }
      }

      // NOTA DE SEGURANÇA SOBRE SUBSTITUIÇÃO TOTAL:
      // O envio da planilha é particionado em chunks/lotes pelo frontend. Cada lote processa de 1.000 a 2.000 linhas.
      // Qualquer suspensão em lote isolado causava falso 'sem_contato' nos clientes dos demais lotes.
      // Para proteger a base contra perda acidental da fila, a desativação só deve ocorrer se todos os códigos
      // do arquivo completo forem conhecidos em um único conjunto. Como cada requisição recebe apenas seu lote,
      // a substituição total cega não deve rebaixar os clientes da base para 'sem_contato'.
      if (substituicaoTotal && modoImportacao === 'base_mestre') {
        console.log(
          `[import_planilha] Substituição total acionada no lote (${rows.length} linhas processadas). Desativação cega ignorada para preservar integridade da fila entre lotes.`,
        )
      }
      // Registrar histórico da importação
      const impRec = new Record(colImportacoes)
      impRec.set('nome_arquivo', fileName)
      impRec.set('modo_importacao', modoImportacao)
      impRec.set('linhas_total', rows.length)
      impRec.set('linhas_importadas', countNovas)
      impRec.set('linhas_atualizadas', countAtualizadas)
      impRec.set('linhas_inalteradas', countInalteradas)
      impRec.set('linhas_rejeitadas', countRejeitadas)
      impRec.set('matches_nome', countMatchesNome)
      impRec.set('sem_correspondencia', countSemCorrespondencia)
      impRec.set('reconciliados_faturaram', countReconciliadosFaturaram)
      impRec.set('pedidos_validados', countPedidosValidados)
      impRec.set('pedidos_divergentes', countPedidosDivergentes)
      impRec.set('linhas_puladas_ativo_fora_base', countPuladosAtivoForaBase)
      impRec.set(
        'status',
        countRejeitadas > 0 && countNovas === 0 && countAtualizadas === 0 && countInalteradas === 0
          ? 'erro'
          : 'concluida',
      )
      impRec.set('detalhes_erro', erros)
      impRec.set('divergencias_pedidos', divergencias)
      impRec.set('substituicao_total', substituicaoTotal)
      impRec.set('criado_por', userId)
      try {
        $app.save(impRec)
      } catch (impSaveErr) {
        console.error(
          `[import_planilha] Falha ao gravar registro em importacoes (${fileName}):`,
          impSaveErr,
        )
      }

      return e.json(200, {
        ok: true,
        importacao_id: impRec.id,
        resumo: {
          total: rows.length,
          modo: modoImportacao,
          novas: countNovas,
          atualizadas: countAtualizadas,
          inalteradas: countInalteradas,
          rejeitadas: countRejeitadas,
          matchesNome: countMatchesNome,
          semCorrespondencia: countSemCorrespondencia,
          semCorrespondenciaLista: semCorrespondenciaLista,
          reconciliadosFaturaram: countReconciliadosFaturaram,
          pedidosValidados: countPedidosValidados,
          pedidosDivergentes: countPedidosDivergentes,
          puladosAtivoForaBase: countPuladosAtivoForaBase,
          erros: erros,
          divergencias: divergencias,
        },
      })
    } catch (err) {
      console.error(
        `[import_planilha] ERRO FATAL no endpoint /backend/v1/import/process-rows: ${err.message}`,
        err.stack,
      )
      return e.json(500, { error: err.message, stack: err.stack })
    }
  },
  $apis.requireAuth(),
)
