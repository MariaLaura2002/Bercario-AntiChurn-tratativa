"""Persistencia centralizada da Central AntiChurn em MySQL."""
from __future__ import annotations

import json
import os
from contextlib import contextmanager
from datetime import datetime

import pymysql
from pymysql.cursors import DictCursor

DB_HOST = os.getenv("DB_HOST", "10.70.25.12")
DB_PORT = int(os.getenv("DB_PORT", "3307"))
DB_NAME = os.getenv("DB_NAME", "db_daily_fixa")
DB_USER = os.getenv("DB_USER", "dbserver")
DB_PASSWORD = os.getenv("DB_PASSWORD")

SCHEMA = [
    """CREATE TABLE IF NOT EXISTS tbl_antichurn_historico (
        id BIGINT NOT NULL AUTO_INCREMENT,
        chv_ctr_ibge VARCHAR(100) NOT NULL,
        registrado_em DATETIME NOT NULL,
        agente VARCHAR(255) NULL,
        responsavel_tratamento VARCHAR(255) NULL,
        resultado VARCHAR(100) NOT NULL,
        sentimento_inicio TINYINT NULL,
        sentimento_fim TINYINT NULL,
        causas JSON NULL,
        acoes JSON NULL,
        compromisso TEXT NULL,
        data_retorno DATE NULL,
        observacao LONGTEXT NULL,
        nome_cliente VARCHAR(255) NULL,
        PRIMARY KEY (id),
        KEY ix_antichurn_hist_chave (chv_ctr_ibge),
        KEY ix_antichurn_hist_data (registrado_em),
        KEY ix_antichurn_hist_retorno (data_retorno)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci""",
    """CREATE TABLE IF NOT EXISTS tbl_antichurn_demanda_assumida (
        chv_ctr_ibge VARCHAR(100) NOT NULL,
        responsavel VARCHAR(255) NOT NULL,
        assumido_em DATETIME NOT NULL,
        atualizado_em DATETIME NOT NULL,
        PRIMARY KEY (chv_ctr_ibge),
        KEY ix_antichurn_demanda_resp (responsavel)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci""",
    """CREATE TABLE IF NOT EXISTS tbl_antichurn_tratativa_anexo (
        id BIGINT NOT NULL AUTO_INCREMENT,
        tratativa_id BIGINT NOT NULL,
        nome_original VARCHAR(500) NOT NULL,
        nome_arquivo VARCHAR(500) NOT NULL,
        tipo VARCHAR(255) NULL,
        tamanho BIGINT NULL,
        enviado_em DATETIME NOT NULL,
        PRIMARY KEY (id),
        KEY ix_antichurn_anexo_tratativa (tratativa_id),
        CONSTRAINT fk_antichurn_anexo_tratativa FOREIGN KEY (tratativa_id)
            REFERENCES tbl_antichurn_historico(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci""",
]


def _nova_conexao():
    if not DB_PASSWORD:
        raise RuntimeError("DB_PASSWORD nao configurada no ambiente do backend.")
    return pymysql.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        database=DB_NAME,
        charset="utf8mb4",
        cursorclass=DictCursor,
        autocommit=False,
        connect_timeout=10,
        read_timeout=30,
        write_timeout=30,
    )


@contextmanager
def _con():
    con = _nova_conexao()
    try:
        with con.cursor() as cur:
            for comando in SCHEMA:
                cur.execute(comando)
        con.commit()
        yield con
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()


def _json(valor):
    return json.dumps(valor or [], ensure_ascii=False)


def _row(r) -> dict | None:
    if not r:
        return None
    d = dict(r)
    for campo in ("causas", "acoes"):
        valor = d.get(campo)
        if isinstance(valor, str):
            try:
                d[campo] = json.loads(valor or "[]")
            except json.JSONDecodeError:
                d[campo] = [valor] if valor else []
        elif valor is None:
            d[campo] = []
    for campo in ("registrado_em", "data_retorno", "assumido_em", "atualizado_em", "enviado_em"):
        if d.get(campo) is not None and hasattr(d[campo], "isoformat"):
            d[campo] = d[campo].isoformat(timespec="seconds") if isinstance(d[campo], datetime) else d[campo].isoformat()
    return d


def inserir(t: dict) -> dict:
    agora = datetime.now().replace(microsecond=0)
    sql = """INSERT INTO tbl_antichurn_historico
        (chv_ctr_ibge, registrado_em, agente, responsavel_tratamento, resultado,
         sentimento_inicio, sentimento_fim, causas, acoes, compromisso,
         data_retorno, observacao, nome_cliente)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"""
    valores = (
        t["chave"], agora, t.get("agente"), t.get("responsavel_tratamento"), t["resultado"],
        t.get("sentimento_inicio"), t.get("sentimento_fim"), _json(t.get("causas")),
        _json(t.get("acoes")), t.get("compromisso"), t.get("data_retorno") or None,
        t.get("observacao"), t.get("nome_cliente"),
    )
    with _con() as con:
        with con.cursor() as cur:
            cur.execute(sql, valores)
            novo_id = cur.lastrowid
        return obter(novo_id, con)


def atualizar(id_: int, t: dict) -> dict | None:
    campos = ["nome_cliente", "responsavel_tratamento", "resultado", "sentimento_inicio",
              "sentimento_fim", "causas", "acoes", "compromisso", "data_retorno", "observacao"]
    valores = []
    for campo in campos:
        valor = t.get(campo)
        if campo in {"causas", "acoes"}:
            valor = _json(valor)
        if campo == "data_retorno" and not valor:
            valor = None
        valores.append(valor)
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("SELECT id FROM tbl_antichurn_historico WHERE id=%s", (id_,))
            if not cur.fetchone():
                return None
            atribuicoes = ", ".join(f"{campo}=%s" for campo in campos)
            cur.execute(f"UPDATE tbl_antichurn_historico SET {atribuicoes} WHERE id=%s", (*valores, id_))
        return obter(id_, con)


def obter(id_: int, con=None) -> dict | None:
    if con is None:
        with _con() as nova:
            return obter(id_, nova)
    with con.cursor() as cur:
        cur.execute("SELECT * FROM tbl_antichurn_historico WHERE id=%s", (id_,))
        return _row(cur.fetchone())


def excluir(id_: int) -> bool:
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("DELETE FROM tbl_antichurn_historico WHERE id=%s", (id_,))
            return cur.rowcount > 0


def listar(chave: str | None = None) -> list[dict]:
    with _con() as con:
        with con.cursor() as cur:
            if chave:
                cur.execute("SELECT * FROM tbl_antichurn_historico WHERE chv_ctr_ibge=%s ORDER BY id DESC", (chave,))
            else:
                cur.execute("SELECT * FROM tbl_antichurn_historico ORDER BY id DESC")
            return [_row(r) for r in cur.fetchall()]


def registrar_anexo(tratativa_id, nome_original, nome_arquivo, tipo, tamanho):
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("""INSERT INTO tbl_antichurn_tratativa_anexo
                (tratativa_id,nome_original,nome_arquivo,tipo,tamanho,enviado_em)
                VALUES(%s,%s,%s,%s,%s,%s)""",
                (tratativa_id, nome_original, nome_arquivo, tipo, tamanho, datetime.now().replace(microsecond=0)))
            anexo_id = cur.lastrowid
            cur.execute("SELECT * FROM tbl_antichurn_tratativa_anexo WHERE id=%s", (anexo_id,))
            return _row(cur.fetchone())


def listar_anexos(tratativa_id):
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("SELECT * FROM tbl_antichurn_tratativa_anexo WHERE tratativa_id=%s ORDER BY id DESC", (tratativa_id,))
            return [_row(r) for r in cur.fetchall()]


def listar_demandas_assumidas() -> list[dict]:
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("SELECT chv_ctr_ibge,responsavel,assumido_em,atualizado_em FROM tbl_antichurn_demanda_assumida ORDER BY assumido_em")
            return [_row(r) for r in cur.fetchall()]


def obter_demanda_assumida(chave: str) -> dict | None:
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("SELECT chv_ctr_ibge,responsavel,assumido_em,atualizado_em FROM tbl_antichurn_demanda_assumida WHERE chv_ctr_ibge=%s", (str(chave),))
            return _row(cur.fetchone())


def assumir_demanda(chave: str, responsavel: str) -> tuple[bool, dict]:
    agora = datetime.now().replace(microsecond=0)
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("SELECT chv_ctr_ibge,responsavel,assumido_em,atualizado_em FROM tbl_antichurn_demanda_assumida WHERE chv_ctr_ibge=%s FOR UPDATE", (str(chave),))
            atual = cur.fetchone()
            if atual:
                atual = _row(atual)
                if atual["responsavel"] == responsavel:
                    cur.execute("UPDATE tbl_antichurn_demanda_assumida SET atualizado_em=%s WHERE chv_ctr_ibge=%s", (agora, str(chave)))
                    atual["atualizado_em"] = agora.isoformat(timespec="seconds")
                    return True, atual
                return False, atual
            cur.execute("INSERT INTO tbl_antichurn_demanda_assumida (chv_ctr_ibge,responsavel,assumido_em,atualizado_em) VALUES(%s,%s,%s,%s)", (str(chave), responsavel, agora, agora))
            return True, {"chv_ctr_ibge": str(chave), "responsavel": responsavel,
                          "assumido_em": agora.isoformat(timespec="seconds"),
                          "atualizado_em": agora.isoformat(timespec="seconds")}


def liberar_demanda(chave: str, responsavel: str | None = None, forcar: bool = False) -> bool:
    with _con() as con:
        with con.cursor() as cur:
            if forcar or not responsavel:
                cur.execute("DELETE FROM tbl_antichurn_demanda_assumida WHERE chv_ctr_ibge=%s", (str(chave),))
            else:
                cur.execute("DELETE FROM tbl_antichurn_demanda_assumida WHERE chv_ctr_ibge=%s AND responsavel=%s", (str(chave), responsavel))
            return cur.rowcount > 0
