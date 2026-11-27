"""Configurações do backend AntiChurn (caminhos, portas, CORS)."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent          # .../backend
DATA_DIR = BASE_DIR / "data"

# Base de origem (pode ser sobrescrita pela variável de ambiente ANTICHURN_XLSX)
XLSX_PATH = Path(os.getenv("ANTICHURN_XLSX", DATA_DIR / "tbl_antichurn.xlsx"))

# Banco local onde as tratativas registradas na Central ficam gravadas (SQLite)
TRATATIVAS_DB = Path(os.getenv("ANTICHURN_DB", DATA_DIR / "tratativas.db"))

# Origens liberadas no CORS (frontend Vite em dev e preview)
CORS_ORIGINS = [
    "http://localhost:5173", "http://127.0.0.1:5173",
    "http://localhost:4173", "http://127.0.0.1:4173",
]

JANELA_DIAS = 30  # berçário D0 -> D30
