"""Leitura e preparação da tbl_antichurn (feita uma vez e mantida em memória)."""
import threading
from datetime import date, datetime

import pandas as pd

from . import config, regras

_lock = threading.Lock()
_state = {"df": None, "carregado_em": None, "arquivo_mtime": None}

TEXTO = {"PERIODO": str, "CHV_CTR_IBGE": str, "COD_JORNADA": str}


def _preparar(df: pd.DataFrame) -> pd.DataFrame:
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


def carregar(forcar: bool = False) -> pd.DataFrame:
    with _lock:
        mtime = config.XLSX_PATH.stat().st_mtime
        if _state["df"] is None or forcar or mtime != _state["arquivo_mtime"]:
            df = pd.read_excel(config.XLSX_PATH, dtype=TEXTO)
            _state.update(df=_preparar(df), carregado_em=datetime.now(), arquivo_mtime=mtime)
        return _state["df"]


def info() -> dict:
    df = _state["df"]
    return {
        "arquivo": config.XLSX_PATH.name,
        "linhas": 0 if df is None else int(len(df)),
        "carregado_em": _state["carregado_em"].strftime("%d/%m/%Y %H:%M:%S") if _state["carregado_em"] else None,
        "periodos": [] if df is None else sorted(df["PERIODO"].unique().tolist()),
    }
