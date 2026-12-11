/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  for (const name of ['chat_leituras', 'chat_mensagens', 'chat_conversas']) {
    const collection = app.findCollectionByNameOrId(name)
    if (collection) app.delete(collection)
  }
}, (app) => {})
