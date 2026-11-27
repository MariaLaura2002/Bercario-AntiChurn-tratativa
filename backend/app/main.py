import base64
import re
from pathlib import Path
from datetime import datetime
"""API do Berçário AntiChurn · Central de Tratativas (FastAPI)."""
from datetime import date, datetime, timedelta
from typing import List, Optional

import pandas as pd
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import config, data_loader, regras, tratativas_db, casos_db

app = FastAPI(title="AntiChurn API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"])

RESULTADOS = ["Falou com titular", "Falou c/ terceiro", "Não atendeu", "Pediu retorno", "Nº inválido"]
CONTATO_EFETIVO = {"Falou com titular", "Falou c/ terceiro"}


@app.on_event("startup")
def _startup():
    data_loader.carregar()


# ---------------- utilitários ----------------
def _mascarar(chave: str) -> str:
    return chave if len(chave) < 12 else f"{chave[:5]}•••{chave[-6:]}"


def _limpo(v):
    if v is None or (isinstance(v, float) and pd.isna(v)) or v is pd.NaT:
        return None
    if isinstance(v, (pd.Timestamp, datetime)):
        return v.strftime("%Y-%m-%d")
    if isinstance(v, date):
        return v.isoformat()
    if hasattr(v, "item"):
        return v.item()
    return v


def _filtrar(df, territorio, sub_rsi, cidade, segmento):
    if territorio:
        df = df[df["TERRITORIO_RSI"] == territorio]
    if sub_rsi:
        df = df[df["SUB_RSI"] == sub_rsi]
    if cidade:
        df = df[df["CIDADE"] == cidade]
    if segmento:
        df = df[df["SEGMENTO_PORTE"] == segmento]
    return df


def _chips(r) -> list:
    c = []
    if r["QTD_LIG_TECNICO"]: c.append(["t", f"{r['QTD_LIG_TECNICO']}× TÉCNICO"])
    if r["QTD_LIG_FINANCEIRO"]: c.append(["f", f"{r['QTD_LIG_FINANCEIRO']}× FINANC."])
    if r["QTD_LIG_RETENCAO"]: c.append(["k", f"{r['QTD_LIG_RETENCAO']}× RETENÇÃO"])
    if r["QTD_VT_CANCELADAS_30D"]: c.append(["v", "VT CANCELADA"])
    elif r["QTD_VT_EXECUTADAS_30D"]: c.append(["v", "VT EXECUTADA"])
    elif r["FL_VT_AGENDADA_RANGE"]: c.append(["v", "VT AGENDADA"])
    if r["FL_REINCIDENCIA_RANGE"]: c.append(["r", "REINCIDÊNCIA"])
    return c


# ---------------- endpoints ----------------
@app.get("/api/health")
def health():
    return {"status": "ok", "base": data_loader.info()}


@app.post("/api/recarregar")
def recarregar():
    data_loader.carregar(forcar=True)
    return {"status": "ok", "base": data_loader.info()}


@app.get("/api/filtros")
def filtros():
    df = data_loader.carregar()
    ordenar = lambda col: sorted(df[col].dropna().unique().tolist())
    return {
        "territorios": ordenar("TERRITORIO_RSI"),
        "sub_rsi": ordenar("SUB_RSI"),
        "cidades": ordenar("CIDADE"),
        "segmentos": ordenar("SEGMENTO_PORTE"),
        "prioridades": ["P0", "P1", "P2"],
    }


@app.get("/api/kpis")
def kpis(territorio: Optional[str] = None, sub_rsi: Optional[str] = None,
         cidade: Optional[str] = None, segmento: Optional[str] = None):
    df = _filtrar(data_loader.carregar(), territorio, sub_rsi, cidade, segmento)
    fila = df[df["NA_FILA"]]
    por_p = fila["PRIORIDADE"].value_counts().to_dict()

    chaves = set(df["CHV_CTR_IBGE"])
    trat = [t for t in tratativas_db.listar() if t["chv_ctr_ibge"] in chaves]
    hoje = date.today().isoformat()
    semana = (date.today() - timedelta(days=6)).isoformat()
    trat_semana = [t for t in trat if t["registrado_em"][:10] >= semana]
    efetivo = [t for t in trat if t["resultado"] in CONTATO_EFETIVO]
    s1 = [t["sentimento_inicio"] for t in trat if t["sentimento_inicio"]]
    s2 = [t["sentimento_fim"] for t in trat if t["sentimento_fim"]]
    retornos_hoje = [t for t in trat if t["data_retorno"] == hoje]

    return {
        "base_total": int(len(df)),
        "fila_total": int(len(fila)),
        "fila_p0": int(por_p.get("P0", 0)), "fila_p1": int(por_p.get("P1", 0)), "fila_p2": int(por_p.get("P2", 0)),
        "tratativas_total": len(trat),
        "tratativas_semana": len(trat_semana),
        "contato_efetivo": len(efetivo),
        "retornos_hoje": len(retornos_hoje),
        "sentimento_inicio_medio": round(sum(s1) / len(s1), 1) if s1 else None,
        "sentimento_fim_medio": round(sum(s2) / len(s2), 1) if s2 else None,
        "churn_30d": int(df["FL_CHURN_30D"].sum()),
        "pct_churn_30d": round(float(df["FL_CHURN_30D"].mean()) * 100, 2) if len(df) else None,
    }


@app.get("/api/fila")
def fila(prioridade: Optional[str] = Query(None, pattern="^(P0|P1|P2)$"), busca: Optional[str] = None,
         territorio: Optional[str] = None, sub_rsi: Optional[str] = None, cidade: Optional[str] = None,
         segmento: Optional[str] = None, limite: int = Query(200, ge=1, le=2000)):
    df = _filtrar(data_loader.carregar(), territorio, sub_rsi, cidade, segmento)
    df = df[df["NA_FILA"]]
    if prioridade:
        df = df[df["PRIORIDADE"] == prioridade]
    if busca:
        b = busca.strip().upper()
        df = df[df["CHV_CTR_IBGE"].str.contains(b, regex=False) | df["CIDADE"].str.contains(b, regex=False)]
    total = int(len(df))
    df = df.sort_values(["SCORE", "DIA_VIDA"], ascending=[False, False]).head(limite)
    tratados = {t["chv_ctr_ibge"] for t in tratativas_db.listar()}
    itens = [{
        "chave": r["CHV_CTR_IBGE"], "chave_mascarada": _mascarar(r["CHV_CTR_IBGE"]),
        "prioridade": r["PRIORIDADE"], "score": int(r["SCORE"]),
        "cidade": r["CIDADE"], "territorio": r["TERRITORIO_RSI"], "sub_rsi": r["SUB_RSI"],
        "data_d0": r["DATA_D0"].isoformat(), "dia_vida": int(r["DIA_VIDA"]),
        "chips": _chips(r), "jornada": r["JORNADA_30D"], "tratado": r["CHV_CTR_IBGE"] in tratados,
    } for r in df.to_dict("records")]
    return {"total": total, "exibidos": len(itens), "itens": itens}


@app.get("/api/clientes/{chave}")
def cliente(chave: str):
    df = data_loader.carregar()
    linhas = df[df["CHV_CTR_IBGE"] == chave]
    if linhas.empty:
        raise HTTPException(404, f"Chave {chave} não encontrada na base.")
    r = {k: _limpo(v) for k, v in linhas.iloc[0].to_dict().items()}

    # Eventos com dia conhecido na base (a base não tem data de cada ligação/visita)
    eventos = []
    if r["TEMPO_NASCIMENTO_LIGACAO"] is not None:
        eventos.append({"dia": int(r["TEMPO_NASCIMENTO_LIGACAO"]), "lane": "lig", "tipo": "lig",
                        "texto": f"D{int(r['TEMPO_NASCIMENTO_LIGACAO'])} · 1ª ligação · {r['MOTIVO_PRIMEIRA_LIGACAO'] or '-'}"})
    if r["TEMPO_NASCIMENTO_VT"] is not None:
        eventos.append({"dia": int(r["TEMPO_NASCIMENTO_VT"]), "lane": "vt", "tipo": "vt",
                        "texto": f"D{int(r['TEMPO_NASCIMENTO_VT'])} · 1ª VT · origem {r['ORIGEM_VT'] or '-'}"})
    if r["DIAS_ATE_CHURN"] is not None:
        eventos.append({"dia": int(r["DIAS_ATE_CHURN"]), "lane": "desfecho", "tipo": "churn",
                        "texto": f"D{int(r['DIAS_ATE_CHURN'])} · churn · {r['MOTIVO_CHURN'] or '-'}"})

    ligacoes = [{"motivo": m, "qtd": int(r[c]), "tipo": t} for m, c, t in [
        ("Técnico", "QTD_LIG_TECNICO", "t"), ("Financeiro", "QTD_LIG_FINANCEIRO", "f"),
        ("Retenção", "QTD_LIG_RETENCAO", "k"), ("Base", "QTD_LIG_BASE", "o"), ("Outros", "QTD_LIG_OUTROS", "o")]]

    return {
        "chave": chave, "chave_mascarada": _mascarar(chave),
        "prioridade": r["PRIORIDADE"], "score": r["SCORE"], "dia_vida": r["DIA_VIDA"],
        "dor": regras.resumo_dor(r), "chips": _chips(linhas.iloc[0]),
        "eventos": eventos, "ligacoes": ligacoes,
        "tratativas": tratativas_db.listar(chave),
        "registro": r,  # todos os campos originais da linha
    }


class TratativaIn(BaseModel):
    nome_cliente: Optional[str] = None
    chave: str
    resultado: str
    agente: Optional[str] = None
    sentimento_inicio: Optional[int] = Field(None, ge=1, le=5)
    sentimento_fim: Optional[int] = Field(None, ge=1, le=5)
    causas: List[str] = []
    acoes: List[str] = []
    compromisso: Optional[str] = None
    data_retorno: Optional[str] = None
    observacao: Optional[str] = None


@app.post("/api/tratativas", status_code=201)
def criar_tratativa(t: TratativaIn):
    if t.resultado not in RESULTADOS:
        raise HTTPException(422, f"Resultado inválido. Use: {', '.join(RESULTADOS)}")
    if not (data_loader.carregar()["CHV_CTR_IBGE"] == t.chave).any():
        raise HTTPException(404, "Chave não encontrada na base.")
    return tratativas_db.inserir(t.model_dump() if hasattr(t, "model_dump") else t.dict())


@app.get("/api/tratativas")
def listar_tratativas(chave: Optional[str] = None):
    return tratativas_db.listar(chave)


class AnexoIn(BaseModel):
    nome: str
    tipo: Optional[str] = None
    conteudo_base64: str
    enviado_por: Optional[str] = None

@app.post("/api/casos/{caso_id}/anexos", status_code=201)
def enviar_anexo(caso_id:int, a:AnexoIn):
    if not casos_db.obter(caso_id): raise HTTPException(404,"Caso nao encontrado.")
    conteudo=a.conteudo_base64.split(",",1)[-1]
    try: dados=base64.b64decode(conteudo,validate=True)
    except Exception: raise HTTPException(422,"Arquivo invalido.")
    if len(dados)>10*1024*1024: raise HTTPException(413,"O anexo deve ter no maximo 10 MB.")
    nome=Path(a.nome).name
    seguro=re.sub(r"[^A-Za-z0-9._-]","_",nome)
    pasta=config.DATA_DIR/"anexos"/str(caso_id); pasta.mkdir(parents=True,exist_ok=True)
    salvo=f"{datetime.now().strftime('%Y%m%d%H%M%S%f')}_{seguro}"
    (pasta/salvo).write_bytes(dados)
    return casos_db.registrar_anexo(caso_id,nome,salvo,a.tipo,len(dados),a.enviado_por)

@app.get("/api/casos/{caso_id}/anexos/{anexo_id}")
def baixar_anexo(caso_id:int,anexo_id:int):
    from fastapi.responses import FileResponse
    a=casos_db.obter_anexo(anexo_id)
    if not a or a["caso_id"]!=caso_id: raise HTTPException(404,"Anexo nao encontrado.")
    caminho=config.DATA_DIR/"anexos"/str(caso_id)/a["nome_arquivo"]
    return FileResponse(caminho,media_type=a.get("tipo") or "application/octet-stream",filename=a["nome_original"])


STATUS_CASO=["NOVO","EM TRATATIVA","ESCALADO","AGUARDANDO AREA","AGUARDANDO CLIENTE","RETORNO RECEBIDO","VALIDACAO COM CLIENTE","RESOLVIDO","ENCERRADO","REABERTO","CANCELADO"]
class CasoIn(BaseModel):
    chave:str; titulo:str; descricao:Optional[str]=None; prioridade:str="P2"; responsavel:Optional[str]=None; area_escalada:Optional[str]=None; prazo:Optional[str]=None; proxima_acao:Optional[str]=None; data_proxima_acao:Optional[str]=None; autor:Optional[str]=None
class CasoAtualizacaoIn(BaseModel):
    status:str; comentario:str; nome_cliente:Optional[str]=None; prioridade:Optional[str]=None; responsavel:Optional[str]=None; area_escalada:Optional[str]=None; prazo:Optional[str]=None; proxima_acao:Optional[str]=None; data_proxima_acao:Optional[str]=None; autor:Optional[str]=None
@app.post("/api/casos",status_code=201)
def abrir_caso(c:CasoIn):
    df=data_loader.carregar(); linha=df.loc[df["CHV_CTR_IBGE"]==c.chave]
    if linha.empty: raise HTTPException(404,"Chave nao encontrada na base.")
    d=c.model_dump() if hasattr(c,"model_dump") else c.dict(); d["contrato"]=linha.iloc[0]["CONTRATO"]
    return casos_db.abrir(d)
@app.get("/api/casos")
def listar_casos(status:Optional[str]=None,busca:Optional[str]=None): return casos_db.listar(status,busca)
@app.get("/api/casos/{caso_id}")
def obter_caso(caso_id:int):
    c=casos_db.obter(caso_id)
    if not c: raise HTTPException(404,"Caso nao encontrado.")
    return c
@app.post("/api/casos/{caso_id}/atualizacoes")
def atualizar_caso(caso_id:int,a:CasoAtualizacaoIn):
    if a.status not in STATUS_CASO: raise HTTPException(422,"Status invalido.")
    c=casos_db.atualizar(caso_id,a.model_dump() if hasattr(a,"model_dump") else a.dict())
    if not c: raise HTTPException(404,"Caso nao encontrado.")
    return c


@app.post("/api/tratativas/{tratativa_id}/anexos", status_code=201)
def anexar_tratativa(tratativa_id:int, a:AnexoIn):
    conteudo=a.conteudo_base64.split(",",1)[-1]
    try: dados=base64.b64decode(conteudo,validate=True)
    except Exception: raise HTTPException(422,"Arquivo invalido.")
    if len(dados)>10*1024*1024: raise HTTPException(413,"O anexo deve ter no maximo 10 MB.")
    nome=Path(a.nome).name; seguro=re.sub(r"[^A-Za-z0-9._-]","_",nome)
    pasta=config.DATA_DIR/"anexos_tratativas"/str(tratativa_id); pasta.mkdir(parents=True,exist_ok=True)
    salvo=f"{datetime.now().strftime('%Y%m%d%H%M%S%f')}_{seguro}"; (pasta/salvo).write_bytes(dados)
    return tratativas_db.registrar_anexo(tratativa_id,nome,salvo,a.tipo,len(dados))
