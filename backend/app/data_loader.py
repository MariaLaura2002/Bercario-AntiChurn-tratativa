"""Leitura e preparação da tbl_antichurn (fonte única da Central e do Dashboard).

A base é lida do MySQL (db_daily_fixa.tbl_antichurn), gravada pelo notebook de
atualização. Ela fica em memória e é recarregada automaticamente quando o
notebook publica uma nova carga (a tabela recriada muda de CREATE_TIME/UPDATE_TIME).
"""
import threading
import time
from datetime import date, datetime
from decimal import Decimal

import pandas as pd
import pymysql

from . import config, regras, tratativas_db

_lock = threading.Lock()
_state = {"df": None, "carregado_em": None, "assinatura": None, "verificado_em": 0.0, "erro": None}

TEXTO = {"PERIODO": str, "CHV_CTR_IBGE": str, "COD_JORNADA": str}


# ---------------------------------------------------------------- MySQL ----
def _conexao_leitura():
    if not tratativas_db.DB_PASSWORD:
        raise RuntimeError("DB_PASSWORD nao configurada no ambiente do backend.")
    return pymysql.connect(
        host=tratativas_db.DB_HOST,
        port=tratativas_db.DB_PORT,
        user=tratativas_db.DB_USER,
        password=tratativas_db.DB_PASSWORD,
        database=tratativas_db.DB_NAME,
        charset="utf8mb4",
        connect_timeout=10,
        read_timeout=900,   # leitura completa da base pode levar alguns minutos
        write_timeout=60,
    )


def _assinatura_mysql():
    """Identifica a carga atual da tabela sem ler os dados."""
    con = _conexao_leitura()
    try:
        with con.cursor() as cur:
            cur.execute(
                "SELECT CREATE_TIME, UPDATE_TIME FROM information_schema.TABLES "
                "WHERE TABLE_SCHEMA=%s AND TABLE_NAME=%s",
                (tratativas_db.DB_NAME, config.TABELA_BASE),
            )
            r = cur.fetchone()
    finally:
        con.close()
    if not r:
        raise RuntimeError(f"Tabela {tratativas_db.DB_NAME}.{config.TABELA_BASE} nao encontrada.")
    return tuple(str(v) for v in r)


def _ler_mysql() -> pd.DataFrame:
    con = _conexao_leitura()
    try:
        with con.cursor() as cur:
            cur.execute(f"SELECT * FROM `{config.TABELA_BASE}`")
            colunas = [c[0] for c in cur.description]
            linhas = cur.fetchall()
    finally:
        con.close()
    return pd.DataFrame(list(linhas), columns=colunas)


# ------------------------------------------------------------- preparo ----
def _texto(v):
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    if isinstance(v, Decimal) and v == v.to_integral_value():
        v = int(v)
    return str(v).strip()


def _normalizar_tipos(df: pd.DataFrame) -> pd.DataFrame:
    """Deixa os tipos iguais aos da leitura antiga do Excel."""
    for col in TEXTO:
        if col in df.columns:
            df[col] = df[col].map(_texto)
    for col in df.columns:
        if col in TEXTO:
            continue
        s = df[col]
        if s.dtype == object:
            amostra = s.dropna().head(50)
            if len(amostra) and amostra.map(lambda v: isinstance(v, (Decimal, int, float, bool))).all():
                df[col] = pd.to_numeric(s, errors="coerce")
                s = df[col]
        # Contagens vindas como DOUBLE (ex.: 2.0) voltam a ser inteiros quando não há vazios
        if pd.api.types.is_float_dtype(s) and s.notna().all() and len(s) and (s % 1 == 0).all():
            df[col] = s.astype("int64")
    return df


def _preparar(df: pd.DataFrame) -> pd.DataFrame:
    df = _normalizar_tipos(df)
    df["CHV_CTR_IBGE"] = df["CHV_CTR_IBGE"].fillna("").astype(str).str.strip()
    df["CONTRATO"] = df["CHV_CTR_IBGE"].str[:-7]
    df["DATA_D0"] = pd.to_datetime(df["DATA_D0"]).dt.date
    df["DATA_CORTE_30D"] = pd.to_datetime(df["DATA_CORTE_30D"]).dt.date
    hoje = date.today()
    df["DIA_VIDA"] = df["DATA_D0"].map(lambda d: max(0, min(config.JANELA_DIAS, (hoje - d).days)))
    df["SCORE"] = regras.calcular_score(df)
    df["PRIORIDADE"] = regras.classificar_prioridade(df["SCORE"])
    df["NA_FILA"] = regras.filtro_fila(df)
    return df


# ------------------------------------------------------------- público ----
def _usar_excel() -> bool:
    return config.FONTE_BASE == "excel"


def carregar(forcar: bool = False) -> pd.DataFrame:
    with _lock:
        agora = time.monotonic()
        tem_base = _state["df"] is not None
        if tem_base and not forcar and agora - _state["verificado_em"] < config.INTERVALO_VERIFICACAO_SEG:
            return _state["df"]
        try:
            if _usar_excel():
                assinatura = (str(config.XLSX_PATH.stat().st_mtime),)
            else:
                assinatura = _assinatura_mysql()
            _state["verificado_em"] = agora
            if not tem_base or forcar or assinatura != _state["assinatura"]:
                df = pd.read_excel(config.XLSX_PATH, dtype=TEXTO) if _usar_excel() else _ler_mysql()
                if df.empty:
                    raise RuntimeError("A tabela da base esta vazia (carga em andamento?).")
                _state.update(df=_preparar(df), carregado_em=datetime.now(), assinatura=assinatura, erro=None)
        except Exception as exc:
            _state["erro"] = str(exc)
            _state["verificado_em"] = agora
            if not tem_base:
                raise
            # Mantém a última base válida enquanto a nova carga não fica disponível.
        return _state["df"]


def versao() -> str:
    """Identificador da base em memória (muda a cada nova carga)."""
    return _state["carregado_em"].isoformat() if _state["carregado_em"] else ""


def info() -> dict:
    df = _state["df"]
    fonte = config.XLSX_PATH.name if _usar_excel() else f"MySQL {tratativas_db.DB_NAME}.{config.TABELA_BASE}"
    return {
        "arquivo": fonte,
        "fonte": fonte,
        "linhas": 0 if df is None else int(len(df)),
        "carregado_em": _state["carregado_em"].strftime("%d/%m/%Y %H:%M:%S") if _state["carregado_em"] else None,
        "data_d0_max": None if df is None or df.empty else max(df["DATA_D0"]).strftime("%d/%m/%Y"),
        "periodos": [] if df is None else sorted(x for x in df["PERIODO"].dropna().unique().tolist()),
        "ultimo_erro": _state["erro"],
    }
