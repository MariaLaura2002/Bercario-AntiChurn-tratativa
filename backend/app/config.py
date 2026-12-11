"""Configurações do backend AntiChurn (fonte de dados, portas, CORS)."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent          # .../backend
DATA_DIR = BASE_DIR / "data"

# ---------------------------------------------------------------------------
# FONTE ÚNICA DA BASE
# "mysql" (padrão): lê db_daily_fixa.tbl_antichurn, gravada pelo notebook.
# "excel": modo de contingência, lê o arquivo XLSX_PATH como antes.
# ---------------------------------------------------------------------------
FONTE_BASE = os.getenv("ANTICHURN_FONTE", "mysql").strip().lower()
TABELA_BASE = os.getenv("ANTICHURN_TABELA", "tbl_antichurn")

# Intervalo (segundos) para verificar se o notebook publicou uma nova carga.
INTERVALO_VERIFICACAO_SEG = int(os.getenv("ANTICHURN_VERIFICAR_SEG", "60"))

# Base de contingência (usada somente quando ANTICHURN_FONTE=excel)
XLSX_PATH = Path(os.getenv("ANTICHURN_XLSX", DATA_DIR / "tbl_antichurn.xlsx"))

# Banco local legado (mantido por compatibilidade)
TRATATIVAS_DB = Path(os.getenv("ANTICHURN_DB", DATA_DIR / "tratativas.db"))

# ---------------------------------------------------------------------------
# Dashboard Berçário: início de cobertura das fontes externas.
# Essas datas não existem na tbl_antichurn; foram mantidas iguais às do
# dashboard original (CR a partir de 03/01/2026 e AT5 a partir de 09/03/2026).
# ---------------------------------------------------------------------------
CR_INICIO = os.getenv("ANTICHURN_CR_INICIO", "2026-01-03")
REINC_INICIO = os.getenv("ANTICHURN_REINC_INICIO", "2026-03-09")

# Origens liberadas no CORS (frontend Vite local e pela rede)
CORS_ORIGINS = [
    "http://localhost:5176", "http://127.0.0.1:5176", "http://192.168.1.8:5176",
    "http://localhost:4173", "http://127.0.0.1:4173", "http://192.168.1.8:4173",
]
# Libera também qualquer IP de rede interna nas portas do frontend
CORS_ORIGIN_REGEX = r"^http://(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$"

JANELA_DIAS = 30  # berçário D0 -> D30
