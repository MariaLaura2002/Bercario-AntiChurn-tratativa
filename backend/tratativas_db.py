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
    responsavel_tratamento TEXT,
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
CREATE TABLE IF NOT EXISTS tbl_demanda_assumida (
    chv_ctr_ibge TEXT PRIMARY KEY,
    responsavel TEXT NOT NULL,
    assumido_em TEXT NOT NULL,
    atualizado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_demanda_responsavel ON tbl_demanda_assumida(responsavel);
"""


def _con():
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(config.TRATATIVAS_DB)
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    cols = {r["name"] for r in con.execute("PRAGMA table_info(tbl_tratativa)")}
    if "nome_cliente" not in cols:
        con.execute("ALTER TABLE tbl_tratativa ADD COLUMN nome_cliente TEXT")
    if "responsavel_tratamento" not in cols:
        con.execute("ALTER TABLE tbl_tratativa ADD COLUMN responsavel_tratamento TEXT")
    con.execute("""CREATE TABLE IF NOT EXISTS tbl_tratativa_anexo (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tratativa_id INTEGER NOT NULL,
        nome_original TEXT NOT NULL, nome_arquivo TEXT NOT NULL, tipo TEXT,
        tamanho INTEGER, enviado_em TEXT NOT NULL,
        FOREIGN KEY(tratativa_id) REFERENCES tbl_tratativa(id))""")
    return con


def inserir(t: dict) -> dict:
    with _con() as con:
        cur = con.execute(
            """INSERT INTO tbl_tratativa (chv_ctr_ibge, registrado_em, agente, responsavel_tratamento, resultado, sentimento_inicio,
               sentimento_fim, causas, acoes, compromisso, data_retorno, observacao, nome_cliente)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (t["chave"], datetime.now().isoformat(timespec="seconds"), t.get("agente"), t.get("responsavel_tratamento"), t["resultado"],
             t.get("sentimento_inicio"), t.get("sentimento_fim"), json.dumps(t.get("causas", []), ensure_ascii=False),
             json.dumps(t.get("acoes", []), ensure_ascii=False), t.get("compromisso"), t.get("data_retorno"),
             t.get("observacao"), t.get("nome_cliente")),
        )
        return obter(cur.lastrowid, con)


def atualizar(id_: int, t: dict) -> dict | None:
    campos = [
        "nome_cliente", "responsavel_tratamento", "resultado", "sentimento_inicio",
        "sentimento_fim", "causas", "acoes", "compromisso", "data_retorno",
        "observacao",
    ]
    valores = []
    for campo in campos:
        valor = t.get(campo)
        if campo in {"causas", "acoes"}:
            valor = json.dumps(valor or [], ensure_ascii=False)
        valores.append(valor)
    with _con() as con:
        existe = con.execute("SELECT id FROM tbl_tratativa WHERE id = ?", (id_,)).fetchone()
        if not existe:
            return None
        atribuicoes = ", ".join(f"{campo} = ?" for campo in campos)
        con.execute(f"UPDATE tbl_tratativa SET {atribuicoes} WHERE id = ?", (*valores, id_))
        return obter(id_, con)


def obter(id_: int, con=None) -> dict:
    con = con or _con()
    r = con.execute("SELECT * FROM tbl_tratativa WHERE id = ?", (id_,)).fetchone()
    return _row(r)


def excluir(id_: int) -> bool:
    with _con() as con:
        existe = con.execute("SELECT id FROM tbl_tratativa WHERE id = ?", (id_,)).fetchone()
        if not existe:
            return False
        con.execute("DELETE FROM tbl_tratativa_anexo WHERE tratativa_id = ?", (id_,))
        con.execute("DELETE FROM tbl_tratativa WHERE id = ?", (id_,))
        return True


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


# -------- Controle de demandas assumidas --------
def listar_demandas_assumidas() -> list[dict]:
    with _con() as con:
        return [dict(r) for r in con.execute(
            "SELECT chv_ctr_ibge, responsavel, assumido_em, atualizado_em FROM tbl_demanda_assumida ORDER BY assumido_em"
        ).fetchall()]


def obter_demanda_assumida(chave: str) -> dict | None:
    with _con() as con:
        r = con.execute(
            "SELECT chv_ctr_ibge, responsavel, assumido_em, atualizado_em FROM tbl_demanda_assumida WHERE chv_ctr_ibge = ?",
            (str(chave),),
        ).fetchone()
        return dict(r) if r else None


def assumir_demanda(chave: str, responsavel: str) -> tuple[bool, dict]:
    """Reserva atômica: somente uma pessoa consegue inserir a mesma chave."""
    agora = datetime.now().isoformat(timespec="seconds")
    with _con() as con:
        con.execute("BEGIN IMMEDIATE")
        atual = con.execute(
            "SELECT chv_ctr_ibge, responsavel, assumido_em, atualizado_em FROM tbl_demanda_assumida WHERE chv_ctr_ibge = ?",
            (str(chave),),
        ).fetchone()
        if atual:
            atual = dict(atual)
            if atual["responsavel"] == responsavel:
                con.execute("UPDATE tbl_demanda_assumida SET atualizado_em = ? WHERE chv_ctr_ibge = ?", (agora, str(chave)))
                atual["atualizado_em"] = agora
                return True, atual
            return False, atual
        con.execute(
            "INSERT INTO tbl_demanda_assumida (chv_ctr_ibge, responsavel, assumido_em, atualizado_em) VALUES (?,?,?,?)",
            (str(chave), responsavel, agora, agora),
        )
        return True, {"chv_ctr_ibge": str(chave), "responsavel": responsavel, "assumido_em": agora, "atualizado_em": agora}


def liberar_demanda(chave: str, responsavel: str | None = None, forcar: bool = False) -> bool:
    with _con() as con:
        if forcar or not responsavel:
            cur = con.execute("DELETE FROM tbl_demanda_assumida WHERE chv_ctr_ibge = ?", (str(chave),))
        else:
            cur = con.execute(
                "DELETE FROM tbl_demanda_assumida WHERE chv_ctr_ibge = ? AND responsavel = ?",
                (str(chave), responsavel),
            )
        return cur.rowcount > 0
