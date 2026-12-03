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
def filtros(territorio: Optional[str] = None):
    df = data_loader.carregar()
    if territorio:
        df = df[df["TERRITORIO_RSI"] == territorio]
    ordenar = lambda col: sorted(df[col].dropna().astype(str).unique().tolist())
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
    fila = df[df["NA_FILA"]].copy()
    chaves = set(df["CHV_CTR_IBGE"].astype(str))
    trat = [t for t in tratativas_db.listar() if str(t["chv_ctr_ibge"]) in chaves]

    # Os cards mostram somente a fila ainda pendente. A tratativa mais recente
    # retira o contrato dos KPIs quando a ação o classifica como TRATADO.
    ultimas_tratativas = {}
    for t in trat:
        chave_t = str(t.get("chv_ctr_ibge") or "")
        atual = ultimas_tratativas.get(chave_t)
        ordem_t = (str(t.get("registrado_em") or ""), int(t.get("id") or 0))
        ordem_atual = (str(atual.get("registrado_em") or ""), int(atual.get("id") or 0)) if atual else ("", 0)
        if chave_t and (atual is None or ordem_t >= ordem_atual):
            ultimas_tratativas[chave_t] = t

    def classificado_como_tratado(chave):
        tratativa = ultimas_tratativas.get(str(chave))
        if not tratativa:
            return False
        # Sem data de retorno, a tratativa está finalizada.
        return not str(tratativa.get("data_retorno") or "").strip()


    fila = fila[~fila["CHV_CTR_IBGE"].astype(str).map(classificado_como_tratado)]
    por_p = fila["PRIORIDADE"].value_counts().to_dict()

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
         segmento: Optional[str] = None, finalizados: bool = False,
         limite: int = Query(200, ge=1, le=2000)):
    df = _filtrar(data_loader.carregar(), territorio, sub_rsi, cidade, segmento)
    df = df[df["NA_FILA"]]
    if prioridade:
        df = df[df["PRIORIDADE"] == prioridade]
    if busca:
        b = busca.strip().upper()
        df = df[df["CHV_CTR_IBGE"].str.contains(b, regex=False) | df["CIDADE"].str.contains(b, regex=False)]

    # Seleciona a ocorrência mais recente de cada cliente.
    ultimas_tratativas = {}
    for t in tratativas_db.listar():
        chave_t = str(t.get("chv_ctr_ibge") or "")
        if not chave_t:
            continue
        atual = ultimas_tratativas.get(chave_t)
        ordem_t = (str(t.get("registrado_em") or ""), int(t.get("id") or 0))
        ordem_atual = (str(atual.get("registrado_em") or ""), int(atual.get("id") or 0)) if atual else ("", 0)
        if atual is None or ordem_t >= ordem_atual:
            ultimas_tratativas[chave_t] = t

    def dados_tratativa(chave):
        tratativa = ultimas_tratativas.get(str(chave))
        if not tratativa:
            return {"tratado": False, "finalizado": False, "acoes_tratativa": [], "sinal_tratativa": None}
        acoes = tratativa.get("acoes") or []
        if isinstance(acoes, str):
            try:
                import json
                acoes = json.loads(acoes)
            except Exception:
                acoes = [acoes]
        acoes = [str(a).strip() for a in acoes if str(a).strip()]
        data_retorno = str(tratativa.get("data_retorno") or "").strip()
        finalizado = not data_retorno
        return {
            "tratado": finalizado,
            "finalizado": finalizado,
            "acoes_tratativa": acoes,
            "sinal_tratativa": "FINALIZADO" if finalizado else " · ".join(acoes) or "RETORNO AGENDADO",
            "data_retorno_tratativa": data_retorno or None,
        }


    # A aba FINALIZADOS contém clientes cuja tratativa mais recente não possui data de retorno.
    # Com data de retorno, o cliente permanece na fila para acompanhamento.
    sinais = {str(chave): dados_tratativa(chave) for chave in df["CHV_CTR_IBGE"].astype(str).tolist()}
    mascara_finalizado = df["CHV_CTR_IBGE"].astype(str).map(lambda chave: sinais[chave]["finalizado"])
    df = df[mascara_finalizado] if finalizados else df[~mascara_finalizado]

    total = int(len(df))
    df = df.sort_values(["SCORE", "DIA_VIDA"], ascending=[False, False]).head(limite)
    itens = []
    for r in df.to_dict("records"):
        chave_r = str(r["CHV_CTR_IBGE"])
        sinal = sinais.get(chave_r, dados_tratativa(chave_r))
        itens.append({
            "chave": chave_r, "chave_mascarada": _mascarar(chave_r),
            "prioridade": r["PRIORIDADE"], "score": int(r["SCORE"]),
            "cidade": r["CIDADE"], "territorio": r["TERRITORIO_RSI"], "sub_rsi": r["SUB_RSI"],
            "data_d0": r["DATA_D0"].isoformat(), "dia_vida": int(r["DIA_VIDA"]),
            "chips": _chips(r), "jornada": r["JORNADA_30D"], **sinal,
        })
    assumidas = {d["chv_ctr_ibge"]: d for d in tratativas_db.listar_demandas_assumidas()}
    for item in itens:
        reserva = assumidas.get(str(item["chave"]))
        item["demanda_assumida"] = bool(reserva)
        item["assumida_por"] = reserva["responsavel"] if reserva else None
        item["assumida_em"] = reserva["assumido_em"] if reserva else None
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


RESPONSAVEIS_DEMANDA = {
    "MARIA LAURA DA SILVA DO PRADO",
    "ROBERTA VIEIRA RUBIN",
    "GABRIELA GARCIA",
}

class AssumirDemandaIn(BaseModel):
    responsavel: str

@app.get("/api/demandas/assumidas")
def listar_demandas_assumidas():
    return tratativas_db.listar_demandas_assumidas()

@app.post("/api/demandas/{chave}/assumir")
def assumir_demanda(chave: str, dados: AssumirDemandaIn):
    responsavel = dados.responsavel.strip().upper()
    if responsavel not in RESPONSAVEIS_DEMANDA:
        raise HTTPException(422, "Responsável inválido.")
    sucesso, reserva = tratativas_db.assumir_demanda(chave, responsavel)
    if not sucesso:
        raise HTTPException(409, f"Demanda já assumida por {reserva['responsavel']} desde {reserva['assumido_em']}.")
    return reserva

@app.delete("/api/demandas/{chave}/assumir")
def liberar_demanda(chave: str, responsavel: str):
    if not tratativas_db.liberar_demanda(chave, responsavel.strip().upper()):
        atual = tratativas_db.obter_demanda_assumida(chave)
        if atual:
            raise HTTPException(409, f"A demanda está assumida por {atual['responsavel']}.")
        raise HTTPException(404, "A demanda não está assumida.")
    return {"ok": True}

class TratativaIn(BaseModel):
    nome_cliente: Optional[str] = None
    responsavel_tratamento: Optional[str] = None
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
    criada = tratativas_db.inserir(t.model_dump() if hasattr(t, "model_dump") else t.dict())
    tratativas_db.liberar_demanda(t.chave, forcar=True)
    return criada


@app.get("/api/tratativas")
def listar_tratativas(chave: Optional[str] = None):
    return tratativas_db.listar(chave)


@app.put("/api/tratativas/{tratativa_id}")
def editar_tratativa(tratativa_id: int, t: TratativaIn):
    dados = t.model_dump() if hasattr(t, "model_dump") else t.dict()
    atualizada = tratativas_db.atualizar(tratativa_id, dados)
    if not atualizada:
        raise HTTPException(404, "Tratativa não encontrada.")
    return atualizada


@app.delete("/api/tratativas/{tratativa_id}")
def excluir_tratativa(tratativa_id: int):
    excluida = tratativas_db.excluir(tratativa_id)
    if not excluida:
        raise HTTPException(404, "Tratativa não encontrada.")

    # Remove também os arquivos de anexos vinculados à tratativa.
    pasta_anexos = config.DATA_DIR / "anexos_tratativas" / str(tratativa_id)
    if pasta_anexos.exists():
        import shutil
        shutil.rmtree(pasta_anexos, ignore_errors=True)

    return {"status": "ok", "id": tratativa_id, "mensagem": "Tratativa excluída com sucesso."}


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
