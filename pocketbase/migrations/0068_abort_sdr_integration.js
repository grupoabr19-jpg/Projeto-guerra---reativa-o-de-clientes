migrate(
  (app) => {
    // Desativar ou sinalizar configuração sdr_bot_config como inativa
    try {
      const cfg = app.findFirstRecordByData('configuracoes', 'chave', 'sdr_bot_config')
      if (cfg) {
        cfg.set('valor', {
          ativo: false,
          status: 'abortado',
          mensagem: 'Projeto de atendimento via SDR cancelado pelo usuário.',
        })
        app.save(cfg)
      }
    } catch (_) {}

  },
  (app) => {
    // rollback
  },
)
