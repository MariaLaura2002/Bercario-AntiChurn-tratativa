"""Monta a base do Dashboard Berçário a partir da mesma tbl_antichurn da Central.

Gera exatamente o formato que o dashboard original trazia embutido no HTML
(META + B64 compactado em gzip), para que gráficos, filtros e cálculos do
dashboard continuem idênticos — agora com dados sempre atualizados.
"""
import base64
import gzip
import threading
import unicodedata
from collections import Counter
from datetime import date, timedelta

import numpy as np
import pandas as pd

from . import config, data_loader

_lock = threading.Lock()
_cache = {"versao": None, "payload": None}

# Ordem das listas igual à do dashboard original. Valores novos entram no fim.
ORDEM = {
    "terr": ["CENTRAL", "VALE & LITORAL", "OESTE", "SUDESTE", "NOROESTE"],
    "seg": ["GRANDES MERCADOS", "MERCADOS EM DESENVOLVIMENTO"],
    "J": ["SEM ACIONAMENTO", "LIGOU", "CHURN", "LIGOU | LIGACAO GEROU VT", "LIGOU | CHURN", "VT SEM LIGACAO",
          "LIGOU | VT AGENDADA", "LIGOU | LIGACAO GEROU VT | CHURN", "LIGOU | VT AGENDADA | REINCIDENCIA",
          "VT SEM LIGACAO | REINCIDENCIA", "VT SEM LIGACAO | CHURN", "LIGOU | VT AGENDADA | CHURN",
          "LIGOU | LIGACAO GEROU VT | REINCIDENCIA", "LIGOU | VT AGENDADA | REINCIDENCIA | CHURN",
          "VT SEM LIGACAO | REINCIDENCIA | CHURN", "REINCIDENCIA", "LIGOU | REINCIDENCIA",
          "LIGOU | LIGACAO GEROU VT | REINCIDENCIA | CHURN", "LIGOU | REINCIDENCIA | CHURN", "REINCIDENCIA | CHURN"],
    "M1": ["Outros", "Técnico", "Base", "Retenção", "Financeiro"],
    "OV": ["LIGACAO", "SEM LIGACAO", "NAO VINCULADA A LIGACAO"],
    "TC": ["DESCONEXAO_BRUTA_POR_INADIMPLENCIA", "DESCONEXAO_BRUTA_POR_OPCAO", "DESCONEXAO_POR__MUDANCA_DE_ENDERECO",
           "DESCONEXAO_FRAUDE", "SAIDA_POR_TRANSFERENCIA_TITULARIDADE", "ANOMALIA_DE_SAIDA", "ENTRADA_FRAUDE"],
    "MC": ["NAO INFORMADO", "PRECO ALTO", "POUCA UTILIZACAO", "INDISPONIBILIDADE DO PRODUTO", "FALTA DE VANTAGENS",
           "MUDANCA PARA AREA NAO CABEADA", "DIFICULDADE TEMPORARIA", "NAVEGACAO LENTA", "PROBLEMA TECNICO DO PRODUTO",
           "MUDANCA PARA LOCAL QUE JA POSSUI NET SERVICOS", "ERRO EM VENDAS", "INSATISFEITO COM VELOCIDADE",
           "ACHA CARO PELO QUE POSSUI", "DIVERGENCIA DE VENDA", "DESEMPREGO", "DESCONHECE VANTANGENS",
           "DENTRO DO PRAZO DE ARREPENDIMENTO", "ERRO DE COBRANCA", "PRODUTO MELHOR", "AGENDAMENTO NAO CUMPRIDO",
           "LENTIDAO NOS PROCESSOS", "INSATISAFACAO COM ATENDIMENTO", "INSATISFEITO COM O CONTEUDO/VELOCIDADE",
           "PROBLEMA NAO RESOLVIDO", "3G CONCORRENCIA", "FALECIMENTO/ FALENCIA", "QUEDA DE SINAL",
           "FALHA DO ATENDIMENTO TECNICO", "INSATISFEITO COM DATA DE AGENDAMENTO", "TEMPORARIAMENTE SEM COMPUTADOR",
           "PRECO AGRESSIVO", "PROBLEMA DE POSTURA", "ERRO DE COBRANCA/FATURA", "REAJUSTE DA MENSALIDADE",
           "NAO RETIDO - CANCELAMENTO DE ASSINATURA", "QUEDA DE SINAL/VELOCIDADE", "FALECIMENTO/FALENCIA",
           "COBRANCA POR SERVICO INDISPONIVEL", "REFORMA OU VIAGEM", "REFORMA/VIAGEM", "CONTRATO INDEVIDO - BASE",
           "DESCONHECE LIGACOES COBRADAS", "FRAUDE", "INSATISFEITO COM PLANO", "MUDANCA PARA CIDADE SEM NET SERVICOS",
           "ACAO DE INADIMPLENCIA INDEVIDA", "DESCONHECE COMPRA", "ECONOMICO FINANCEIRO", "PROBLEMA DE PORTABILIDADE",
           "BAIXA UTILIZACAO INTERNET", "TARIFAS MENORES", "MUDANCA DE CONTRATO COLETIVO", "DESCONHECE PRODUTO",
           "TERMINO PROMOCAO/DESCONTO", "INSATISFEITO COM O CONTEUDO", "UTILIZA 3G", "TELEFONE NAO FUNCIONA",
           "TERMINO DE PROMOCAO OU DESCONTO"],
    "DS": ["ATIVO", "CHURN NO D30", "CHURN APOS D30"],
}

# Bits de F (iguais ao dashboard): LIG, GVT, VT, VTAG, REINC, CH, CH30, REC
BITS = [("FL_LIGOU_30D", 1), ("FL_LIG_GEROU_VT", 2), ("FL_VT_30D", 4), ("FL_VT_AGENDADA_RANGE", 8),
        ("FL_REINCIDENCIA_RANGE", 16), ("FL_CHURN", 32), ("FL_CHURN_30D", 64), ("FL_RECONEXAO", 128)]

# Campos esparsos: (nome, coluna, padrão do dashboard)
NUMERICOS = [("N", "QTD_LIGACOES_30D", 0), ("LT", "QTD_LIG_TECNICO", 0), ("LF", "QTD_LIG_FINANCEIRO", 0),
             ("LB", "QTD_LIG_BASE", 0), ("LR", "QTD_LIG_RETENCAO", 0), ("LO", "QTD_LIG_OUTROS", 0),
             ("TL", "TEMPO_NASCIMENTO_LIGACAO", -1), ("VA", "QTD_VT_AGENDADA_RANGE", 0),
             ("VE", "QTD_VT_EXECUTADAS_30D", 0), ("VC", "QTD_VT_CANCELADAS_30D", 0),
             ("TV", "TEMPO_NASCIMENTO_VT", -1), ("SP", "QTD_S_PADRAO_RANGE", 0), ("DC", "DIAS_ATE_CHURN", -999)]
CATEGORIAS = [("J", "JORNADA_30D", 0), ("M1", "MOTIVO_PRIMEIRA_LIGACAO", -1), ("OV", "ORIGEM_VT", -1),
              ("TC", "TIPO_CHURN", -1), ("MC", "MOTIVO_CHURN", -1), ("DS", "DESFECHO", 0)]
ORDEM_S = ["J", "N", "LT", "LF", "LB", "LR", "LO", "TL", "M1", "OV", "VA", "VE", "VC", "TV", "SP", "DC", "TC", "MC", "DS"]

MOTIVO_1A = {"TECNICO": "Técnico", "FINANCEIRO": "Financeiro", "RETENCAO": "Retenção", "BASE": "Base", "OUTROS": "Outros"}


def _vazio(v) -> bool:
    """True para None, NaN, NaT, pd.NA e textos vazios (valores nulos vindos do MySQL/pandas)."""
    if v is None:
        return True
    try:
        if pd.isna(v):
            return True
    except (TypeError, ValueError):
        pass
    return str(v).strip() == ""


def _texto(v):
    """Converte qualquer valor em texto limpo; nulos viram None (nunca NaN)."""
    if _vazio(v):
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip()


def _sem_acento(v) -> str:
    v = "" if _vazio(v) else str(v)
    return "".join(c for c in unicodedata.normalize("NFD", v) if unicodedata.category(c) != "Mn").upper().strip()


def _txt(serie: pd.Series) -> list:
    # Lista Python: garante None nos nulos (uma Series poderia convertê-los de volta em NaN).
    return [_texto(v) for v in serie.tolist()]


def _num(df, col, padrao):
    if col not in df.columns:
        return np.full(len(df), padrao, dtype=np.int64)
    return pd.to_numeric(df[col], errors="coerce").fillna(padrao).round().astype(np.int64).to_numpy()


def _lista(valores, chave: str):
    cont = Counter(v for v in valores if v is not None)
    base = [v for v in ORDEM[chave] if v in cont or chave in ("J", "DS", "seg", "M1")]
    novos = [v for v, _ in cont.most_common() if v not in base]
    return base + novos


def _moda(valores):
    vals = [v for v in valores if not _vazio(v)]
    return Counter(vals).most_common(1)[0][0] if vals else None


def montar(df: pd.DataFrame) -> dict:
    n = len(df)
    d0 = pd.to_datetime(df["DATA_D0"]).dt.date.tolist()
    d0min, d0max = min(d0), max(d0)
    base = date(d0min.year, 1, 1)
    D = np.array([(x - base).days for x in d0], dtype=np.int64)

    # ---- cidades: [nome, ddd, território, segmento, sub_rsi] ----
    def col_txt(nome):
        return _txt(df[nome]) if nome in df.columns else [None] * n

    cid_l = [c or "NAO INFORMADO" for c in col_txt("CIDADE")]
    ter_l = [c or "NAO INFORMADO" for c in col_txt("TERRITORIO_RSI")]
    seg_l = [c or "NAO INFORMADO" for c in col_txt("SEGMENTO_PORTE")]
    sub_l = [c or "NAO INFORMADO" for c in col_txt("SUB_RSI")]
    ddd_l = pd.to_numeric(df["DDD"], errors="coerce").tolist() if "DDD" in df.columns else [None] * n

    grupos = {}
    for c, d, t, s, u in zip(cid_l, ddd_l, ter_l, seg_l, sub_l):
        g = grupos.setdefault(c, ([], [], [], []))
        g[0].append(d); g[1].append(t); g[2].append(s); g[3].append(u)
    cities = []
    for nome in sorted(grupos):
        d, t, s, u = grupos[nome]
        ddd = _moda(d)
        cities.append([nome, int(ddd) if ddd is not None else 0, _moda(t), _moda(s), _moda(u)])
    cidx = {c[0]: k for k, c in enumerate(cities)}
    C = np.array([cidx[c] for c in cid_l], dtype=np.int64)
    terr = _lista([c[2] for c in cities], "terr")
    seg = _lista([c[3] for c in cities], "seg")

    # ---- flags e OS ----
    F = np.zeros(n, dtype=np.int64)
    for col, bit in BITS:
        F |= (_num(df, col, 0) > 0).astype(np.int64) * bit
    OS = np.clip(_num(df, "QTD_OS_TT_RANGE", 0), 0, 255)
    churn = (F & 32) > 0

    # ---- campos esparsos ----
    X = {k: _num(df, col, pad) for k, col, pad in NUMERICOS}
    listas = {}
    for k, col, pad in CATEGORIAS:
        vals = col_txt(col)
        if k == "M1":
            vals = [None if v is None else MOTIVO_1A.get(_sem_acento(v), "Outros") for v in vals]
        elif k == "MC":  # churn sem motivo informado
            vals = ["NAO INFORMADO" if (v is None and churn[i]) else v for i, v in enumerate(vals)]
        elif k == "J":
            vals = [v or "SEM ACIONAMENTO" for v in vals]
        elif k == "DS":
            vals = [v or "ATIVO" for v in vals]
        lista = _lista(vals, k)
        idx = {v: i for i, v in enumerate(lista)}
        X[k] = np.array([pad if v is None else idx.get(v, pad) for v in vals], dtype=np.int64)
        listas[k] = lista
    padroes = {k: p for k, _, p in NUMERICOS + CATEGORIAS}

    ativo = np.zeros(n, dtype=bool)
    for k in ORDEM_S:
        ativo |= X[k] != padroes[k]
    E = np.flatnonzero(ativo).astype(np.uint32)

    chaves = np.array([(_texto(v) or "").replace("|", "") for v in df["CHV_CTR_IBGE"].tolist()], dtype=object)
    keys_bytes = "|".join(chaves[E].tolist()).encode("utf-8")

    # ---- buffer binário (mesmo layout do HTML original) ----
    tipo_c = "uint8" if len(cities) <= 255 else "int16"
    partes, fields, off = [], [], 0

    def add(nome, arr, tipo):
        nonlocal off
        dt = {"int16": np.int16, "uint8": np.uint8, "uint32": np.uint32}[tipo]
        if tipo == "int16":
            arr = np.clip(arr, -32768, 32767)
        b = np.ascontiguousarray(arr.astype(dt)).tobytes()
        alin = np.dtype(dt).itemsize
        if off % alin:
            pad = alin - off % alin
            partes.append(b"\0" * pad)
            off += pad
        fields.append([nome, tipo, off, int(len(arr))])
        partes.append(b)
        off += len(b)

    add("D", D, "int16"); add("C", C, tipo_c); add("F", F, "uint8"); add("OS", OS, "uint8"); add("E", E, "uint32")
    for k in ORDEM_S:
        add("s_" + k, X[k][E], "int16")
    add("KEYS", np.frombuffer(keys_bytes, dtype=np.uint8), "uint8")
    b64 = base64.b64encode(gzip.compress(b"".join(partes), compresslevel=6)).decode("ascii")

    # ---- metadados ----
    dc = X["DC"]
    ev = D[churn & (dc > -999)] + dc[churn & (dc > -999)]
    churn_ev = Counter((base + timedelta(days=int(o))).strftime("%Y-%m") for o in ev)
    soma_mot = X["LT"] + X["LF"] + X["LB"] + X["LR"] + X["LO"]
    chv = pd.Series(chaves)
    d0max_off = int(D.max())
    cr = (date.fromisoformat(config.CR_INICIO) - base).days
    re0 = max((date.fromisoformat(config.REINC_INICIO) - base).days, int(D.min()))

    meta = {
        "evMax": int(ev.max()) if len(ev) else d0max_off,
        "base": base.isoformat(), "ref": d0max.isoformat(), "refOff": d0max_off,
        "d0min": d0min.isoformat(), "d0max": d0max.isoformat(),
        "rows": int(n), "uniq": int(chv.nunique()), "dupRows": int(chv.duplicated(keep=False).sum()),
        "negChurn": int((churn & (dc < 0) & (dc > -999)).sum()), "nE": int(len(E)),
        "motMismatch": int((X["N"] != soma_mot).sum()),
        "crStart": int(cr), "reincStart": int(re0),
        "churnEvents": dict(sorted(churn_ev.items())),
        "cities": cities, "terr": terr, "seg": seg,
        **{k: listas[k] for k in ["J", "M1", "OV", "TC", "MC", "DS"]},
        "fields": fields, "src": f"{config.TABELA_BASE} (MySQL)",
    }
    return {"meta": meta, "b64": b64}


def obter() -> dict:
    df = data_loader.carregar()
    versao = data_loader.versao()
    with _lock:
        if _cache["versao"] != versao or _cache["payload"] is None:
            payload = montar(df)
            payload["base_info"] = data_loader.info()
            _cache.update(versao=versao, payload=payload)
        return _cache["payload"]
