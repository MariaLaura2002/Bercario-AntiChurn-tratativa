"""Situação de tratamento de cada cliente, compartilhada pela Central e pelo Dashboard.

Regras (regra oficial de criticidade = Dashboard Berçário):
- Tratado = cliente com qualquer tratativa registrada (concluída ou com
  retorno agendado). Tratado SAI da contagem de críticos.
- Concluído = última tratativa sem data de retorno e sem reabertura posterior.
  Concluído vai para FINALIZADOS; com retorno agendado continua na fila da
  Central até concluir, mas já não conta como crítico.
- Volta a contar como CRÍTICO NOVAMENTE quando a base mostra evento novo
  depois da última tratativa (algum contador aumentou em relação à foto
  tirada na tratativa) e o cliente está CRÍTICO (P0) pela regra oficial.
- Reabertura (cliente voltou após a conclusão) também devolve o cliente à
  contagem até receber nova tratativa.
- Tratativas anteriores à criação da foto usam como referência a base do
  primeiro cálculo após a instalação (origem BASE_INSTALACAO).
"""
from __future__ import annotations

import pandas as pd

from . import data_loader, tratativas_db

CAMPOS_EVENTO = [
    "QTD_LIGACOES_30D", "QTD_LIG_TECNICO", "QTD_VT_AGENDADA_RANGE", "QTD_VT_EXECUTADAS_30D",
    "QTD_VT_CANCELADAS_30D", "QTD_OS_TT_RANGE", "QTD_S_PADRAO_RANGE",
    "FL_LIGOU_30D", "FL_LIG_GEROU_VT", "FL_VT_30D", "FL_VT_AGENDADA_RANGE", "FL_REINCIDENCIA_RANGE",
]
ROTULOS = {
    "QTD_LIGACOES_30D": "nova ligação", "QTD_LIG_TECNICO": "nova ligação técnica",
    "QTD_VT_AGENDADA_RANGE": "nova visita agendada", "QTD_VT_EXECUTADAS_30D": "nova visita executada",
    "QTD_VT_CANCELADAS_30D": "visita cancelada", "QTD_OS_TT_RANGE": "nova OS",
    "QTD_S_PADRAO_RANGE": "OS fora do padrão", "FL_LIGOU_30D": "passou a ligar",
    "FL_LIG_GEROU_VT": "ligação gerou VT", "FL_VT_30D": "visita gerada",
    "FL_VT_AGENDADA_RANGE": "visita agendada", "FL_REINCIDENCIA_RANGE": "reincidência",
}


def _valor(v) -> float:
    try:
        x = float(v)
        return 0.0 if pd.isna(x) else x
    except (TypeError, ValueError):
        return 0.0


def foto(linha: dict) -> dict:
    return {c: _valor(linha.get(c)) for c in CAMPOS_EVENTO}


def ultimas_tratativas(tratativas: list) -> dict:
    ult = {}
    for t in tratativas:
        chave = str(t.get("chv_ctr_ibge") or "")
        if not chave:
            continue
        ordem = (str(t.get("registrado_em") or ""), int(t.get("id") or 0))
        atual = ult.get(chave)
        if atual is None or ordem >= (str(atual.get("registrado_em") or ""), int(atual.get("id") or 0)):
            ult[chave] = t
    return ult


def ultimas_reaberturas() -> dict:
    mapa = {}
    for r in tratativas_db.listar_reaberturas():  # mais recente primeiro
        chave = str(r.get("chv_ctr_ibge") or "")
        if not chave:
            continue
        if chave not in mapa:
            mapa[chave] = {**r, "total": 0}
        mapa[chave]["total"] += 1
    return mapa


def concluida(tratativa: dict, reabertura: dict | None) -> bool:
    if str(tratativa.get("data_retorno") or "").strip():
        return False
    if reabertura and str(reabertura.get("reaberto_em") or "") >= str(tratativa.get("registrado_em") or ""):
        return False
    return True


def calcular(df: pd.DataFrame | None = None, tratativas: list | None = None, reaberturas: dict | None = None) -> dict:
    df = data_loader.carregar() if df is None else df
    ult = ultimas_tratativas(tratativas_db.listar() if tratativas is None else tratativas)
    reabs = ultimas_reaberturas() if reaberturas is None else reaberturas
    concl = {c for c, t in ult.items() if concluida(t, reabs.get(c))}
    # Reaberto depois da última tratativa = cliente voltou; ainda não foi tratado de novo.
    reabertos_pendentes = {c for c, t in ult.items()
                           if reabs.get(c) and str(reabs[c].get("reaberto_em") or "") >= str(t.get("registrado_em") or "")}
    tratados = set(ult) - reabertos_pendentes

    base = df[df["CHV_CTR_IBGE"].astype(str).isin(tratados)]
    linhas = {str(r["CHV_CTR_IBGE"]): r for r in base.to_dict("records")}

    snaps = tratativas_db.listar_snapshots()
    faltando = [{"chave": c, "valores": foto(linhas[c]), "origem": "BASE_INSTALACAO",
                 "tratativa_id": ult[c].get("id")} for c in tratados if c in linhas and c not in snaps]
    if faltando:
        tratativas_db.salvar_snapshots(faltando)
        for i in faltando:
            snaps[i["chave"]] = {"valores": i["valores"], "origem": i["origem"]}

    criticos_novamente, eventos = set(), {}
    for c in tratados:
        linha, snap = linhas.get(c), snaps.get(c)
        if linha is None or snap is None:
            continue
        atual, antes = foto(linha), snap["valores"]
        novos = [ROTULOS[k] for k in CAMPOS_EVENTO if atual[k] > _valor(antes.get(k))]
        if novos and linha.get("PRIORIDADE") == "P0":
            criticos_novamente.add(c)
            eventos[c] = novos
    return {
        "tratados": tratados - criticos_novamente,   # saem da contagem de críticos
        "concluidos": concl - criticos_novamente,   # vão para FINALIZADOS
        "criticos_novamente": criticos_novamente,   # voltam à contagem
        "eventos_novos": eventos,
        "ultimas": ult,
        "reaberturas": reabs,
    }


def registrar_tratativa(chave: str, tratativa_id=None) -> None:
    """Tira a foto dos contadores a cada tratativa registrada (concluída ou com retorno)."""
    df = data_loader.carregar()
    linhas = df[df["CHV_CTR_IBGE"].astype(str) == str(chave)]
    if linhas.empty:
        return
    tratativas_db.salvar_snapshots([{"chave": str(chave), "valores": foto(linhas.iloc[0].to_dict()),
                                     "origem": "TRATATIVA", "tratativa_id": tratativa_id}])
