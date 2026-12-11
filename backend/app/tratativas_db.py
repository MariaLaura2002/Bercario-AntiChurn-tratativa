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
        categorias JSON NULL,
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
    """CREATE TABLE IF NOT EXISTS tbl_antichurn_tentativa_contato (
        id BIGINT NOT NULL AUTO_INCREMENT,
        chv_ctr_ibge VARCHAR(100) NOT NULL,
        etapa TINYINT NOT NULL,
        resultado VARCHAR(100) NOT NULL,
        canal VARCHAR(40) NULL,
        responsavel VARCHAR(255) NULL,
        observacao TEXT NULL,
        registrado_em DATETIME NOT NULL,
        PRIMARY KEY (id),
        KEY ix_antichurn_tentativa_chave (chv_ctr_ibge),
        KEY ix_antichurn_tentativa_data (registrado_em)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci""",
    """CREATE TABLE IF NOT EXISTS tbl_antichurn_reabertura (
        id BIGINT NOT NULL AUTO_INCREMENT,
        chv_ctr_ibge VARCHAR(100) NOT NULL,
        tratativa_concluida_id BIGINT NULL,
        concluido_em DATETIME NULL,
        reaberto_em DATETIME NOT NULL,
        dias_apos_conclusao INT NULL,
        ordem INT NOT NULL,
        origem VARCHAR(30) NOT NULL,
        motivo VARCHAR(500) NULL,
        canal VARCHAR(60) NULL,
        responsavel VARCHAR(255) NULL,
        observacao TEXT NULL,
        PRIMARY KEY (id),
        KEY ix_antichurn_reab_chave (chv_ctr_ibge),
        KEY ix_antichurn_reab_data (reaberto_em)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci""",
    """CREATE TABLE IF NOT EXISTS tbl_antichurn_relatorio_semanal (
        semana_inicio DATE NOT NULL,
        escopo VARCHAR(120) NOT NULL DEFAULT 'GERAL',
        conteudo JSON NOT NULL,
        atualizado_em DATETIME NOT NULL,
        atualizado_por VARCHAR(255) NULL,
        PRIMARY KEY (semana_inicio, escopo)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci""",
    """CREATE TABLE IF NOT EXISTS tbl_antichurn_snapshot_criticidade (
        chv_ctr_ibge VARCHAR(100) NOT NULL,
        tratativa_id BIGINT NULL,
        origem VARCHAR(30) NOT NULL,
        valores JSON NOT NULL,
        registrado_em DATETIME NOT NULL,
        PRIMARY KEY (chv_ctr_ibge)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci""",
]

# Colunas incluídas depois da criação original da tabela de histórico.
# São adicionadas automaticamente uma única vez, sem apagar dados existentes.
MIGRACOES = [
    ("tbl_antichurn_historico", "categorias", "ALTER TABLE tbl_antichurn_historico ADD COLUMN categorias JSON NULL"),
    ("tbl_antichurn_tentativa_contato", "canal",
     "ALTER TABLE tbl_antichurn_tentativa_contato ADD COLUMN canal VARCHAR(40) NULL AFTER resultado"),
]
_estrutura_ok = False

MAX_TENTATIVAS = 3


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
    global _estrutura_ok
    con = _nova_conexao()
    try:
        if not _estrutura_ok:
            with con.cursor() as cur:
                for comando in SCHEMA:
                    cur.execute(comando)
                for tabela, coluna, comando in MIGRACOES:
                    cur.execute(
                        "SELECT COUNT(*) AS n FROM information_schema.COLUMNS "
                        "WHERE TABLE_SCHEMA=%s AND TABLE_NAME=%s AND COLUMN_NAME=%s",
                        (DB_NAME, tabela, coluna),
                    )
                    if not cur.fetchone()["n"]:
                        cur.execute(comando)
            con.commit()
            _estrutura_ok = True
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
    for campo in ("causas", "acoes", "categorias"):
        if campo not in d:
            continue
        valor = d.get(campo)
        if isinstance(valor, str):
            try:
                d[campo] = json.loads(valor or "[]")
            except json.JSONDecodeError:
                d[campo] = [valor] if valor else []
        elif valor is None:
            d[campo] = []
    for campo in ("registrado_em", "data_retorno", "assumido_em", "atualizado_em", "enviado_em",
                  "concluido_em", "reaberto_em"):
        if d.get(campo) is not None and hasattr(d[campo], "isoformat"):
            d[campo] = d[campo].isoformat(timespec="seconds") if isinstance(d[campo], datetime) else d[campo].isoformat()
    return d


def inserir(t: dict) -> dict:
    agora = datetime.now().replace(microsecond=0)
    sql = """INSERT INTO tbl_antichurn_historico
        (chv_ctr_ibge, registrado_em, agente, responsavel_tratamento, resultado,
         sentimento_inicio, sentimento_fim, causas, acoes, compromisso,
         data_retorno, observacao, nome_cliente, categorias)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"""
    valores = (
        t["chave"], agora, t.get("agente"), t.get("responsavel_tratamento"), t["resultado"],
        t.get("sentimento_inicio"), t.get("sentimento_fim"), _json(t.get("causas")),
        _json(t.get("acoes")), t.get("compromisso"), t.get("data_retorno") or None,
        t.get("observacao"), t.get("nome_cliente"), _json(t.get("categorias")),
    )
    with _con() as con:
        with con.cursor() as cur:
            cur.execute(sql, valores)
            novo_id = cur.lastrowid
        return obter(novo_id, con)


def atualizar(id_: int, t: dict) -> dict | None:
    campos = ["nome_cliente", "responsavel_tratamento", "resultado", "sentimento_inicio",
              "sentimento_fim", "causas", "acoes", "compromisso", "data_retorno", "observacao"]
    # A edição do Histórico ainda não envia categorias: só atualiza quando vierem preenchidas.
    if t.get("categorias") is not None:
        campos.append("categorias")
    valores = []
    for campo in campos:
        valor = t.get(campo)
        if campo in {"causas", "acoes", "categorias"}:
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


# ---------------- Tentativas de contato (3 etapas) ----------------
def listar_tentativas(chave: str | None = None) -> list[dict]:
    with _con() as con:
        with con.cursor() as cur:
            if chave:
                cur.execute("SELECT * FROM tbl_antichurn_tentativa_contato WHERE chv_ctr_ibge=%s ORDER BY etapa, id",
                            (str(chave),))
            else:
                cur.execute("SELECT * FROM tbl_antichurn_tentativa_contato ORDER BY id DESC")
            return [_row(r) for r in cur.fetchall()]


def registrar_tentativa(chave: str, resultado: str, responsavel: str | None, observacao: str | None,
                        canal: str | None = None) -> dict:
    agora = datetime.now().replace(microsecond=0)
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("SELECT id FROM tbl_antichurn_tentativa_contato WHERE chv_ctr_ibge=%s FOR UPDATE",
                        (str(chave),))
            feitas = len(cur.fetchall())
            if feitas >= MAX_TENTATIVAS:
                raise ValueError(f"As {MAX_TENTATIVAS} tentativas de contato deste cliente ja foram registradas.")
            cur.execute("""INSERT INTO tbl_antichurn_tentativa_contato
                (chv_ctr_ibge, etapa, resultado, canal, responsavel, observacao, registrado_em)
                VALUES (%s,%s,%s,%s,%s,%s,%s)""",
                (str(chave), feitas + 1, resultado, canal, responsavel, observacao, agora))
            novo = cur.lastrowid
            cur.execute("SELECT * FROM tbl_antichurn_tentativa_contato WHERE id=%s", (novo,))
            return _row(cur.fetchone())


def excluir_ultima_tentativa(chave: str) -> bool:
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("SELECT id FROM tbl_antichurn_tentativa_contato WHERE chv_ctr_ibge=%s "
                        "ORDER BY etapa DESC, id DESC LIMIT 1", (str(chave),))
            r = cur.fetchone()
            if not r:
                return False
            cur.execute("DELETE FROM tbl_antichurn_tentativa_contato WHERE id=%s", (r["id"],))
            return True


# ---------------- Retorno após conclusão (reabertura) ----------------
# Um caso é "concluído" quando a tratativa mais recente não tem data de retorno.
# Se o cliente volta depois disso, registramos uma reabertura, que devolve o
# cliente para a fila da Central e alimenta o indicador de casos reabertos.

def _ultima_tratativa(cur, chave: str):
    cur.execute("SELECT id, registrado_em, data_retorno FROM tbl_antichurn_historico "
                "WHERE chv_ctr_ibge=%s ORDER BY registrado_em DESC, id DESC LIMIT 1", (str(chave),))
    return cur.fetchone()


def _ultima_reabertura(cur, chave: str):
    cur.execute("SELECT * FROM tbl_antichurn_reabertura WHERE chv_ctr_ibge=%s "
                "ORDER BY reaberto_em DESC, id DESC LIMIT 1", (str(chave),))
    return cur.fetchone()


def _caso_concluido(cur, chave: str):
    """Retorna a última tratativa se o caso estiver concluído e ainda não reaberto."""
    ultima = _ultima_tratativa(cur, chave)
    if not ultima or ultima.get("data_retorno"):
        return None
    reab = _ultima_reabertura(cur, chave)
    if reab and reab["reaberto_em"] >= ultima["registrado_em"]:
        return None
    return ultima


def registrar_reabertura(chave: str, origem: str, motivo: str | None = None, canal: str | None = None,
                         responsavel: str | None = None, observacao: str | None = None) -> dict | None:
    """Registra o retorno do cliente após a conclusão.

    origem: "MANUAL" (botão CLIENTE VOLTOU) ou "AUTOMATICO" (nova tratativa em caso concluído).
    Retorna None quando o caso não estava concluído.
    """
    agora = datetime.now().replace(microsecond=0)
    with _con() as con:
        with con.cursor() as cur:
            concluida = _caso_concluido(cur, chave)
            if not concluida:
                return None
            cur.execute("SELECT COUNT(*) AS n FROM tbl_antichurn_reabertura WHERE chv_ctr_ibge=%s", (str(chave),))
            ordem = int(cur.fetchone()["n"]) + 1
            concluido_em = concluida["registrado_em"]
            dias = (agora.date() - concluido_em.date()).days if concluido_em else None
            cur.execute("""INSERT INTO tbl_antichurn_reabertura
                (chv_ctr_ibge, tratativa_concluida_id, concluido_em, reaberto_em, dias_apos_conclusao,
                 ordem, origem, motivo, canal, responsavel, observacao)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                (str(chave), concluida["id"], concluido_em, agora, dias, ordem, origem,
                 motivo, canal, responsavel, observacao))
            novo = cur.lastrowid
            cur.execute("SELECT * FROM tbl_antichurn_reabertura WHERE id=%s", (novo,))
            return _row(cur.fetchone())


def listar_reaberturas(chave: str | None = None) -> list[dict]:
    with _con() as con:
        with con.cursor() as cur:
            if chave:
                cur.execute("SELECT * FROM tbl_antichurn_reabertura WHERE chv_ctr_ibge=%s ORDER BY reaberto_em, id",
                            (str(chave),))
            else:
                cur.execute("SELECT * FROM tbl_antichurn_reabertura ORDER BY reaberto_em DESC, id DESC")
            return [_row(r) for r in cur.fetchall()]


# ---------------- Relatório semanal: análise manual e plano de ação ----------------
def obter_analise_semanal(semana_inicio: str, escopo: str = "GERAL") -> dict | None:
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("SELECT * FROM tbl_antichurn_relatorio_semanal WHERE semana_inicio=%s AND escopo=%s",
                        (semana_inicio, escopo))
            r = cur.fetchone()
    if not r:
        return None
    conteudo = r["conteudo"]
    if isinstance(conteudo, (bytes, str)):
        conteudo = json.loads(conteudo or "{}")
    return {"semana_inicio": str(r["semana_inicio"]), "escopo": r["escopo"], "conteudo": conteudo,
            "atualizado_em": r["atualizado_em"].isoformat(timespec="seconds") if r.get("atualizado_em") else None,
            "atualizado_por": r.get("atualizado_por")}


def salvar_analise_semanal(semana_inicio: str, conteudo: dict, atualizado_por: str | None, escopo: str = "GERAL") -> dict:
    agora = datetime.now().replace(microsecond=0)
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("""INSERT INTO tbl_antichurn_relatorio_semanal
                (semana_inicio, escopo, conteudo, atualizado_em, atualizado_por) VALUES (%s,%s,%s,%s,%s)
                ON DUPLICATE KEY UPDATE conteudo=VALUES(conteudo), atualizado_em=VALUES(atualizado_em),
                atualizado_por=VALUES(atualizado_por)""",
                (semana_inicio, escopo, json.dumps(conteudo, ensure_ascii=False), agora, atualizado_por))
    return obter_analise_semanal(semana_inicio, escopo)


# ---------------- Foto da criticidade no momento da conclusão ----------------
# Guarda os contadores do cliente quando a tratativa é concluída. Se depois a
# base mostrar novos eventos e o cliente estiver CRÍTICO, ele volta à contagem.
def listar_snapshots() -> dict:
    with _con() as con:
        with con.cursor() as cur:
            cur.execute("SELECT * FROM tbl_antichurn_snapshot_criticidade")
            linhas = cur.fetchall()
    out = {}
    for r in linhas:
        valores = r["valores"]
        if isinstance(valores, (bytes, str)):
            valores = json.loads(valores or "{}")
        out[str(r["chv_ctr_ibge"])] = {"valores": valores, "origem": r["origem"], "tratativa_id": r.get("tratativa_id"),
                                       "registrado_em": r["registrado_em"].isoformat(timespec="seconds") if r.get("registrado_em") else None}
    return out


def salvar_snapshots(itens: list[dict]) -> None:
    """itens: [{"chave", "valores", "origem", "tratativa_id"}]. Substitui a foto anterior do cliente."""
    if not itens:
        return
    agora = datetime.now().replace(microsecond=0)
    with _con() as con:
        with con.cursor() as cur:
            cur.executemany("""INSERT INTO tbl_antichurn_snapshot_criticidade
                (chv_ctr_ibge, tratativa_id, origem, valores, registrado_em) VALUES (%s,%s,%s,%s,%s)
                ON DUPLICATE KEY UPDATE tratativa_id=VALUES(tratativa_id), origem=VALUES(origem),
                valores=VALUES(valores), registrado_em=VALUES(registrado_em)""",
                [(str(i["chave"]), i.get("tratativa_id"), i["origem"], json.dumps(i["valores"], ensure_ascii=False), agora)
                 for i in itens])
