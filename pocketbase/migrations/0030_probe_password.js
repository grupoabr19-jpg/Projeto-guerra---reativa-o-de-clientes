/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // 0030_probe_password.js
    const thiago = app.findAuthRecordByEmail('_pb_users_auth_', 'thiago.almeida@grupoabr.com.br')
    const seedPassword = $os.getenv('PB_SEED_PASSWORD')
    if (!seedPassword) throw new Error('PB_SEED_PASSWORD é obrigatório')
    const match = thiago.validatePassword(seedPassword)
    console.log('[PROBE] thiago password matches configured seed password:', match)
  },
  (app) => {},
)
