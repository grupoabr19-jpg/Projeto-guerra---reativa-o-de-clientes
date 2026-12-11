"""Importa interações históricas por código de cliente e nome exato do usuário.

Executa auditoria primeiro. --apply faz backup SQLite na VM e insere apenas
eventos ausentes, sem alterar estados atuais de clientes ou suas carteiras.
"""
import argparse
import base64
import hashlib
import json
import pathlib
import subprocess
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from auditar_historico_csv import HOST, KEY, load, norm


def utc_time(value):
    local = datetime.strptime(value, "%d/%m/%Y %H:%M").replace(tzinfo=ZoneInfo("America/Sao_Paulo"))
    return local.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.000Z")


def remote(script):
    result = subprocess.run(
        ["ssh", "-i", str(KEY), "-o", "BatchMode=yes", HOST, "sudo -n python3 -"],
        input=script, text=True, encoding="utf-8", capture_output=True, check=True,
    )
    return json.loads(result.stdout)


READ = r'''
import json, sqlite3
c=sqlite3.connect("file:/opt/pocketbase/pb_data/data.db?mode=ro",uri=True)
c.row_factory=sqlite3.Row
print(json.dumps({
 "users":[dict(x) for x in c.execute("select id,name from users")],
 "clients":[dict(x) for x in c.execute("select id,codigo from clientes")],
 "events":[dict(x) for x in c.execute("select id,cliente,operador,created,tipo,desfecho,conteudo from interacoes")]
},ensure_ascii=False))
'''


def prepare():
    state = remote(READ)
    users = {}
    for row in state["users"]:
        users.setdefault(norm(row["name"]), []).append(row["id"])
    clients = {norm(row["codigo"]): row["id"] for row in state["clients"]}
    existing_ids = {row["id"] for row in state["events"]}
    existing = {(row["cliente"], row["operador"], row["created"][:16],
                 norm(row["tipo"]), norm(row["desfecho"]), norm(row["conteudo"]))
                for row in state["events"]}
    rows = []
    skipped = {}
    seen = set(existing)
    reagendados = {(norm(r["Código"]), norm(r["Operador"]), r["Data Registro"]): r
                   for r in load("reagendados")}
    reativados = {(norm(r["Código"]), norm(r["Operador"]), r["Data Reativação"]): r
                  for r in load("reativados")}
    for row in load("contatos"):
        name = row["Operador"]
        operator_ids = users.get(norm(name), [])
        client_id = clients.get(norm(row["Código"]))
        if len(operator_ids) != 1 or not client_id:
            skipped[name] = skipped.get(name, 0) + 1
            continue
        created = utc_time(row["Data/Hora"])
        source_key = (norm(row["Código"]), norm(name), row["Data/Hora"])
        reag = reagendados.get(source_key)
        reat = reativados.get(source_key)
        reag_date = utc_time(reag["Reagendado Para"]) if reag and reag["Reagendado Para"] else ""
        content = (row["Detalhes"] or "").strip()
        key = (client_id, operator_ids[0], created[:16], norm(row["Tipo"]),
               norm(row["Desfecho"]), norm(content))
        if key in seen:
            continue
        seen.add(key)
        # A chave considera também conteúdo para preservar vários contatos no mesmo minuto.
        digest = hashlib.sha256("\x1f".join(key).encode()).hexdigest()[:15]
        if digest in existing_ids:
            raise RuntimeError("Colisão de ID: " + digest)
        rows.append({
            "id": digest, "cliente": client_id, "operador": operator_ids[0],
            "created": created, "updated": created, "tipo": row["Tipo"],
            "desfecho": row["Desfecho"], "conteudo": content,
            "motivo": (reag["Motivo"] if reag else "") or "",
            "numero_pedido": (reat["Pedido"] if reat else "") or "",
            "estado_anterior": "", "estado_novo": row["Desfecho"],
            "reagendado_para": reag_date,
        })
    return rows, skipped


def apply(rows):
    encoded = base64.b64encode(json.dumps(rows, ensure_ascii=False).encode()).decode()
    script = r'''
import base64, datetime, json, os, sqlite3
rows=json.loads(base64.b64decode("PAYLOAD").decode())
path="/opt/pocketbase/pb_data/data.db"
db=sqlite3.connect(path,timeout=30)
db.execute("pragma busy_timeout=30000")
backup=path+".historico_csv_"+datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")+".bak"
dst=sqlite3.connect(backup)
db.backup(dst)
dst.close()
os.chmod(backup,0o600)
inserted=0
try:
 db.execute("BEGIN IMMEDIATE")
 for row in rows:
  if db.execute("select 1 from interacoes where id=?",(row["id"],)).fetchone():
   continue
  keys=list(row)
  db.execute("insert into interacoes ("+",".join(keys)+") values ("+",".join("?" for _ in keys)+")",
             [row[k] for k in keys])
  inserted+=1
 db.commit()
 print(json.dumps({"backup":backup,"inseridos":inserted,"interacoes_total":db.execute("select count(*) from interacoes").fetchone()[0]}))
except:
 db.rollback()
 raise
'''.replace("PAYLOAD", encoded)
    return remote(script)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    rows, skipped = prepare()
    print(json.dumps({"candidatos": len(rows), "sem_usuario": skipped,
                      "por_tipo": {x: sum(r["tipo"] == x for r in rows) for x in sorted({r["tipo"] for r in rows})}},
                     ensure_ascii=False, indent=2))
    if args.apply:
        print(json.dumps(apply(rows), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
