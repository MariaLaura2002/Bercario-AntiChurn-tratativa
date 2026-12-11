"""
Regras de negócio da Central de Tratativas.

REGRA OFICIAL DE CRITICIDADE = a mesma do Dashboard Berçário (painel [10] e
alarme "CRÍTICOS NO BERÇÁRIO"). Central e Dashboard usam exatamente o mesmo
cálculo, por isso os números batem.

Score (somente clientes que acionaram):
    reincidência (FL_REINCIDENCIA_RANGE)          +3
    2 ou mais ligações técnicas (QTD_LIG_TECNICO)  +2
    visita cancelada (QTD_VT_CANCELADAS_30D > 0)   +2
    teve visita gerada (FL_VT_30D)                 +1
    3 ou mais ligações (QTD_LIGACOES_30D)          +1
    1ª ligação até o D3 (TEMPO_NASCIMENTO_LIGACAO) +1

Acionou = ligou, ligação gerou VT, VT gerada, G1 agendada ou reincidência.
Nível: CRÍTICO (P0) score >= 4 · ATENÇÃO (P1) 2–3 · OBSERVAÇÃO (P2) 0–1.
Quem não acionou não tem nível ("-").

Fila da Central = berçário aberto: cliente sem churn, que acionou e cujo D0
está dentro da janela de 30 dias (D0 > maior D0 da base − 30 dias), igual ao
filtro "SÓ NO BERÇÁRIO (JANELA ABERTA)" do Dashboard.
Clientes em acompanhamento (retorno agendado) continuam na Central mesmo
após a janela fechar — essa regra fica no main.py.
"""
import pandas as pd

PESOS = {
    "reincidencia": 3,
    "lig_tecnico_2_ou_mais": 2,
    "vt_cancelada": 2,
    "teve_vt": 1,
    "ligacoes_3_ou_mais": 1,
    "primeira_ligacao_ate_d3": 1,
}
FAIXA_P0 = 4   # CRÍTICO
FAIXA_P1 = 2   # ATENÇÃO
JANELA_DIAS = 30

FLAGS_ACIONOU = ["FL_LIGOU_30D", "FL_LIG_GEROU_VT", "FL_VT_30D", "FL_VT_AGENDADA_RANGE", "FL_REINCIDENCIA_RANGE"]
NIVEL_POR_PRIORIDADE = {"P0": "CRÍTICO", "P1": "ATENÇÃO", "P2": "OBSERVAÇÃO", "-": "SEM ACIONAMENTO"}


def _num(df: pd.DataFrame, col: str, padrao=0) -> pd.Series:
    if col not in df.columns:
        return pd.Series(padrao, index=df.index, dtype="float64")
    return pd.to_numeric(df[col], errors="coerce").fillna(padrao)


def acionou(df: pd.DataFrame) -> pd.Series:
    m = pd.Series(False, index=df.index)
    for col in FLAGS_ACIONOU:
        m |= _num(df, col) > 0
    return m


def janela_aberta(df: pd.DataFrame) -> pd.Series:
    """D0 dentro dos 30 dias de berçário, com referência no maior D0 da base (igual ao Dashboard)."""
    d0 = pd.to_datetime(df["DATA_D0"], errors="coerce")
    if d0.notna().sum() == 0:
        return pd.Series(False, index=df.index)
    limite = d0.max() - pd.Timedelta(days=JANELA_DIAS)
    return d0 > limite


def calcular_score(df: pd.DataFrame) -> pd.Series:
    p = PESOS
    tl = _num(df, "TEMPO_NASCIMENTO_LIGACAO", -1)
    s = (_num(df, "FL_REINCIDENCIA_RANGE") > 0).astype(int) * p["reincidencia"]
    s += (_num(df, "QTD_LIG_TECNICO") >= 2).astype(int) * p["lig_tecnico_2_ou_mais"]
    s += (_num(df, "QTD_VT_CANCELADAS_30D") > 0).astype(int) * p["vt_cancelada"]
    s += (_num(df, "FL_VT_30D") > 0).astype(int) * p["teve_vt"]
    s += (_num(df, "QTD_LIGACOES_30D") >= 3).astype(int) * p["ligacoes_3_ou_mais"]
    s += ((_num(df, "FL_LIGOU_30D") > 0) & (tl >= 0) & (tl <= 3)).astype(int) * p["primeira_ligacao_ate_d3"]
    # Colunas auxiliares usadas pela Central, pelo Dashboard e pelo relatório.
    df["ACIONOU"] = acionou(df)
    df["JANELA_ABERTA"] = janela_aberta(df)
    return s.astype(int)


def classificar_prioridade(score: pd.Series) -> pd.Series:
    # Quem não acionou recebe "-" em filtro_fila (precisa das flags da linha).
    return pd.Series(["P0" if v >= FAIXA_P0 else "P1" if v >= FAIXA_P1 else "P2" for v in score], index=score.index)


def filtro_fila(df: pd.DataFrame) -> pd.Series:
    """Entra na fila: sem churn, acionou e ainda no berçário (janela aberta)."""
    if "ACIONOU" not in df.columns:
        df["ACIONOU"] = acionou(df)
    if "JANELA_ABERTA" not in df.columns:
        df["JANELA_ABERTA"] = janela_aberta(df)
    df.loc[~df["ACIONOU"], "PRIORIDADE"] = "-"
    df["NIVEL_RISCO"] = df["PRIORIDADE"].map(NIVEL_POR_PRIORIDADE)
    return (_num(df, "FL_CHURN") == 0) & df["ACIONOU"] & df["JANELA_ABERTA"]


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
