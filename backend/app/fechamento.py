"""Fechamento detalhado das tratativas, caso a caso.

Monta o relatório no formato usado pela operação para prestar contas à gestão:
quadro-resumo por responsável (Finalizado, Finalizado sem contato, Pendente)
e o detalhe de cada cliente: dor, o que aconteceu, ação tomada, próximo passo,
tentativas de contato (com canal) e retorno do cliente após a conclusão.

Regras de classificação (situação ao fim do período):
- FINALIZADO ............... última tratativa sem data de retorno e com contato efetivo.
- FINALIZADO (N ATENDEU) ... última tratativa sem data de retorno e sem contato efetivo.
- PENDENTE (EM TRATAMENTO) . última tratativa com data de retorno.
- EM TENTATIVA DE CONTATO .. só tentativas registradas, ainda sem tratativa.
Cliente que voltou após a conclusão mantém a situação da última tratativa e recebe o
aviso "voltou após o encerramento" (com motivo e data), como no fechamento manual.
Concluído não significa resolvido: o texto nunca afirma solução que não foi registrada.
"""
from __future__ import annotations

import json
from collections import Counter, OrderedDict, defaultdict
from datetime import date, datetime

import pandas as pd

from . import data_loader, tratativas_db

CONTATO_EFETIVO = {"Falou com titular", "Falou c/ terceiro"}
ORDEM_STATUS = ["FINALIZADO", "FINALIZADO (N ATENDEU)", "PENDENTE (EM TRATAMENTO)", "EM TENTATIVA DE CONTATO"]
ORDINAL = {1: "1ª", 2: "2ª", 3: "3ª"}


# ------------------------------------------------------------ utilidades ----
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


def _br(d) -> str:
    x = _d(d) if not isinstance(d, date) else d
    return x.strftime("%d/%m/%Y") if x else "-"


def _br_curta(d) -> str:
    x = _d(d) if not isinstance(d, date) else d
    return x.strftime("%d/%m") if x else "-"


def _hora(v) -> str:
    x = _dt(v)
    return x.strftime("%d/%m %H:%M") if x else "-"


def _pct(n, total) -> float:
    return round(n / total * 100) if total else 0


def _primeiro_nome(nome: str | None) -> str:
    return (nome or "").split(" ")[0].upper() if nome else "SEM RESPONSÁVEL"


def _juntar(itens: list, conj="e") -> str:
    itens = [i for i in itens if i]
    if not itens:
        return ""
    if len(itens) == 1:
        return itens[0]
    return f"{', '.join(itens[:-1])} {conj} {itens[-1]}"


def _limpo(v):
    if v is None or (isinstance(v, float) and pd.isna(v)) or v is pd.NaT:
        return None
    if hasattr(v, "isoformat"):
        return v.isoformat()[:10]
    if hasattr(v, "item"):
        return v.item()
    return v


def _frase(txt: str | None) -> str:
    t = " ".join(str(txt or "").split())
    if not t:
        return ""
    t = t[0].upper() + t[1:]
    return t if t[-1] in ".!?" else t + "."


# ------------------------------------------------------------- tentativas ----
def resumo_tentativas(tents: list) -> str:
    """Ex.: '2 tentativas via WhatsApp e a 3ª via ligação'."""
    if not tents:
        return ""
    tents = sorted(tents, key=lambda x: (int(x.get("etapa") or 0), str(x.get("registrado_em") or "")))
    canais = [(x.get("canal") or "").strip() for x in tents]
    if not any(canais):
        return f"{len(tents)} tentativa(s) de contato sem sucesso"
    grupos = []  # [(canal, [etapas])]
    for x, c in zip(tents, canais):
        c = c or "canal não informado"
        if grupos and grupos[-1][0] == c:
            grupos[-1][1].append(int(x.get("etapa") or 0))
        else:
            grupos.append((c, [int(x.get("etapa") or 0)]))
    partes = []
    for i, (c, etapas) in enumerate(grupos):
        canal = c if c in ("WhatsApp", "SMS", "E-mail") else c.lower()
        if len(etapas) > 1 and i == 0:
            partes.append(f"{len(etapas)} tentativas via {canal}")
        elif len(etapas) > 1:
            partes.append(f"as {len(etapas)} seguintes via {canal}")
        else:
            partes.append(f"{'a ' if i else ''}{ORDINAL.get(etapas[0], f'{etapas[0]}ª')} {'tentativa ' if not i else ''}via {canal}")
    return _juntar(partes)


def _padrao_tentativas(clientes: list) -> str:
    """Frase única quando os clientes sem contato seguiram o mesmo padrão de canais."""
    frases = Counter(c["tentativas_resumo"] for c in clientes if c["tentativas_resumo"])
    if not frases:
        return ""
    frase, n = frases.most_common(1)[0]
    if n == len(clientes):
        return frase
    return ""


# --------------------------------------------------------------- principal ---
def gerar(inicio: date, fim: date, responsavel: str | None = None, territorio: str | None = None,
          cidade: str | None = None) -> dict:
    trats = tratativas_db.listar()
    tents = tratativas_db.listar_tentativas()
    reabs = tratativas_db.listar_reaberturas()
    try:
        assumidas = tratativas_db.listar_demandas_assumidas()
    except Exception:
        assumidas = []

    def no_periodo(v):
        d = _d(v)
        return d is not None and inicio <= d <= fim

    # Clientes trabalhados no período (pelo responsável, se filtrado)
    trab = defaultdict(set)  # chave -> responsáveis
    for t in trats:
        if no_periodo(t.get("registrado_em")) and (not responsavel or t.get("responsavel_tratamento") == responsavel):
            trab[str(t["chv_ctr_ibge"])].add(t.get("responsavel_tratamento") or "")
    for x in tents:
        if no_periodo(x.get("registrado_em")) and (not responsavel or x.get("responsavel") == responsavel):
            trab[str(x["chv_ctr_ibge"])].add(x.get("responsavel") or "")

    # Base de clientes (cidade, território, D0, contrato)
    base = {}
    try:
        df = data_loader.carregar()
        sub = df[df["CHV_CTR_IBGE"].astype(str).isin(set(trab) | {str(a["chv_ctr_ibge"]) for a in assumidas})]
        cols = [c for c in ["CHV_CTR_IBGE", "CONTRATO", "CIDADE", "TERRITORIO_RSI", "SUB_RSI", "PRIORIDADE",
                            "SCORE", "DATA_D0", "FL_CHURN", "DATA_CHURN"] if c in sub.columns]
        for r in sub[cols].to_dict("records"):
            base[str(r["CHV_CTR_IBGE"])] = {k: _limpo(v) for k, v in r.items()}
    except Exception:
        pass

    def ok_local(chave):
        b = base.get(chave) or {}
        if territorio and b.get("TERRITORIO_RSI") != territorio:
            return False
        if cidade and b.get("CIDADE") != cidade:
            return False
        return True

    chaves = [c for c in trab if ok_local(c)]

    hist = defaultdict(list)
    for t in trats:
        hist[str(t["chv_ctr_ibge"])].append(t)
    tent_c = defaultdict(list)
    for x in tents:
        tent_c[str(x["chv_ctr_ibge"])].append(x)
    reab_c = defaultdict(list)
    for r in reabs:
        reab_c[str(r["chv_ctr_ibge"])].append(r)

    fim_dt = datetime.combine(fim, datetime.max.time())
    casos = []
    for c in chaves:
        h = sorted([t for t in hist[c] if (_dt(t.get("registrado_em")) or fim_dt) <= fim_dt],
                   key=lambda t: (str(t.get("registrado_em") or ""), int(t.get("id") or 0)))
        tl = sorted([x for x in tent_c[c] if (_dt(x.get("registrado_em")) or fim_dt) <= fim_dt],
                    key=lambda x: (int(x.get("etapa") or 0), str(x.get("registrado_em") or "")))
        rl = sorted([r for r in reab_c[c] if (_dt(r.get("reaberto_em")) or fim_dt) <= fim_dt],
                    key=lambda r: str(r.get("reaberto_em") or ""))
        ult = h[-1] if h else None
        reab_pos = [r for r in rl if ult and str(r.get("reaberto_em") or "") >= str(ult.get("registrado_em") or "")]
        if not ult:
            status = "EM TENTATIVA DE CONTATO"
        elif str(ult.get("data_retorno") or "").strip():
            status = "PENDENTE (EM TRATAMENTO)"
        elif ult.get("resultado") in CONTATO_EFETIVO:
            status = "FINALIZADO"
        else:
            status = "FINALIZADO (N ATENDEU)"

        # Responsável do caso = quem fez a última ação no período
        acoes_periodo = [(t.get("registrado_em"), t.get("responsavel_tratamento")) for t in h if no_periodo(t.get("registrado_em"))]
        acoes_periodo += [(x.get("registrado_em"), x.get("responsavel")) for x in tl if no_periodo(x.get("registrado_em"))]
        resp = responsavel or (sorted(acoes_periodo, key=lambda a: str(a[0] or ""))[-1][1] if acoes_periodo else None)

        b = base.get(c) or {}
        d0 = _d(b.get("DATA_D0"))
        ref = _d(ult.get("registrado_em")) if ult else (_d(tl[-1].get("registrado_em")) if tl else fim)
        com_contato = [t for t in h if t.get("resultado") in CONTATO_EFETIVO]
        # Narrativa: todas as observações em ordem (inclui as de antes do período, para contexto)
        relato = [{"em": t.get("registrado_em"), "texto": _frase(t.get("observacao")),
                   "resultado": t.get("resultado"), "no_periodo": no_periodo(t.get("registrado_em"))}
                  for t in h if str(t.get("observacao") or "").strip()]
        ultima_com_contato = com_contato[-1] if com_contato else None
        fonte = ultima_com_contato or ult or {}
        casos.append({
            "chave": c,
            "contrato": b.get("CONTRATO") or (c[:-7] if len(c) > 7 else c),
            "cliente": next((t.get("nome_cliente") for t in reversed(h) if t.get("nome_cliente")), None),
            "cidade": b.get("CIDADE"), "territorio": b.get("TERRITORIO_RSI"), "sub_rsi": b.get("SUB_RSI"),
            "prioridade": b.get("PRIORIDADE"), "score": b.get("SCORE"),
            "dia_vida": (ref - d0).days if d0 and ref else None,
            "responsavel": resp,
            "status": status,
            "categorias": _lista(fonte.get("categorias")),
            "causas": _lista(fonte.get("causas")),
            "acoes": list(OrderedDict.fromkeys(a for t in h for a in _lista(t.get("acoes")))),
            "compromisso": (ult or {}).get("compromisso"),
            "data_retorno": (ult or {}).get("data_retorno"),
            "resultado": (ult or {}).get("resultado"),
            "sentimento_inicio": fonte.get("sentimento_inicio"),
            "sentimento_fim": fonte.get("sentimento_fim"),
            "relato": relato,
            "tratativas": [{"em": t.get("registrado_em"), "resultado": t.get("resultado"),
                            "acoes": _lista(t.get("acoes")), "compromisso": t.get("compromisso"),
                            "data_retorno": t.get("data_retorno"), "responsavel": t.get("responsavel_tratamento"),
                            "observacao": t.get("observacao")} for t in h],
            "tentativas": [{"etapa": x.get("etapa"), "resultado": x.get("resultado"), "canal": x.get("canal"),
                            "em": x.get("registrado_em"), "responsavel": x.get("responsavel")} for x in tl],
            "tentativas_resumo": resumo_tentativas(tl),
            "reaberturas": [{"em": r.get("reaberto_em"), "motivo": r.get("motivo"), "canal": r.get("canal"),
                             "dias": r.get("dias_apos_conclusao"), "ordem": r.get("ordem"), "origem": r.get("origem")}
                            for r in rl],
            "voltou_apos_conclusao": bool(reab_pos),
            "retorno_em_aberto": bool(reab_pos),
            "churn": bool(b.get("FL_CHURN")),
            "data_churn": b.get("DATA_CHURN"),
            "primeira_acao_periodo": min((str(a[0]) for a in acoes_periodo if a[0]), default=None),
        })

    # Assumidos pelo responsável e ainda sem nenhuma ação no período
    sem_acao = []
    for a in assumidas:
        c = str(a["chv_ctr_ibge"])
        if c in trab or (responsavel and a.get("responsavel") != responsavel) or not ok_local(c):
            continue
        b = base.get(c) or {}
        sem_acao.append({"chave": c, "contrato": b.get("CONTRATO") or c[:-7], "cidade": b.get("CIDADE"),
                         "responsavel": a.get("responsavel"), "assumido_em": a.get("assumido_em"),
                         "prioridade": b.get("PRIORIDADE")})

    # Quadro-resumo por responsável
    por_resp = defaultdict(list)
    for x in casos:
        por_resp[x["responsavel"] or "SEM RESPONSÁVEL"].append(x)
    quadro = []
    for nome, lst in sorted(por_resp.items(), key=lambda kv: -len(kv[1])):
        total = len(lst)
        cont = Counter(x["status"] for x in lst)
        quadro.append({
            "responsavel": nome, "apelido": _primeiro_nome(nome), "total": total,
            "linhas": [{"status": s, "qtd": cont.get(s, 0), "pct": _pct(cont.get(s, 0), total)}
                       for s in ORDEM_STATUS if cont.get(s, 0) or s != "EM TENTATIVA DE CONTATO"],
        })

    ordem = {s: i for i, s in enumerate(ORDEM_STATUS)}
    casos.sort(key=lambda x: (ordem[x["status"]], -(x["score"] or 0), x["primeira_acao_periodo"] or ""))
    cidades = Counter(x["cidade"] for x in casos if x["cidade"])

    return {
        "periodo": {"inicio": inicio.isoformat(), "fim": fim.isoformat(), "dia_unico": inicio == fim,
                    "gerado_em": datetime.now().replace(microsecond=0).isoformat()},
        "filtros": {"responsavel": responsavel, "territorio": territorio, "cidade": cidade},
        "total": len(casos),
        "cidade_principal": cidades.most_common(1)[0][0] if cidades else None,
        "quadro": quadro,
        "casos": casos,
        "assumidos_sem_acao": sem_acao,
        "padrao_tentativas": _padrao_tentativas([x for x in casos if x["status"] == "FINALIZADO (N ATENDEU)"]),
        "pendencias_qualidade": {
            "sem_observacao": sum(1 for x in casos if x["status"] in ("FINALIZADO", "PENDENTE (EM TRATAMENTO)") and not x["relato"]),
            "tentativas_sem_canal": sum(1 for x in casos for t in x["tentativas"] if not t["canal"]),
            "sem_categoria": sum(1 for x in casos if x["status"] in ("FINALIZADO", "PENDENTE (EM TRATAMENTO)") and not x["categorias"]),
        },
    }
