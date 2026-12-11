"""Compara exportações do sistema original com a base atual; não altera dados."""
import csv
import io
import json
import pathlib
import subprocess
import sys
import unicodedata
from collections import Counter
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parents[1]
DOWNLOADS = pathlib.Path.home() / "Downloads"
KEY = ROOT / "chaves de acesso" / "vm_api_dados" / "ssh-key-2026-10-13.key"
HOST = "opc@api-guerra.agenciaverticale.com.br"
SUFFIX = "_2026-12-08.csv"


def norm(value):
    value = unicodedata.normalize("NFKD", str(value or ""))
    return " ".join("".join(c for c in value if not unicodedata.combining(c)).casefold().split())


def load(name):
    raw = (DOWNLOADS / (name + SUFFIX)).read_text(encoding="utf-8-sig")
    lines = raw.splitlines()
    if lines[0].strip() == "sep=;":
        lines = lines[1:]
    return list(csv.DictReader(io.StringIO("\n".join(lines)), delimiter=";"))


REMOTE = r'''
import json, sqlite3
db = sqlite3.connect("file:/opt/pocketbase/pb_data/data.db?mode=ro", uri=True)
db.row_factory = sqlite3.Row
data = {}
data["users"] = [dict(r) for r in db.execute("SELECT id,name,role,ativo FROM users")]
data["clients"] = [dict(r) for r in db.execute("SELECT id,codigo FROM clientes")]
data["events"] = [dict(r) for r in db.execute(
    "SELECT i.id,i.created,i.tipo,i.desfecho,i.conteudo,c.codigo,u.name AS operador_nome "
    "FROM interacoes i LEFT JOIN clientes c ON c.id=i.cliente LEFT JOIN users u ON u.id=i.operador")]
print(json.dumps(data, ensure_ascii=False))
'''


def main():
    result = subprocess.run(
        ["ssh", "-i", str(KEY), "-o", "BatchMode=yes", HOST, "sudo -n python3 -"],
        input=REMOTE, text=True, encoding="utf-8", capture_output=True, check=True,
    )
    current = json.loads(result.stdout)
    names = {}
    for user in current["users"]:
        names.setdefault(norm(user["name"]), []).append(user)
    codes = {norm(c["codigo"]): c["id"] for c in current["clients"]}
    existing = {(norm(e["codigo"]), norm(e["operador_nome"]), (e["created"] or "")[:16],
                 norm(e["tipo"]), norm(e["desfecho"])) for e in current["events"]}
    counts = Counter()
    missing_users = Counter()
    missing_clients = Counter()
    for row in load("contatos"):
        code, operator = norm(row["Código"]), norm(row["Operador"])
        if code not in codes:
            missing_clients[row["Código"]] += 1
            continue
        if len(names.get(operator, [])) != 1:
            missing_users[row["Operador"]] += 1
            continue
        counts["mapeados"] += 1
        created = datetime.strptime(row["Data/Hora"], "%d/%m/%Y %H:%M").replace(
            tzinfo=ZoneInfo("America/Sao_Paulo")).astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M")
        fingerprint = (code, operator, created, norm(row["Tipo"]), norm(row["Desfecho"]))
        if fingerprint in existing:
            counts["ja_presentes"] += 1
        else:
            counts["a_importar"] += 1
    for name in ("contatos", "vendas_perdidas", "reagendados", "reativados", "followups_programados", "resumo_diario"):
        counts[name] = len(load(name))
    print(json.dumps({
        "linhas": counts, "usuarios_sem_correspondencia": missing_users,
        "clientes_sem_correspondencia": missing_clients,
        "interacoes_atuais": len(existing), "usuarios_atuais": len(current["users"]),
        "clientes_atuais": len(current["clients"]),
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
