"""Persistência das tratativas registradas na Central (SQLite, sem servidor)."""
from __future__ import annotations
import json
import sqlite3
from datetime import datetime

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS tbl_tratativa (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chv_ctr_ibge TEXT NOT NULL,
    registrado_em TEXT NOT NULL,
    agente TEXT,
    resultado TEXT NOT NULL,
    sentimento_inicio INTEGER,
    sentimento_fim INTEGER,
    causas TEXT,
    acoes TEXT,
    compromisso TEXT,
    data_retorno TEXT,
    observacao TEXT,
    nome_cliente TEXT
);
CREATE INDEX IF NOT EXISTS ix_trat_chave ON tbl_tratativa(chv_ctr_ibge);
"""


def _con():
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(config.TRATATIVAS_DB)
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    cols = {r["name"] for r in con.execute("PRAGMA table_info(tbl_tratativa)")}
    if "nome_cliente" not in cols:
        con.execute("ALTER TABLE tbl_tratativa ADD COLUMN nome_cliente TEXT")
    con.execute("""CREATE TABLE IF NOT EXISTS tbl_tratativa_anexo (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tratativa_id INTEGER NOT NULL,
        nome_original TEXT NOT NULL, nome_arquivo TEXT NOT NULL, tipo TEXT,
        tamanho INTEGER, enviado_em TEXT NOT NULL,
        FOREIGN KEY(tratativa_id) REFERENCES tbl_tratativa(id))""")
    return con


def inserir(t: dict) -> dict:
    with _con() as con:
        cur = con.execute(
            """INSERT INTO tbl_tratativa (chv_ctr_ibge, registrado_em, agente, resultado, sentimento_inicio,
               sentimento_fim, causas, acoes, compromisso, data_retorno, observacao, nome_cliente)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            (t["chave"], datetime.now().isoformat(timespec="seconds"), t.get("agente"), t["resultado"],
             t.get("sentimento_inicio"), t.get("sentimento_fim"), json.dumps(t.get("causas", []), ensure_ascii=False),
             json.dumps(t.get("acoes", []), ensure_ascii=False), t.get("compromisso"), t.get("data_retorno"),
             t.get("observacao"), t.get("nome_cliente")),
        )
        return obter(cur.lastrowid, con)


def obter(id_: int, con=None) -> dict:
    con = con or _con()
    r = con.execute("SELECT * FROM tbl_tratativa WHERE id = ?", (id_,)).fetchone()
    return _row(r)


def listar(chave: str | None = None) -> list[dict]:
    with _con() as con:
        if chave:
            rows = con.execute("SELECT * FROM tbl_tratativa WHERE chv_ctr_ibge = ? ORDER BY id DESC", (chave,))
        else:
            rows = con.execute("SELECT * FROM tbl_tratativa ORDER BY id DESC")
        return [_row(r) for r in rows]


def _row(r) -> dict:
    d = dict(r)
    d["causas"] = json.loads(d["causas"] or "[]")
    d["acoes"] = json.loads(d["acoes"] or "[]")
    return d


def registrar_anexo(tratativa_id, nome_original, nome_arquivo, tipo, tamanho):
    with _con() as con:
        cur=con.execute("INSERT INTO tbl_tratativa_anexo(tratativa_id,nome_original,nome_arquivo,tipo,tamanho,enviado_em) VALUES(?,?,?,?,?,?)",(tratativa_id,nome_original,nome_arquivo,tipo,tamanho,datetime.now().isoformat(timespec="seconds")))
        return dict(con.execute("SELECT * FROM tbl_tratativa_anexo WHERE id=?",(cur.lastrowid,)).fetchone())

def listar_anexos(tratativa_id):
    with _con() as con: return [dict(r) for r in con.execute("SELECT * FROM tbl_tratativa_anexo WHERE tratativa_id=? ORDER BY id DESC",(tratativa_id,))]
