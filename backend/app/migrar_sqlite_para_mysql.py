"""Executar uma vez para copiar o SQLite atual para o MySQL central."""
import json
import sqlite3
from pathlib import Path

from app import config
from app import tratativas_db


def main():
    origem = Path(config.TRATATIVAS_DB)
    if not origem.exists():
        raise FileNotFoundError(f"SQLite nao encontrado: {origem}")

    sqlite = sqlite3.connect(origem)
    sqlite.row_factory = sqlite3.Row
    with tratativas_db._con() as mysql:
        with mysql.cursor() as cur:
            registros = sqlite.execute("SELECT * FROM tbl_tratativa ORDER BY id").fetchall()
            for r in registros:
                d = dict(r)
                cur.execute("""INSERT INTO tbl_antichurn_historico
                    (id,chv_ctr_ibge,registrado_em,agente,responsavel_tratamento,resultado,
                     sentimento_inicio,sentimento_fim,causas,acoes,compromisso,data_retorno,
                     observacao,nome_cliente)
                    VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                    ON DUPLICATE KEY UPDATE id=id""",
                    (d["id"], d["chv_ctr_ibge"], d["registrado_em"], d.get("agente"),
                     d.get("responsavel_tratamento"), d["resultado"], d.get("sentimento_inicio"),
                     d.get("sentimento_fim"), d.get("causas") or "[]", d.get("acoes") or "[]",
                     d.get("compromisso"), d.get("data_retorno") or None, d.get("observacao"),
                     d.get("nome_cliente")))

            tabelas = {r[0] for r in sqlite.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if "tbl_tratativa_anexo" in tabelas:
                for r in sqlite.execute("SELECT * FROM tbl_tratativa_anexo ORDER BY id"):
                    d = dict(r)
                    cur.execute("""INSERT INTO tbl_antichurn_tratativa_anexo
                        (id,tratativa_id,nome_original,nome_arquivo,tipo,tamanho,enviado_em)
                        VALUES(%s,%s,%s,%s,%s,%s,%s) ON DUPLICATE KEY UPDATE id=id""",
                        (d["id"], d["tratativa_id"], d["nome_original"], d["nome_arquivo"],
                         d.get("tipo"), d.get("tamanho"), d["enviado_em"]))

            if "tbl_demanda_assumida" in tabelas:
                for r in sqlite.execute("SELECT * FROM tbl_demanda_assumida"):
                    d = dict(r)
                    cur.execute("""INSERT INTO tbl_antichurn_demanda_assumida
                        (chv_ctr_ibge,responsavel,assumido_em,atualizado_em)
                        VALUES(%s,%s,%s,%s)
                        ON DUPLICATE KEY UPDATE responsavel=VALUES(responsavel),
                        assumido_em=VALUES(assumido_em),atualizado_em=VALUES(atualizado_em)""",
                        (d["chv_ctr_ibge"], d["responsavel"], d["assumido_em"], d["atualizado_em"]))

    sqlite.close()
    print(f"Migracao concluida: {len(registros)} tratativas copiadas.")


if __name__ == "__main__":
    main()
