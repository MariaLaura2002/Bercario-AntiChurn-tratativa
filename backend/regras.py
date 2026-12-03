"""
Regras de negócio da Central de Tratativas.

ATENÇÃO: score, prioridade (P0/P1/P2) e critério de entrada na fila NÃO existem
na tbl_antichurn. As regras abaixo são PROVISÓRIAS (A CONFIRMAR com a coordenação)
e ficam concentradas SOMENTE neste arquivo para facilitar o ajuste.
"""
import pandas as pd

# Pesos provisórios do score
PESOS = {
    "lig_tecnico_por_ligacao": 1,   # cada ligação técnica (limitado a 4)
    "lig_tecnico_teto": 4,
    "lig_financeiro": 1,            # teve ao menos 1 ligação financeira
    "lig_retencao": 2,              # teve ao menos 1 ligação para retenção
    "vt_cancelada": 1,              # teve VT cancelada
    "reincidencia": 2,              # FL_REINCIDENCIA_RANGE = 1
    "lig_gerou_vt": 1,              # FL_LIG_GEROU_VT = 1
}
# Faixas provisórias de prioridade
FAIXA_P0 = 6
FAIXA_P1 = 3
FAIXA_P2 = 1


def calcular_score(df: pd.DataFrame) -> pd.Series:
    p = PESOS
    s = df["QTD_LIG_TECNICO"].clip(upper=p["lig_tecnico_teto"]) * p["lig_tecnico_por_ligacao"]
    s += (df["QTD_LIG_FINANCEIRO"] > 0).astype(int) * p["lig_financeiro"]
    s += (df["QTD_LIG_RETENCAO"] > 0).astype(int) * p["lig_retencao"]
    s += (df["QTD_VT_CANCELADAS_30D"] > 0).astype(int) * p["vt_cancelada"]
    s += df["FL_REINCIDENCIA_RANGE"].astype(int) * p["reincidencia"]
    s += df["FL_LIG_GEROU_VT"].astype(int) * p["lig_gerou_vt"]
    return s.astype(int)


def classificar_prioridade(score: pd.Series) -> pd.Series:
    return pd.Series(
        ["P0" if v >= FAIXA_P0 else "P1" if v >= FAIXA_P1 else "P2" if v >= FAIXA_P2 else "-" for v in score],
        index=score.index,
    )


def filtro_fila(df: pd.DataFrame) -> pd.Series:
    """Entra na fila: cliente sem churn (FL_CHURN = 0) e com score >= FAIXA_P2."""
    return (df["FL_CHURN"] == 0) & (df["SCORE"] >= FAIXA_P2)


def resumo_dor(r: dict) -> str:
    """Texto automático montado só com campos existentes na base."""
    partes = []
    if r["QTD_LIGACOES_30D"]:
        det = []
        for campo, nome in [("QTD_LIG_TECNICO", "técnica"), ("QTD_LIG_FINANCEIRO", "financeira"),
                            ("QTD_LIG_RETENCAO", "retenção"), ("QTD_LIG_BASE", "base"), ("QTD_LIG_OUTROS", "outros")]:
            if r[campo]:
                det.append(f"{r[campo]} {nome}")
        txt = f"{r['QTD_LIGACOES_30D']} ligação(ões) na janela ({', '.join(det)})"
        if r.get("TEMPO_NASCIMENTO_LIGACAO") is not None:
            txt += f"; primeira no D{int(r['TEMPO_NASCIMENTO_LIGACAO'])}"
            if r.get("MOTIVO_PRIMEIRA_LIGACAO"):
                txt += f" ({r['MOTIVO_PRIMEIRA_LIGACAO']})"
        partes.append(txt)
    if r["QTD_VT_AGENDADA_RANGE"] or r["QTD_VT_EXECUTADAS_30D"] or r["QTD_VT_CANCELADAS_30D"]:
        partes.append(f"visitas: {r['QTD_VT_AGENDADA_RANGE']} agendada(s), {r['QTD_VT_EXECUTADAS_30D']} executada(s), "
                      f"{r['QTD_VT_CANCELADAS_30D']} cancelada(s)")
    if r["FL_LIG_GEROU_VT"]:
        partes.append("ligação gerou VT")
    if r["FL_REINCIDENCIA_RANGE"]:
        partes.append(f"reincidência na janela ({r['QTD_OS_TT_RANGE']} OS, {r['QTD_S_PADRAO_RANGE']} fora do padrão)")
    if not partes:
        return "Sem eventos registrados na janela."
    txt = ". ".join(partes) + "."
    return txt[0].upper() + txt[1:]
