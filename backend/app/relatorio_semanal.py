"""Relatório Semanal do Piloto Berçário AntiChurn.

Consolida, para uma semana (segunda a domingo), tudo o que a operação registrou:
tratativas, tentativas de contato, reaberturas e o cruzamento com a base de
clientes (tbl_antichurn). Gera indicadores comparados com a semana anterior e
com o acumulado, funil, diagnóstico das dores, casos de destaque, insights
automáticos com grau de confiança e checagem de qualidade dos dados.

Regras de leitura adotadas (para não superestimar resultados):
- "Concluído" = tratativa sem data de retorno. Concluído NÃO é "resolvido".
- "Encerrado com contato" e "encerrado sem contato" são sempre separados.
- Churn de clientes tratados é indício, não prova de efeito do piloto
  (clientes tratados são priorizados por risco).
- Recortes com menos de 30 casos são sinalizados como indicativos.
"""
from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from statistics import median

import pandas as pd

from . import data_loader, tratativas_db

CONTATO_EFETIVO = {"Falou com titular", "Falou c/ terceiro"}
SEM_SUCESSO = {"Não atendeu", "Nº inválido", "Número inválido"}
MAX_TENTATIVAS = 3
AMOSTRA_MINIMA = 30

PALAVRAS_CATEGORIA = {
    "Qualidade de venda": ["VENDA", "EXPECTATIVA", "COBRANCA", "FATURA", "ATENDIMENTO", "PRECO", "PLANO", "CONTRATO"],
    "Problema técnico": ["SINAL", "LENTIDAO", "VISITA", "REINCIDENCIA", "TECNIC", "INSTALACAO", "QUEDA", "WI-FI", "WIFI", "MODEM"],
}
# Termos que indicam risco explícito de saída no texto da observação.
TERMOS_RISCO = ["CANCEL", "VIVO", "TIM ", " TIM", "OI ", "SKY", "CONCORR", "PORTAB", "SAIR DA CLARO", "DESIST",
                "PROCON", "ANATEL", "RECLAME AQUI", "VOLTAR PARA", "TROCAR DE OPERADORA", "RESCIS", "MULTA"]

FAIXAS_DV = [(0, 7, "D0–D7"), (8, 15, "D8–D15"), (16, 23, "D16–D23"), (24, 30, "D24–D30"), (31, 10_000, "Após D30")]
DIAS_SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]


# ============================================================ utilidades ====
def _norm(v) -> str:
    v = "" if v is None else str(v)
    return "".join(c for c in unicodedata.normalize("NFD", v) if unicodedata.category(c) != "Mn").upper()


def _dt(v) -> datetime | None:
    if not v:
        return None
    try:
        return datetime.fromisoformat(str(v)[:19])
    except ValueError:
        try:
            return datetime.fromisoformat(str(v)[:10])
        except ValueError:
            return None


def _d(v) -> date | None:
    x = _dt(v)
    return x.date() if x else None


def _lista(v) -> list:
    if isinstance(v, list):
        return [str(x).strip() for x in v if str(x).strip()]
    if isinstance(v, str) and v.strip():
        try:
            j = json.loads(v)
            return _lista(j) if isinstance(j, list) else [v.strip()]
        except json.JSONDecodeError:
            return [v.strip()]
    return []


def _pct(n, total):
    return round(n / total * 100, 1) if total else None


def _media(valores):
    valores = [v for v in valores if v is not None]
    return round(sum(valores) / len(valores), 2) if valores else None


def _mediana(valores):
    valores = [v for v in valores if v is not None]
    return round(float(median(valores)), 1) if valores else None


def _mascarar(chave: str) -> str:
    chave = str(chave)
    return chave if len(chave) < 12 else f"{chave[:5]}•••{chave[-6:]}"


def segunda_da_semana(d: date) -> date:
    return d - timedelta(days=d.weekday())


def categoria_da_causa(causa: str) -> str | None:
    n = _norm(causa)
    for cat, palavras in PALAVRAS_CATEGORIA.items():
        if any(p in n for p in palavras):
            return cat
    return None


def _categorias(t: dict) -> list:
    cats = _lista(t.get("categorias"))
    if cats:
        return cats
    # Tratativas anteriores à criação do campo: infere pela causa registrada.
    inferidas = {categoria_da_causa(c) for c in _lista(t.get("causas"))}
    return sorted(c for c in inferidas if c)


def _sem_retorno(t: dict) -> bool:
    return not str(t.get("data_retorno") or "").strip()


# ======================================================== base de clientes ===
def _base_clientes(chaves: set) -> tuple[dict, dict]:
    """Dados da tbl_antichurn para as chaves tratadas + referências da base."""
    info, ref = {}, {"disponivel": False}
    try:
        df = data_loader.carregar()
    except Exception as exc:  # o relatório segue funcionando sem a base
        ref["erro"] = str(exc)
        return info, ref
    ref.update(disponivel=True, **data_loader.info())
    try:
        ref["churn_30d_base_pct"] = round(float(df["FL_CHURN_30D"].mean()) * 100, 2) if len(df) else None
        fila = df[df["NA_FILA"]] if "NA_FILA" in df.columns else df.iloc[0:0]
        ref["fila_total"] = int(len(fila))
        ref["fila_p0"] = int((fila["PRIORIDADE"] == "P0").sum()) if len(fila) else 0
    except Exception:
        pass
    if not chaves:
        return info, ref
    sub = df[df["CHV_CTR_IBGE"].astype(str).isin(chaves)]
    cols = ["CHV_CTR_IBGE", "CIDADE", "TERRITORIO_RSI", "SUB_RSI", "PRIORIDADE", "SCORE", "DATA_D0",
            "FL_CHURN", "FL_CHURN_30D", "DATA_CHURN", "MOTIVO_CHURN", "JORNADA_30D"]
    cols = [c for c in cols if c in sub.columns]
    for r in sub[cols].to_dict("records"):
        chave = str(r["CHV_CTR_IBGE"])
        limpo = {}
        for k, v in r.items():
            if v is None or (isinstance(v, float) and pd.isna(v)) or v is pd.NaT:
                limpo[k] = None
            elif hasattr(v, "isoformat"):
                limpo[k] = v.isoformat()[:10]
            elif hasattr(v, "item"):
                limpo[k] = v.item()
            else:
                limpo[k] = v
        info[chave] = limpo
    return info, ref


# ============================================================== métricas =====
def _metricas(trats: list, tents: list, reabs: list, base: dict, concluidos_acum: set, reabertos_acum: set) -> dict:
    total = len(trats)
    clientes = {str(t["chv_ctr_ibge"]) for t in trats}
    efetivos = [t for t in trats if t.get("resultado") in CONTATO_EFETIVO]
    sem_sucesso = [t for t in trats if t.get("resultado") in SEM_SUCESSO]
    concluidas = [t for t in trats if _sem_retorno(t)]
    conc_com = [t for t in concluidas if t.get("resultado") in CONTATO_EFETIVO]
    conc_sem = [t for t in concluidas if t.get("resultado") not in CONTATO_EFETIVO]
    acompanhamento = [t for t in trats if not _sem_retorno(t)]

    pares = [(int(t["sentimento_inicio"]), int(t["sentimento_fim"])) for t in trats
             if t.get("sentimento_inicio") and t.get("sentimento_fim")]
    delta = [f - i for i, f in pares]

    # tempo entre o D0 e a primeira tratativa do cliente (na janela)
    primeira = {}
    for t in trats:
        c = str(t["chv_ctr_ibge"])
        d = _d(t.get("registrado_em"))
        if d and (c not in primeira or d < primeira[c]):
            primeira[c] = d
    dias_d0 = []
    for c, d in primeira.items():
        d0 = _d((base.get(c) or {}).get("DATA_D0"))
        if d0:
            dias_d0.append((d - d0).days)

    p0 = {c for c in clientes if (base.get(c) or {}).get("PRIORIDADE") == "P0"}

    # tentativas
    tent_por_cliente = defaultdict(list)
    for x in tents:
        tent_por_cliente[str(x["chv_ctr_ibge"])].append(x)
    clientes_tent = set(tent_por_cliente)
    sem_contato_3 = {c for c, lst in tent_por_cliente.items() if max(int(x.get("etapa") or 0) for x in lst) >= MAX_TENTATIVAS
                     and not any(str(t["chv_ctr_ibge"]) == c and t.get("resultado") in CONTATO_EFETIVO for t in trats)}

    dias_reab = [r.get("dias_apos_conclusao") for r in reabs if r.get("dias_apos_conclusao") is not None]

    churn_tratados = [c for c in clientes if (base.get(c) or {}).get("FL_CHURN_30D")]
    churn_pos = []
    for c in clientes:
        dc = _d((base.get(c) or {}).get("DATA_CHURN"))
        if dc and primeira.get(c) and dc >= primeira[c]:
            churn_pos.append(c)
    com_base = [c for c in clientes if c in base]

    return {
        "tratativas": total,
        "clientes": len(clientes),
        "responsaveis": len({t.get("responsavel_tratamento") for t in trats if t.get("responsavel_tratamento")}),
        "contato_efetivo": len(efetivos),
        "contato_efetivo_pct": _pct(len(efetivos), total),
        "sem_sucesso": len(sem_sucesso),
        "concluidas": len(concluidas),
        "concluidas_pct": _pct(len(concluidas), total),
        "concluidas_com_contato": len(conc_com),
        "concluidas_com_contato_pct": _pct(len(conc_com), total),
        "concluidas_sem_contato": len(conc_sem),
        "concluidas_sem_contato_pct": _pct(len(conc_sem), total),
        "em_acompanhamento": len(acompanhamento),
        "sentimento_inicio": _media([i for i, _ in pares]),
        "sentimento_fim": _media([f for _, f in pares]),
        "sentimento_delta": _media(delta),
        "sentimento_avaliadas": len(pares),
        "sentimento_melhora_pct": _pct(sum(1 for x in delta if x > 0), len(pares)),
        "sentimento_piora_pct": _pct(sum(1 for x in delta if x < 0), len(pares)),
        "dias_d0_primeiro_contato_mediana": _mediana(dias_d0),
        "clientes_p0_tratados": len(p0),
        "tentativas": len(tents),
        "clientes_com_tentativa": len(clientes_tent),
        "tentativas_por_cliente": round(len(tents) / len(clientes_tent), 2) if clientes_tent else None,
        "sem_contato_3": len(sem_contato_3),
        "sem_contato_3_pct": _pct(len(sem_contato_3), len(clientes_tent)),
        "reaberturas": len(reabs),
        "reabertura_dias_media": _media(dias_reab),
        "taxa_reabertura_acum_pct": _pct(len(reabertos_acum & concluidos_acum), len(concluidos_acum)),
        "churn_30d_tratados": len(churn_tratados),
        "churn_30d_tratados_pct": _pct(len(churn_tratados), len(com_base)),
        "churn_apos_tratativa": len(churn_pos),
        "clientes_com_base": len(com_base),
    }


# ============================================================ distribuições ==
def _contagem(itens, func) -> list:
    c = Counter()
    for x in itens:
        for v in func(x):
            if v:
                c[v] += 1
    return c.most_common()


def _ranking_com_variacao(atual: list, anterior: list, total: int, extra=None) -> list:
    ant = dict(anterior)
    out = []
    for nome, n in atual:
        item = {"nome": nome, "qtd": n, "pct": _pct(n, total), "anterior": ant.get(nome, 0), "var": n - ant.get(nome, 0)}
        if extra:
            item.update(extra(nome))
        out.append(item)
    novos_zerados = [k for k in ant if k not in dict(atual)]
    for nome in novos_zerados:
        out.append({"nome": nome, "qtd": 0, "pct": 0, "anterior": ant[nome], "var": -ant[nome], **(extra(nome) if extra else {})})
    return out


def _desempenho_grupo(trats: list) -> dict:
    total = len(trats)
    pares = [int(t["sentimento_fim"]) - int(t["sentimento_inicio"]) for t in trats
             if t.get("sentimento_inicio") and t.get("sentimento_fim")]
    return {
        "qtd": total,
        "contato_pct": _pct(sum(1 for t in trats if t.get("resultado") in CONTATO_EFETIVO), total),
        "conc_com_contato_pct": _pct(sum(1 for t in trats if _sem_retorno(t) and t.get("resultado") in CONTATO_EFETIVO), total),
        "delta_sentimento": _media(pares),
        "avaliadas": len(pares),
    }


def _faixa_dv(dv):
    if dv is None:
        return "Sem D0"
    for a, b, nome in FAIXAS_DV:
        if a <= dv <= b:
            return nome
    return "Sem D0"


# ========================================================== casos destaque ===
def _linha_do_tempo(chave: str, trats_cliente: list, tents_cliente: list, reabs_cliente: list) -> list:
    ev = []
    for x in tents_cliente:
        ev.append({"em": x.get("registrado_em"), "tipo": "tentativa",
                   "texto": f"{x.get('etapa')}ª tentativa · {x.get('resultado')}"})
    for t in trats_cliente:
        ret = f" · retorno {t['data_retorno']}" if t.get("data_retorno") else " · concluída"
        ev.append({"em": t.get("registrado_em"), "tipo": "tratativa",
                   "texto": f"Tratativa · {t.get('resultado')}{ret}"})
    for r in reabs_cliente:
        ev.append({"em": r.get("reaberto_em"), "tipo": "reabertura",
                   "texto": f"Reaberto ({r.get('ordem')}ª vez) · {r.get('canal') or '-'} · {r.get('motivo') or '-'}"})
    return sorted(ev, key=lambda e: str(e["em"] or ""))


def _casos_destaque(trats_sem, todas_trats, tents_todas, reabs_sem, reabs_todas, base, causas_acum: Counter) -> list:
    por_cliente = defaultdict(list)
    for t in trats_sem:
        por_cliente[str(t["chv_ctr_ibge"])].append(t)
    hist = defaultdict(list)
    for t in todas_trats:
        hist[str(t["chv_ctr_ibge"])].append(t)
    tents = defaultdict(list)
    for x in tents_todas:
        tents[str(x["chv_ctr_ibge"])].append(x)
    reabs = defaultdict(list)
    for r in reabs_todas:
        reabs[str(r["chv_ctr_ibge"])].append(r)

    candidatos = []  # (prioridade, tipo, chave, motivo)
    for c, lst in por_cliente.items():
        texto = _norm(" ".join(str(t.get("observacao") or "") + " " + str(t.get("compromisso") or "") for t in lst))
        termos = sorted({termo.strip() for termo in TERMOS_RISCO if termo in f" {texto} "})
        if termos:
            gat = next((t for t in lst if any(x in f" {_norm(str(t.get('observacao') or '') + ' ' + str(t.get('compromisso') or ''))} " for x in termos)), None)
            candidatos.append((1, "Risco explícito de churn", c, f"Observação menciona: {', '.join(termos).lower()}", gat))
        for t in lst:
            if t.get("sentimento_inicio") and t.get("sentimento_fim"):
                d = int(t["sentimento_fim"]) - int(t["sentimento_inicio"])
                if d >= 2:
                    candidatos.append((3, "Virada de sentimento", c, f"Sentimento de {t['sentimento_inicio']} para {t['sentimento_fim']} (+{d})", t))
                elif d < 0:
                    candidatos.append((2, "Piora de sentimento", c, f"Sentimento caiu de {t['sentimento_inicio']} para {t['sentimento_fim']}", t))
        raras = [(x, t) for t in lst for x in _lista(t.get("causas")) if causas_acum.get(x, 0) == 1]
        if raras:
            candidatos.append((5, "Causa nova ou rara", c, f"Causa registrada uma única vez no piloto: {raras[0][0]}", raras[0][1]))
        if len(hist[c]) >= 3:
            candidatos.append((4, "Contato recorrente", c, f"{len(hist[c])} tratativas registradas para o cliente", None))
        dc = _d((base.get(c) or {}).get("DATA_CHURN"))
        prim = min((_d(t.get("registrado_em")) for t in hist[c] if _d(t.get("registrado_em"))), default=None)
        if dc and prim and dc >= prim:
            candidatos.append((1, "Churn após tratativa", c, f"Churn em {dc.strftime('%d/%m/%Y')}, após o 1º atendimento", None))
        etapas = [int(x.get("etapa") or 0) for x in tents[c]]
        if etapas and max(etapas) >= MAX_TENTATIVAS and not any(t.get("resultado") in CONTATO_EFETIVO for t in hist[c]):
            candidatos.append((3, "Sem contato após 3 tentativas", c, "Três tentativas sem contato efetivo", None))
    for r in reabs_sem:
        c = str(r["chv_ctr_ibge"])
        dias = r.get("dias_apos_conclusao")
        candidatos.append((1, "Reabertura", c, f"Voltou {dias} dia(s) após a conclusão · {r.get('motivo') or '-'}", None))
        if c not in por_cliente:
            por_cliente[c] = []

    candidatos.sort(key=lambda x: x[0])
    escolhidos, usados, por_tipo = [], set(), Counter()
    for prio, tipo, c, motivo, gatilho in candidatos:
        if c in usados or por_tipo[tipo] >= 2:
            continue
        usados.add(c)
        por_tipo[tipo] += 1
        h = sorted(hist[c], key=lambda t: str(t.get("registrado_em") or ""))
        ult = h[-1] if h else {}
        ref_t = gatilho or ult  # tratativa que motivou a seleção (ou a mais recente)
        b = base.get(c) or {}
        dv = None
        d0 = _d(b.get("DATA_D0"))
        if d0 and ref_t.get("registrado_em"):
            dv = (_d(ref_t["registrado_em"]) - d0).days
        obs = str(ref_t.get("observacao") or "").strip()
        escolhidos.append({
            "tipo": tipo, "motivo_selecao": motivo, "chave": c, "chave_mascarada": _mascarar(c),
            "cidade": b.get("CIDADE"), "territorio": b.get("TERRITORIO_RSI"), "prioridade": b.get("PRIORIDADE"),
            "dia_vida_no_contato": dv, "responsavel": ref_t.get("responsavel_tratamento"),
            "referencia_em": ref_t.get("registrado_em"),
            "categorias": _categorias(ref_t) if ref_t else [], "causas": _lista(ref_t.get("causas")), "acoes": _lista(ref_t.get("acoes")),
            "resultado": ref_t.get("resultado"), "sentimento_inicio": ref_t.get("sentimento_inicio"),
            "sentimento_fim": ref_t.get("sentimento_fim"),
            "situacao": "Em acompanhamento" if ult and not _sem_retorno(ult) else ("Concluído" if ult else "Sem tratativa"),
            "observacao": (obs[:400] + "…") if len(obs) > 400 else obs,
            "linha_do_tempo": _linha_do_tempo(c, h, tents[c], reabs[c]),
        })
        if len(escolhidos) >= 8:
            break
    return escolhidos


# =================================================== experiência digital =====
def _nota_final(t):
    """Somente avaliações explícitas de 0 a 3; ausência não vira zero."""
    v = t.get("sentimento_fim")
    try:
        if v is None or str(v).strip() == "":
            return None
        n = float(v)
        return int(n) if n.is_integer() and 0 <= n <= 5 else None
    except (ValueError, TypeError, OverflowError):
        return None


def _contrato(chave):
    """Chave operacional: contrato seguido de 7 caracteres do IBGE."""
    c = str(chave or "").strip()
    return c[:-7] if len(c) > 7 else c


def _avaliacoes_criticas(trats_sem, todas_trats, tents, reabs, base):
    """Todas as tratativas com sentimento_fim <= 3, sem limite e sem contratos fixos."""
    avaliacoes = [t for t in trats_sem if (nota := _nota_final(t)) is not None and nota <= 3]
    historico = defaultdict(list)
    for t in todas_trats:
        historico[str(t["chv_ctr_ibge"])].append(t)
    por_tent = defaultdict(list)
    for x in tents:
        por_tent[str(x["chv_ctr_ibge"])].append(x)
    por_reab = defaultdict(list)
    for x in reabs:
        por_reab[str(x["chv_ctr_ibge"])].append(x)
    saida = []
    for indice, atual in enumerate(avaliacoes):
        chave = str(atual["chv_ctr_ibge"])
        hist = sorted(historico[chave], key=lambda t: (str(t.get("registrado_em") or ""), int(t.get("id") or 0)))
        ultima = hist[-1] if hist else atual
        b = base.get(chave) or {}
        saida.append({
            "chave": chave, "registro_id": str(atual.get("id") or f"{chave}-{atual.get('registrado_em')}-{indice}"), "contrato": _contrato(chave), "chave_mascarada": _mascarar(chave),
            "nota_final": _nota_final(atual), "cidade": b.get("CIDADE"),
            "territorio": b.get("TERRITORIO_RSI"), "responsavel": atual.get("responsavel_tratamento"),
            "registrado_em": atual.get("registrado_em"), "resultado": atual.get("resultado"),
            "categorias": _categorias(atual), "causas": _lista(atual.get("causas")),
            "acoes": _lista(atual.get("acoes")), "observacao": str(atual.get("observacao") or "").strip(),
            "situacao": "Em acompanhamento" if not _sem_retorno(ultima) else "Concluído operacionalmente (resolução não confirmada)",
            "retorno": ultima.get("data_retorno"),
            "linha_do_tempo": _linha_do_tempo(chave, hist, por_tent[chave], por_reab[chave]),
        })
    return sorted(saida, key=lambda x: (x["nota_final"], x["registrado_em"] or ""))


def _orientacao_app(trats):
    orientadas = [t for t in trats if any(_norm(a).strip() == "ORIENTACAO APP" for a in _lista(t.get("acoes")))]
    clientes = {str(t["chv_ctr_ibge"]) for t in orientadas}
    causas = Counter(c for t in orientadas for c in _lista(t.get("causas")))
    return {
        "tratativas": len(orientadas), "clientes": len(clientes),
        "participacao_pct": _pct(len(orientadas), len(trats)),
        "contatos_efetivos": sum(t.get("resultado") in CONTATO_EFETIVO for t in orientadas),
        "em_acompanhamento": sum(not _sem_retorno(t) for t in orientadas),
        "concluidas_operacionalmente": sum(_sem_retorno(t) for t in orientadas),
        "causas": [{"nome": k, "qtd": v} for k, v in causas.most_common(10)],
        "casos": [{"contrato": _contrato(t["chv_ctr_ibge"]), "chave_mascarada": _mascarar(t["chv_ctr_ibge"]),
                   "resultado": t.get("resultado"), "causas": _lista(t.get("causas")),
                   "observacao": str(t.get("observacao") or "").strip(),
                   "situacao": "Em acompanhamento" if not _sem_retorno(t) else "Concluído operacionalmente",
                   "registrado_em": t.get("registrado_em")} for t in orientadas],
        "perfil_etario_disponivel": False,
        "nota_metodologica": "A base atual do relatório não disponibiliza idade ou data de nascimento. Não é possível quantificar clientes idosos nem afirmar que representam volume alto. A ação Orientação App indica suporte digital, não comprova faixa etária ou resolução." ,
    }


# ================================================================ insights ===
def _confianca(n):
    return "Alta" if n >= AMOSTRA_MINIMA else ("Média" if n >= 10 else "Baixa")


def _insights(m, ma, causas, cat_acao, territorios, ref, semana_trats) -> list:
    out = []
    n = m["tratativas"]
    if n == 0:
        return [{"nivel": "info", "titulo": "Sem tratativas na semana",
                 "evidencia": "Nenhum registro no período selecionado.",
                 "implicacao": "Não há base para leitura da semana.",
                 "acao": "Confirmar se a operação registrou as tratativas na Central.", "confianca": "—"}]
    if n < AMOSTRA_MINIMA:
        out.append({"nivel": "info", "titulo": "Amostra pequena",
                    "evidencia": f"{n} tratativa(s) na semana (mínimo recomendado: {AMOSTRA_MINIMA}).",
                    "implicacao": "Percentuais oscilam muito com poucos casos; leia como sinal, não como tendência.",
                    "acao": "Apresentar números absolutos ao lado dos percentuais.", "confianca": "—"})
    ce, cea = m["contato_efetivo_pct"], ma["contato_efetivo_pct"]
    if ce is not None and cea is not None and abs(ce - cea) >= 5:
        sobe = ce > cea
        out.append({"nivel": "positivo" if sobe else "atencao",
                    "titulo": f"Contato efetivo {'subiu' if sobe else 'caiu'} {abs(ce - cea):.1f} p.p.",
                    "evidencia": f"{ce:.1f}% na semana vs. {cea:.1f}% na anterior ({m['contato_efetivo']} de {n}).",
                    "implicacao": "Mudança relevante na capacidade de falar com o cliente.",
                    "acao": "Identificar o que mudou (horário, canal, perfil da fila) e " + ("padronizar." if sobe else "corrigir a causa."),
                    "confianca": _confianca(n)})
    if m["concluidas"] and m["concluidas_sem_contato"] / m["concluidas"] >= 0.3:
        out.append({"nivel": "atencao", "titulo": "Muitos encerramentos sem contato",
                    "evidencia": f"{m['concluidas_sem_contato']} de {m['concluidas']} conclusões foram sem contato efetivo.",
                    "implicacao": "Esses casos não podem ser lidos como resolvidos; o risco do cliente permanece.",
                    "acao": "Aplicar as 3 tentativas antes de concluir e testar canal alternativo após a 2ª.",
                    "confianca": _confianca(m["concluidas"])})
    if causas:
        top = causas[0]
        out.append({"nivel": "info", "titulo": f"{top['nome']} lidera as dores",
                    "evidencia": f"{top['qtd']} caso(s), {top['pct']}% das tratativas; semana anterior: {top['anterior']}.",
                    "implicacao": f"Categoria: {top.get('categoria') or 'não classificada'}. Principal alvo de ação preventiva.",
                    "acao": "Levar a causa para a área responsável com exemplos concretos.", "confianca": _confianca(top["qtd"])})
        cresc = max(causas, key=lambda x: x["var"])
        if cresc["var"] >= 3 and cresc["nome"] != top["nome"]:
            out.append({"nivel": "atencao", "titulo": f"{cresc['nome']} em crescimento",
                        "evidencia": f"De {cresc['anterior']} para {cresc['qtd']} caso(s) (+{cresc['var']}).",
                        "implicacao": "Possível sinal precoce de problema sistêmico.",
                        "acao": "Investigar se há concentração por cidade, vendedor ou data de instalação.",
                        "confianca": _confianca(cresc["qtd"])})
    validos = [x for x in cat_acao if x["qtd"] >= 3 and x["delta_sentimento"] is not None
               and x["causa"] != "Sem causa" and x["acao"] != "Sem ação"]
    por_causa = defaultdict(list)
    for x in validos:
        por_causa[x["causa"]].append(x)
    for causa, lst in list(por_causa.items())[:3]:
        if len(lst) >= 2:
            lst.sort(key=lambda x: x["delta_sentimento"], reverse=True)
            a, b = lst[0], lst[-1]
            if a["delta_sentimento"] - b["delta_sentimento"] >= 0.5:
                out.append({"nivel": "positivo", "titulo": f"Para {causa}, “{a['acao']}” funciona melhor",
                            "evidencia": f"Δ sentimento {a['delta_sentimento']:+.1f} ({a['qtd']} casos) vs. {b['delta_sentimento']:+.1f} em “{b['acao']}” ({b['qtd']}).",
                            "implicacao": "Há uma abordagem com melhor resposta do cliente para a mesma dor.",
                            "acao": "Avaliar tornar essa ação o padrão para a causa.", "confianca": _confianca(a["qtd"] + b["qtd"])})
    if territorios and n >= 10:
        t = territorios[0]
        if t["pct"] and t["pct"] >= 50:
            out.append({"nivel": "info", "titulo": f"Concentração em {t['nome']}",
                        "evidencia": f"{t['qtd']} tratativa(s), {t['pct']}% da semana.",
                        "implicacao": "A leitura da semana reflete principalmente esse território.",
                        "acao": "Verificar se a fila está equilibrada entre territórios.", "confianca": _confianca(n)})
    if m["reaberturas"]:
        out.append({"nivel": "critico" if (m["reabertura_dias_media"] or 99) <= 7 else "atencao",
                    "titulo": f"{m['reaberturas']} caso(s) reaberto(s)",
                    "evidencia": f"Retorno médio {m['reabertura_dias_media']} dia(s) após a conclusão; taxa acumulada {m['taxa_reabertura_acum_pct']}%.",
                    "implicacao": "Retornos em até 7 dias indicam solução paliativa ou expectativa não alinhada.",
                    "acao": "Revisar a ação aplicada em cada caso reaberto.", "confianca": _confianca(m["reaberturas"])})
    if m["sem_contato_3"]:
        out.append({"nivel": "atencao", "titulo": f"{m['sem_contato_3']} cliente(s) sem contato após 3 tentativas",
                    "evidencia": f"{m['sem_contato_3_pct']}% dos clientes com tentativa registrada.",
                    "implicacao": "Pode indicar cadastro desatualizado, canal ou horário inadequado.",
                    "acao": "Verificar telefone na base e testar outro canal/horário.", "confianca": _confianca(m["clientes_com_tentativa"])})
    sd, sda = m["sentimento_delta"], ma["sentimento_delta"]
    if sd is not None:
        out.append({"nivel": "positivo" if sd > 0 else "atencao",
                    "titulo": f"Sentimento {'melhora' if sd > 0 else 'não melhora'} durante o atendimento",
                    "evidencia": f"Δ médio {sd:+.2f} em {m['sentimento_avaliadas']} avaliação(ões)"
                                 + (f"; semana anterior {sda:+.2f}." if sda is not None else "."),
                    "implicacao": "Mede a percepção do cliente ao longo do contato, não a resolução do problema.",
                    "acao": "Cruzar com reaberturas para confirmar se a melhora se sustenta.",
                    "confianca": _confianca(m["sentimento_avaliadas"])})
    if m["churn_apos_tratativa"]:
        out.append({"nivel": "critico", "titulo": f"{m['churn_apos_tratativa']} cliente(s) com churn após tratativa",
                    "evidencia": f"Clientes atendidos na semana com cancelamento registrado depois do 1º contato.",
                    "implicacao": "Casos que a atuação não conseguiu reter; fonte direta de aprendizado.",
                    "acao": "Revisar os casos na seção de destaques e mapear o gatilho de saída.",
                    "confianca": _confianca(m["churn_apos_tratativa"])})
    return out


# ============================================================ qualidade ======
def _qualidade(trats: list, ref: dict) -> list:
    n = len(trats)
    efetivas = [t for t in trats if t.get("resultado") in CONTATO_EFETIVO]
    ne = len(efetivas)

    def item(nome, qtd, impacto, base=None):
        base_n = n if base is None else base
        return {"item": nome, "qtd": qtd, "pct": _pct(qtd, base_n), "impacto": impacto,
                "base": "contatos efetivos" if base is not None else "tratativas"}
    return [
        item("Contato efetivo sem categoria da dor", sum(1 for t in efetivas if not _lista(t.get("categorias"))),
             "Categoria inferida pela causa quando possível.", ne),
        item("Contato efetivo sem causa raiz", sum(1 for t in efetivas if not _lista(t.get("causas"))),
             "Diagnóstico de dores subestimado.", ne),
        item("Sem ação tomada", sum(1 for t in trats if not _lista(t.get("acoes"))), "Análise causa × ação incompleta."),
        item("Contato efetivo sem sentimento início/fim",
             sum(1 for t in efetivas if not (t.get("sentimento_inicio") and t.get("sentimento_fim"))),
             "Δ sentimento calculado sobre amostra menor.", ne),
        item("Sem observação", sum(1 for t in trats if not str(t.get("observacao") or "").strip()),
             "Casos de destaque com menos contexto."),
        item("Sem responsável", sum(1 for t in trats if not t.get("responsavel_tratamento")), "Leitura por equipe incompleta."),
    ]


# ================================================================= principal ==
def gerar(inicio: date, territorio: str | None = None, responsavel: str | None = None) -> dict:
    inicio = segunda_da_semana(inicio)
    fim = inicio + timedelta(days=6)
    ini_ant, fim_ant = inicio - timedelta(days=7), inicio - timedelta(days=1)

    todas = tratativas_db.listar()
    tents = tratativas_db.listar_tentativas()
    reabs = tratativas_db.listar_reaberturas()

    chaves = {str(t["chv_ctr_ibge"]) for t in todas} | {str(x["chv_ctr_ibge"]) for x in tents}
    base, ref = _base_clientes(chaves)

    def ok_filtro(chave, resp=None):
        if territorio and (base.get(str(chave)) or {}).get("TERRITORIO_RSI") != territorio:
            return False
        if responsavel and resp is not None and resp != responsavel:
            return False
        return True

    todas = [t for t in todas if ok_filtro(t["chv_ctr_ibge"], t.get("responsavel_tratamento") or "")]
    tents = [x for x in tents if ok_filtro(x["chv_ctr_ibge"], x.get("responsavel") or "")]
    reabs = [r for r in reabs if ok_filtro(r["chv_ctr_ibge"], r.get("responsavel") or "")]

    def janela(itens, campo, a, b):
        return [x for x in itens if (d := _d(x.get(campo))) and a <= d <= b]

    def ate(itens, campo, b):
        return [x for x in itens if (d := _d(x.get(campo))) and d <= b]

    t_sem, t_ant, t_acu = janela(todas, "registrado_em", inicio, fim), janela(todas, "registrado_em", ini_ant, fim_ant), ate(todas, "registrado_em", fim)
    x_sem, x_ant, x_acu = janela(tents, "registrado_em", inicio, fim), janela(tents, "registrado_em", ini_ant, fim_ant), ate(tents, "registrado_em", fim)
    r_sem, r_ant, r_acu = janela(reabs, "reaberto_em", inicio, fim), janela(reabs, "reaberto_em", ini_ant, fim_ant), ate(reabs, "reaberto_em", fim)

    def conc_reab(limite):
        conc = {str(t["chv_ctr_ibge"]) for t in ate(todas, "registrado_em", limite) if _sem_retorno(t)}
        reab = {str(r["chv_ctr_ibge"]) for r in ate(reabs, "reaberto_em", limite)}
        return conc, reab

    m = _metricas(t_sem, x_sem, r_sem, base, *conc_reab(fim))
    ma = _metricas(t_ant, x_ant, r_ant, base, *conc_reab(fim_ant))
    mc = _metricas(t_acu, x_acu, r_acu, base, *conc_reab(fim))

    # ---- tendência das últimas 8 semanas
    tendencia = []
    for k in range(7, -1, -1):
        a = inicio - timedelta(days=7 * k)
        b = a + timedelta(days=6)
        mk = _metricas(janela(todas, "registrado_em", a, b), janela(tents, "registrado_em", a, b),
                       janela(reabs, "reaberto_em", a, b), base, *conc_reab(b))
        tendencia.append({"semana": a.isoformat(), "rotulo": a.strftime("%d/%m"), "tratativas": mk["tratativas"],
                          "contato_efetivo_pct": mk["contato_efetivo_pct"], "sentimento_delta": mk["sentimento_delta"],
                          "reaberturas": mk["reaberturas"], "concluidas_sem_contato_pct": mk["concluidas_sem_contato_pct"]})

    # ---- funil da semana
    acionados = {str(t["chv_ctr_ibge"]) for t in t_sem} | {str(x["chv_ctr_ibge"]) for x in x_sem}
    com_contato = {str(t["chv_ctr_ibge"]) for t in t_sem if t.get("resultado") in CONTATO_EFETIVO}
    ultima_sem = {}
    for t in sorted(t_sem, key=lambda t: (str(t.get("registrado_em")), int(t.get("id") or 0))):
        ultima_sem[str(t["chv_ctr_ibge"])] = t
    concluidos = {c for c, t in ultima_sem.items() if _sem_retorno(t)}
    conc_contato = {c for c in concluidos if c in com_contato}
    reab_pos = {str(r["chv_ctr_ibge"]) for r in reabs if (d := _d(r.get("reaberto_em"))) and d >= inicio}
    sustentados = conc_contato - reab_pos
    # Funil encadeado: cada etapa é subconjunto da anterior.
    etapas = [("Clientes acionados (tentativa ou tratativa)", len(acionados)),
              ("Com contato efetivo", len(com_contato & acionados)),
              ("Concluídos após contato efetivo", len(conc_contato)),
              ("Sem reabertura até hoje", len(sustentados))]
    funil_paralelo = {"concluidos_sem_contato": len(concluidos - com_contato),
                      "em_acompanhamento": len(set(ultima_sem) - concluidos),
                      "so_tentativa": len(acionados - set(ultima_sem))}
    funil, anterior_v = [], None
    for nome, v in etapas:
        funil.append({"etapa": nome, "qtd": v, "pct_anterior": _pct(v, anterior_v) if anterior_v is not None else None,
                      "pct_inicio": _pct(v, etapas[0][1])})
        anterior_v = v

    # ---- diagnóstico
    causas_sem = _contagem(t_sem, lambda t: _lista(t.get("causas")))
    causas_ant = _contagem(t_ant, lambda t: _lista(t.get("causas")))
    causas_acum = Counter(dict(_contagem(t_acu, lambda t: _lista(t.get("causas")))))
    causas = _ranking_com_variacao(causas_sem, causas_ant, len(t_sem),
                                   extra=lambda nome: {"categoria": categoria_da_causa(nome)})

    def grupo_por(func):
        g = defaultdict(list)
        for t in t_sem:
            for v in func(t) or ["Não informado"]:
                g[v].append(t)
        out = [{"nome": k, **_desempenho_grupo(v), "pct": _pct(len(v), len(t_sem))} for k, v in g.items()]
        return sorted(out, key=lambda x: -x["qtd"])

    categorias = grupo_por(lambda t: (["Ambas"] if len(_categorias(t)) > 1 else _categorias(t)))
    acoes = grupo_por(lambda t: _lista(t.get("acoes")))
    resultados = grupo_por(lambda t: [t.get("resultado")] if t.get("resultado") else [])
    territorios = grupo_por(lambda t: [(base.get(str(t["chv_ctr_ibge"])) or {}).get("TERRITORIO_RSI") or "Não localizado"])
    cidades = grupo_por(lambda t: [(base.get(str(t["chv_ctr_ibge"])) or {}).get("CIDADE") or "Não localizada"])[:12]
    prioridades = grupo_por(lambda t: [(base.get(str(t["chv_ctr_ibge"])) or {}).get("PRIORIDADE") or "Sem prioridade"])

    def dv(t):
        d0 = _d((base.get(str(t["chv_ctr_ibge"])) or {}).get("DATA_D0"))
        d = _d(t.get("registrado_em"))
        return [_faixa_dv((d - d0).days if d0 and d else None)]
    faixas = grupo_por(dv)
    ordem_f = [f[2] for f in FAIXAS_DV] + ["Sem D0"]
    faixas.sort(key=lambda x: ordem_f.index(x["nome"]) if x["nome"] in ordem_f else 99)
    dias = grupo_por(lambda t: [DIAS_SEMANA[_d(t["registrado_em"]).weekday()]] if _d(t.get("registrado_em")) else [])
    dias.sort(key=lambda x: DIAS_SEMANA.index(x["nome"]) if x["nome"] in DIAS_SEMANA else 99)

    combos = defaultdict(list)
    # Apenas tratativas com causa e ação registradas (lacunas aparecem em Qualidade dos dados).
    for t in t_sem:
        for c in _lista(t.get("causas")):
            for a in _lista(t.get("acoes")):
                combos[(c, a)].append(t)
    cat_acao = sorted(({"causa": c, "acao": a, **_desempenho_grupo(v)} for (c, a), v in combos.items()),
                      key=lambda x: (-x["qtd"], x["causa"]))[:20]

    tent_result = defaultdict(Counter)
    for x in x_sem:
        tent_result[int(x.get("etapa") or 0)][x.get("resultado")] += 1
    tentativas = [{"etapa": e, "total": sum(c.values()), "resultados": dict(c)} for e, c in sorted(tent_result.items())]

    equipe = []
    por_resp = defaultdict(list)
    for t in t_sem:
        por_resp[t.get("responsavel_tratamento") or "Não informado"].append(t)
    for nome, lst in por_resp.items():
        d = _desempenho_grupo(lst)
        equipe.append({"nome": nome, **d, "clientes": len({str(t["chv_ctr_ibge"]) for t in lst}),
                       "concluidas": sum(1 for t in lst if _sem_retorno(t)),
                       "tentativas": sum(1 for x in x_sem if (x.get("responsavel") or "") == nome)})
    equipe.sort(key=lambda x: -x["qtd"])

    lista_reab = []
    for r in sorted(r_sem, key=lambda r: str(r.get("reaberto_em"))):
        c = str(r["chv_ctr_ibge"])
        orig = next((t for t in todas if t.get("id") == r.get("tratativa_concluida_id")), None)
        b = base.get(c) or {}
        lista_reab.append({"chave_mascarada": _mascarar(c), "cidade": b.get("CIDADE"), "concluido_em": r.get("concluido_em"),
                           "reaberto_em": r.get("reaberto_em"), "dias": r.get("dias_apos_conclusao"), "ordem": r.get("ordem"),
                           "origem": r.get("origem"), "canal": r.get("canal"), "motivo": r.get("motivo"),
                           "causa_original": ", ".join(_lista((orig or {}).get("causas"))) or None,
                           "acao_original": ", ".join(_lista((orig or {}).get("acoes"))) or None,
                           "responsavel": r.get("responsavel")})

    destaques = _casos_destaque(t_sem, todas, tents, r_sem, reabs, base, causas_acum)
    avaliacoes_criticas = _avaliacoes_criticas(t_sem, todas, tents, reabs, base)
    orientacao_app = _orientacao_app(t_sem)
    insights = _insights(m, ma, causas, cat_acao, territorios, ref, t_sem)
    # padrão brasileiro de decimais nos textos (ex.: 23.9% -> 23,9%)
    for i in insights:
        for k in ("titulo", "evidencia", "implicacao", "acao"):
            i[k] = re.sub(r"(\d)\.(\d)", r"\1,\2", str(i.get(k) or ""))

    return {
        "periodo": {"inicio": inicio.isoformat(), "fim": fim.isoformat(), "anterior_inicio": ini_ant.isoformat(),
                    "anterior_fim": fim_ant.isoformat(), "semana_iso": inicio.isocalendar()[1],
                    "gerado_em": datetime.now().replace(microsecond=0).isoformat()},
        "filtros": {"territorio": territorio, "responsavel": responsavel},
        "base": ref,
        "indicadores": {"semana": m, "anterior": ma, "acumulado": mc},
        "tendencia": tendencia,
        "funil": funil,
        "funil_paralelo": funil_paralelo,
        "diagnostico": {"categorias": categorias, "causas": causas, "acoes": acoes, "resultados": resultados,
                        "causa_acao": cat_acao, "territorios": territorios, "cidades": cidades,
                        "prioridades": prioridades, "faixas_dia_vida": faixas, "dias_semana": dias},
        "tentativas": tentativas,
        "reaberturas": lista_reab,
        "equipe": equipe,
        "casos_destaque": destaques,
        "avaliacoes_criticas": avaliacoes_criticas,
        "orientacao_app": orientacao_app,
        "insights": insights,
        "qualidade": _qualidade(t_sem, ref),
        "amostra_pequena": m["tratativas"] < AMOSTRA_MINIMA,
    }
