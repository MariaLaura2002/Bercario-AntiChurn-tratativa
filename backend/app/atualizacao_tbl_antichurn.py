# %% [markdown]
# # Atualização da tbl_antichurn (fonte única da Central e do Dashboard Berçário)
# Fluxo: arquivos de origem -> DuckDB -> MySQL db_daily_fixa.tbl_antichurn -> backend 8007 -> site
#
# Mudanças em relação à versão anterior:
#   1. O SQL fica escrito uma única vez (antes era repetido duas vezes).
#   2. A consulta "LIMIT 2" foi trocada por uma conferência feita na tabela já criada,
#      evitando recalcular todas as CTEs só para visualizar 2 linhas.
#   3. A carga no MySQL grava primeiro em tbl_antichurn_nova, confere a quantidade
#      e só depois troca pela oficial. O site nunca fica sem base durante a carga.
#   As regras de negócio do SQL NÃO foram alteradas.

# %% Init Notebook
import src.utils as utils                  # configs and functions

import src.models.marts as mql             # marts options
import src.models.sources as soql          # sources options
import src.models.staging.query as qsql    # staging query
import src.models.staging.update as update # staging update
import src.models.staging.create as create # staging create
from src.utils import Paths                # sources de dimensões de 01_fixa
from src.utils import handle_normalize_strings
import duckdb
import pandas as pd
import warnings
import os
from os import getenv
from sqlalchemy import text

pd.set_option('display.max_columns', None)
pd.set_option('display.max_rows', None)
warnings.filterwarnings('ignore')

con = duckdb.connect(utils.DUCKDB_DATABASE)  # type: ignore

entradas = f'{getenv("entradas")}'
tbl_BR = f'{getenv("tbl_BR")}'

at1 = f'{getenv("at1")}'
at5 = f'{getenv("at5")}'
churn = f'{getenv("churn")}'
cr = f'{getenv("cr")}'

# %% SQL da tbl_antichurn (regras inalteradas)
sql_antichurn = f"""
WITH ENT AS (
    SELECT
        CHV_CTR_IBGE::VARCHAR        AS CHV_CTR_IBGE,
        CAST(DATA_D0 AS DATE)         AS DATA_D0,
        CAST(DATA_FIM_JANELA AS DATE) AS DATA_FIM_JANELA,
        * EXCLUDE (CHV_CTR_IBGE, DATA_D0, DATA_FIM_JANELA)
    FROM '{entradas}'
    WHERE LINHA_NEGOCIO <> 'BSOD'
      AND VISAO_ANALISE = 'ASSINATURA'
),

/* ---------- 1. PRECISOU LIGAR? (CR) ---------- */
CR AS (
    SELECT
        E.CHV_CTR_IBGE,
        C.ID_LIG,
        C.DH_LIG,
        C.MOT_LIG,
        C.QT_TEC, C.QT_FIN, C.QT_BASE, C.QT_RET, C.QT_OUT,
        C.FL_GEROU_VT,
        DATE_DIFF('day', E.DATA_D0, CAST(C.DH_LIG AS DATE)) AS DIA_VIDA
    FROM ENT E
    JOIN (
        SELECT
            CHV_CTR_IBGE::VARCHAR     AS CHV_CTR_IBGE,
            ID_LIG,
            CAST(DH_LIG AS TIMESTAMP) AS DH_LIG,
            MOT_LIG,
            QT_TEC, QT_FIN, QT_BASE, QT_RET, QT_OUT,
            FL_GEROU_VT
        FROM '{cr}'
        WHERE CHV_CTR_IBGE::VARCHAR <> '-1'
    ) C
      ON C.CHV_CTR_IBGE = E.CHV_CTR_IBGE
    WHERE C.DH_LIG >= E.DATA_D0
      AND C.DH_LIG <  E.DATA_FIM_JANELA + 1
),
CR_AGG AS (
    SELECT
        CHV_CTR_IBGE,
        COUNT(DISTINCT ID_LIG)    AS QTD_LIGACOES_30D,
        SUM(QT_TEC)               AS QTD_LIG_TEC_30D,
        SUM(QT_FIN)               AS QTD_LIG_FIN_30D,
        SUM(QT_BASE)              AS QTD_LIG_BASE_30D,
        SUM(QT_RET)               AS QTD_LIG_RET_30D,
        SUM(QT_OUT)               AS QTD_LIG_OUT_30D,
        MAX(CASE WHEN FL_GEROU_VT = 1 THEN 1 ELSE 0 END) AS FL_LIG_GEROU_VT_30D,
        MIN(DH_LIG)               AS DH_PRIMEIRA_LIGACAO,
        ARG_MIN(DIA_VIDA, DH_LIG) AS DIA_PRIMEIRA_LIGACAO,
        ARG_MIN(MOT_LIG, DH_LIG)  AS MOTIVO_PRIMEIRA_LIGACAO
    FROM CR
    GROUP BY CHV_CTR_IBGE
),

/* ---------- 2. GEROU VISITA? (AT1/G1) ---------- */
VT AS (
    SELECT DISTINCT
        E.CHV_CTR_IBGE,
        E.DATA_D0,
        V.DT_AGEND,
        V.NM_STATUS_OS,
        V.NM_EMP_EXEC
    FROM ENT E
    JOIN (
        SELECT
            CHV_CTR_IBGE::VARCHAR  AS CHV_CTR_IBGE,
            CAST(DT_AGEND AS DATE) AS DT_AGEND,
            NM_STATUS_OS,
            NM_EMP_EXEC
        FROM '{at1}'
        WHERE DT_AGEND IS NOT NULL
    ) V
      ON V.CHV_CTR_IBGE = E.CHV_CTR_IBGE
    WHERE V.DT_AGEND >= E.DATA_D0
      AND V.DT_AGEND <  E.DATA_FIM_JANELA + 1
),
VT_AGG AS (
    SELECT
        CHV_CTR_IBGE,
        COUNT(*)                                                    AS QTD_VT_AGENDADAS_30D,
        SUM(CASE WHEN NM_STATUS_OS = 'EXECUTADA' THEN 1 ELSE 0 END) AS QTD_VT_EXECUTADAS_30D,
        SUM(CASE WHEN NM_STATUS_OS = 'CANCELADA' THEN 1 ELSE 0 END) AS QTD_VT_CANCELADAS_30D,
        MIN(DT_AGEND)                                               AS DT_PRIMEIRA_VT,
        DATE_DIFF('day', MIN(DATA_D0), MIN(DT_AGEND))               AS DIA_PRIMEIRA_VT
    FROM VT
    GROUP BY CHV_CTR_IBGE
),

/* ---------- 3. HOUVE REINCIDÊNCIA? (AT5) ---------- */
AT5 AS (
    SELECT
        E.CHV_CTR_IBGE,
        A.DT_ABERTURA,
        A.C_PADRAO,
        A.S_PADRAO,
        A.QT_OS_TT,
        ROW_NUMBER() OVER (
            PARTITION BY E.CHV_CTR_IBGE, A.DT_ABERTURA, A.DH_BAIXA
            ORDER BY A.S_PADRAO DESC
        ) AS RN_DEDUP
    FROM ENT E
    JOIN (
        SELECT
            CHV_CTR_IBGE::VARCHAR                      AS CHV_CTR_IBGE,
            CAST(DT_ABERTURA_SOLICITACAO AS TIMESTAMP) AS DT_ABERTURA,
            DH_BAIXA_ORDEM_SERVICO                     AS DH_BAIXA,
            C_PADRAO,
            S_PADRAO,
            QT_OS_TT
        FROM '{at5}'
        WHERE DT_ABERTURA_SOLICITACAO IS NOT NULL
    ) A
      ON A.CHV_CTR_IBGE = E.CHV_CTR_IBGE
    WHERE A.DT_ABERTURA >= E.DATA_D0
      AND A.DT_ABERTURA <  E.DATA_FIM_JANELA + 1
),
AT5_AGG AS (
    SELECT
        CHV_CTR_IBGE,
        SUM(QT_OS_TT)                                    AS QTD_OS_TT_30D,
        SUM(C_PADRAO)                                    AS QTD_C_PADRAO_30D,
        SUM(S_PADRAO)                                    AS QTD_S_PADRAO_30D,
        SUM(S_PADRAO)::DOUBLE / NULLIF(SUM(QT_OS_TT), 0) AS PCT_S_PADRAO_30D,
        MIN(CASE WHEN S_PADRAO = 1 THEN DT_ABERTURA END) AS DT_PRIMEIRA_S_PADRAO
    FROM AT5
    WHERE RN_DEDUP = 1
    GROUP BY CHV_CTR_IBGE
),

/* ---------- 4. VIROU CHURN? ----------
   QTD = -1 → churn | QTD = 1 → reconexão
   Considera movimentos a partir do D0 (sem limite de 30 dias)
--------------------------------------- */
CHURN_BASE AS (
    SELECT
        CAST(TRY_CAST(NUM_CONTRATO AS DOUBLE) AS BIGINT)::VARCHAR
          || CAST(TRY_CAST(COD_IBGE AS DOUBLE) AS BIGINT)::VARCHAR AS CHV_CTR_IBGE,
        CAST(TRY_CAST(DAT_MOVIMENTO AS TIMESTAMP) AS DATE)        AS DATA_MOV,
        CAST(TRY_CAST(QTD AS DOUBLE) AS INTEGER)                  AS QTD,
        MOTIVO_CHURN,
        NM_INDICADOR_NEGOCIO
    FROM '{churn}'
),
CHURN AS (
    SELECT
        E.CHV_CTR_IBGE,
        MAX(CASE WHEN C.QTD = -1 THEN 1 ELSE 0 END)   AS FL_CHURN,
        MIN(CASE WHEN C.QTD = -1 THEN C.DATA_MOV END) AS DATA_CHURN,
        ARG_MIN(C.MOTIVO_CHURN, C.DATA_MOV)         FILTER (WHERE C.QTD = -1) AS MOTIVO_CHURN,
        ARG_MIN(C.NM_INDICADOR_NEGOCIO, C.DATA_MOV) FILTER (WHERE C.QTD = -1) AS TIPO_CHURN,
        MAX(CASE WHEN C.QTD =  1 THEN 1 ELSE 0 END)   AS FL_RECONEXAO,
        MIN(CASE WHEN C.QTD =  1 THEN C.DATA_MOV END) AS DATA_RECONEXAO
    FROM ENT E
    JOIN CHURN_BASE C
      ON C.CHV_CTR_IBGE = E.CHV_CTR_IBGE
    WHERE C.QTD IN (-1, 1)
      AND C.DATA_MOV >= E.DATA_D0
    GROUP BY E.CHV_CTR_IBGE
),

/* ---------- MART: 1 LINHA POR CLIENTE ---------- */
CTE_FINAL AS (
    SELECT
        E.*,

        /* CR */
        CASE WHEN CR.CHV_CTR_IBGE IS NOT NULL THEN 1 ELSE 0 END AS FL_LIGOU_30D,
        COALESCE(CR.QTD_LIGACOES_30D, 0)    AS QTD_LIGACOES_30D,
        COALESCE(CR.QTD_LIG_TEC_30D, 0)     AS QTD_LIG_TEC_30D,
        COALESCE(CR.QTD_LIG_FIN_30D, 0)     AS QTD_LIG_FIN_30D,
        COALESCE(CR.QTD_LIG_BASE_30D, 0)    AS QTD_LIG_BASE_30D,
        COALESCE(CR.QTD_LIG_RET_30D, 0)     AS QTD_LIG_RET_30D,
        COALESCE(CR.QTD_LIG_OUT_30D, 0)     AS QTD_LIG_OUT_30D,
        COALESCE(CR.FL_LIG_GEROU_VT_30D, 0) AS FL_LIG_GEROU_VT_30D,
        CR.DH_PRIMEIRA_LIGACAO,
        CR.DIA_PRIMEIRA_LIGACAO,
        CR.MOTIVO_PRIMEIRA_LIGACAO,

        /* VISITA */
        CASE WHEN VT.CHV_CTR_IBGE IS NOT NULL THEN 1 ELSE 0 END AS FL_VT_AGENDADA_30D,
        COALESCE(VT.QTD_VT_AGENDADAS_30D, 0)  AS QTD_VT_AGENDADAS_30D,
        COALESCE(VT.QTD_VT_EXECUTADAS_30D, 0) AS QTD_VT_EXECUTADAS_30D,
        COALESCE(VT.QTD_VT_CANCELADAS_30D, 0) AS QTD_VT_CANCELADAS_30D,
        VT.DT_PRIMEIRA_VT,
        VT.DIA_PRIMEIRA_VT,

        /* REINCIDÊNCIA */
        COALESCE(AT5.QTD_OS_TT_30D, 0)    AS QTD_OS_TT_30D,
        COALESCE(AT5.QTD_S_PADRAO_30D, 0) AS QTD_S_PADRAO_30D,
        AT5.PCT_S_PADRAO_30D,
        CASE WHEN AT5.QTD_S_PADRAO_30D > 0 THEN 1 ELSE 0 END AS FL_REINCIDENCIA_30D,
        AT5.DT_PRIMEIRA_S_PADRAO,

        /* CHURN */
        COALESCE(CH.FL_CHURN, 0)                   AS FL_CHURN,
        CH.DATA_CHURN,
        CH.MOTIVO_CHURN,
        CH.TIPO_CHURN,
        DATE_DIFF('day', E.DATA_D0, CH.DATA_CHURN) AS DIAS_ATE_CHURN,
        CASE WHEN CH.DATA_CHURN <= E.DATA_FIM_JANELA THEN 1 ELSE 0 END AS FL_CHURN_30D,
        COALESCE(CH.FL_RECONEXAO, 0)               AS FL_RECONEXAO,
        CH.DATA_RECONEXAO

    FROM ENT E
    LEFT JOIN CR_AGG  CR  ON CR.CHV_CTR_IBGE  = E.CHV_CTR_IBGE
    LEFT JOIN VT_AGG  VT  ON VT.CHV_CTR_IBGE  = E.CHV_CTR_IBGE
    LEFT JOIN AT5_AGG AT5 ON AT5.CHV_CTR_IBGE = E.CHV_CTR_IBGE
    LEFT JOIN CHURN   CH  ON CH.CHV_CTR_IBGE  = E.CHV_CTR_IBGE
),

/* ---------- JORNADA COM INTERSECÇÕES ---------- */
CTE_JORNADA AS (
    SELECT
        F.*,

        /* VT considerada: agendada no AT1 ou gerada pela ligação */
        CASE WHEN F.FL_VT_AGENDADA_30D = 1 OR F.FL_LIG_GEROU_VT_30D = 1
             THEN 1 ELSE 0 END AS FL_VT_30D,

        /* Origem da VT */
        CASE
            WHEN F.FL_LIG_GEROU_VT_30D = 1                       THEN 'LIGACAO'
            WHEN F.FL_VT_AGENDADA_30D = 1 AND F.FL_LIGOU_30D = 1 THEN 'NAO VINCULADA A LIGACAO'
            WHEN F.FL_VT_AGENDADA_30D = 1                        THEN 'SEM LIGACAO'
        END AS ORIGEM_VT,

        /* Etapas na ordem: LIGOU | VT | REINCIDENCIA | CHURN */
        COALESCE(
            NULLIF(
                CONCAT_WS(' | ',
                    CASE WHEN F.FL_LIGOU_30D = 1 THEN 'LIGOU' END,
                    CASE
                        WHEN F.FL_LIG_GEROU_VT_30D = 1                       THEN 'LIGACAO GEROU VT'
                        WHEN F.FL_VT_AGENDADA_30D = 1 AND F.FL_LIGOU_30D = 1 THEN 'VT AGENDADA'
                        WHEN F.FL_VT_AGENDADA_30D = 1                        THEN 'VT SEM LIGACAO'
                    END,
                    CASE WHEN F.FL_REINCIDENCIA_30D = 1 THEN 'REINCIDENCIA' END,
                    CASE WHEN F.FL_CHURN_30D        = 1 THEN 'CHURN' END
                ),
            ''),
            'SEM ACIONAMENTO'
        ) AS JORNADA_30D,

        /* Código binário: ligou | vt | reincidência | churn */
        F.FL_LIGOU_30D::VARCHAR
          || CASE WHEN F.FL_VT_AGENDADA_30D = 1 OR F.FL_LIG_GEROU_VT_30D = 1 THEN '1' ELSE '0' END
          || F.FL_REINCIDENCIA_30D::VARCHAR
          || F.FL_CHURN_30D::VARCHAR AS COD_JORNADA,

        /* Intensidade de atrito: 0 a 4 */
        F.FL_LIGOU_30D
          + CASE WHEN F.FL_VT_AGENDADA_30D = 1 OR F.FL_LIG_GEROU_VT_30D = 1 THEN 1 ELSE 0 END
          + F.FL_REINCIDENCIA_30D
          + F.FL_CHURN_30D AS QTD_ETAPAS_30D,

        /* Desfecho após o nascimento */
        CASE
            WHEN F.FL_CHURN_30D = 1 THEN 'CHURN NO D30'
            WHEN F.FL_CHURN     = 1 THEN 'CHURN APOS D30'
            ELSE 'ATIVO'
        END AS DESFECHO
    FROM CTE_FINAL F
),

CTE_SELECT AS (
    SELECT
        a.PERIODO,
        a.INDICADOR_NEGOCIO,
        a.CHV_CTR_IBGE,
        a.DATA_D0,
        a.DATA_FIM_JANELA                AS DATA_CORTE_30D,
        b.DESC_MUN                       AS CIDADE,
        b.DDD_MUN                        AS DDD,
        UPPER(b.TERRITORIO_RSI)          AS TERRITORIO_RSI,
        UPPER(b.SEGMENTO_PORTE)          AS SEGMENTO_PORTE,
        UPPER(b.SUB_RSI)                 AS SUB_RSI,

        /* CR */
        a.FL_LIGOU_30D,
        a.QTD_LIGACOES_30D,
        a.QTD_LIG_TEC_30D                AS QTD_LIG_TECNICO,
        a.QTD_LIG_FIN_30D                AS QTD_LIG_FINANCEIRO,
        a.QTD_LIG_BASE_30D               AS QTD_LIG_BASE,
        a.QTD_LIG_RET_30D                AS QTD_LIG_RETENCAO,
        a.QTD_LIG_OUT_30D                AS QTD_LIG_OUTROS,
        a.FL_LIG_GEROU_VT_30D            AS FL_LIG_GEROU_VT,
        a.DIA_PRIMEIRA_LIGACAO           AS TEMPO_NASCIMENTO_LIGACAO,
        a.MOTIVO_PRIMEIRA_LIGACAO,

        /* VISITA */
        a.FL_VT_30D,
        a.ORIGEM_VT,
        a.FL_VT_AGENDADA_30D             AS FL_VT_AGENDADA_RANGE,
        a.QTD_VT_AGENDADAS_30D           AS QTD_VT_AGENDADA_RANGE,
        a.QTD_VT_EXECUTADAS_30D,
        a.QTD_VT_CANCELADAS_30D,
        a.DIA_PRIMEIRA_VT                AS TEMPO_NASCIMENTO_VT,

        /* REINCIDÊNCIA */
        a.QTD_OS_TT_30D                  AS QTD_OS_TT_RANGE,
        a.QTD_S_PADRAO_30D               AS QTD_S_PADRAO_RANGE,
        a.PCT_S_PADRAO_30D               AS PCT_S_PADRAO_RANGE,
        a.FL_REINCIDENCIA_30D            AS FL_REINCIDENCIA_RANGE,

        /* CHURN */
        a.FL_CHURN,
        a.DATA_CHURN,
        a.MOTIVO_CHURN,
        a.TIPO_CHURN,
        a.DIAS_ATE_CHURN,
        a.FL_CHURN_30D,
        a.FL_RECONEXAO,
        a.DATA_RECONEXAO,

        /* STORYTELLING */
        a.JORNADA_30D,
        a.COD_JORNADA,
        a.QTD_ETAPAS_30D,
        a.DESFECHO,
        a.JORNADA_30D
          || CASE WHEN a.DESFECHO = 'CHURN APOS D30' THEN ' → CHURN APOS D30' ELSE '' END
          AS JORNADA_COMPLETA
    FROM CTE_JORNADA a
    LEFT JOIN '{tbl_BR}' b
      ON b.CD_MUN::VARCHAR = a.COD_IBGE::VARCHAR
)

SELECT * FROM CTE_SELECT
"""

# %% 1) Cria a tbl_antichurn no DuckDB (cálculo executado uma única vez)
con.execute("DROP TABLE IF EXISTS tbl_antichurn")
con.execute(f"CREATE TABLE tbl_antichurn AS {sql_antichurn}")

# %% 2) Conferência rápida antes de publicar (lê a tabela pronta, não recalcula)
conf = con.execute("""
    SELECT
        COUNT(*)                     AS linhas,
        COUNT(DISTINCT CHV_CTR_IBGE) AS clientes,
        MIN(DATA_D0)                 AS d0_min,
        MAX(DATA_D0)                 AS d0_max,
        SUM(FL_LIGOU_30D)            AS ligaram,
        SUM(FL_CHURN)                AS churn
    FROM tbl_antichurn
""").fetch_df()
display(conf)
display(con.execute("FROM tbl_antichurn LIMIT 2").fetch_df())

if int(conf.loc[0, 'linhas']) == 0:
    raise RuntimeError('tbl_antichurn ficou vazia no DuckDB. Carga no MySQL cancelada.')

# Exportações opcionais (descomente se precisar)
# con.execute("FROM tbl_antichurn").fetch_df().to_excel('tbl_antichurn_v1.xlsx', index=False)
# con.execute("FROM tbl_antichurn").fetch_df().to_parquet('tbl_antichurn.parquet', compression='gzip')

# %% 3) Publica no MySQL com troca segura (o site nunca fica sem base)
engine = utils.handle_conect_db('db_daily_fixa')

df_load = con.execute('FROM tbl_antichurn').df()

df_load.to_sql(
    name='tbl_antichurn_nova',
    con=engine,
    index=False,
    if_exists='replace',
    chunksize=100_000
)

with engine.begin() as c:
    qtd = c.execute(text('SELECT COUNT(*) FROM tbl_antichurn_nova')).scalar()
    if qtd != len(df_load):
        raise RuntimeError(
            f'Carga incompleta: {qtd} linhas no MySQL x {len(df_load)} no DuckDB. '
            'A tbl_antichurn oficial foi mantida.'
        )

    existe = c.execute(text(
        "SELECT COUNT(*) FROM information_schema.TABLES "
        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_antichurn'"
    )).scalar()

    c.execute(text('DROP TABLE IF EXISTS tbl_antichurn_anterior'))
    if existe:
        c.execute(text(
            'RENAME TABLE tbl_antichurn TO tbl_antichurn_anterior, '
            'tbl_antichurn_nova TO tbl_antichurn'
        ))
    else:
        c.execute(text('RENAME TABLE tbl_antichurn_nova TO tbl_antichurn'))
    c.execute(text('DROP TABLE IF EXISTS tbl_antichurn_anterior'))

engine.dispose()
print(f'tbl_antichurn publicada no MySQL com {len(df_load):,} linhas.'.replace(',', '.'))

# %% 4) Opcional: libera espaço do arquivo DuckDB
# (se não quiser dropar a tabela, comente as linhas abaixo)
del df_load
con.execute("DROP TABLE IF EXISTS tbl_antichurn")
