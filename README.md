# Berçário AntiChurn · Central de Tratativas

React (Vite) + API Python (FastAPI/Uvicorn). Fonte: `backend/data/tbl_antichurn.xlsx`.

```
AntiChurn/
├── iniciar_tudo.ps1            # abre API + React em 2 janelas
├── scripts/instalar.ps1        # instalação inicial (venv + npm install)
├── backend/
│   ├── iniciar_api.ps1
│   ├── requirements.txt
│   ├── data/
│   │   ├── tbl_antichurn.xlsx  # base (substitua para atualizar)
│   │   └── tratativas.db       # criado sozinho: tratativas registradas (SQLite)
│   └── app/
│       ├── main.py             # endpoints da API
│       ├── config.py           # caminhos, CORS
│       ├── data_loader.py      # lê o Excel 1x e guarda em memória
│       ├── regras.py           # score / prioridade / fila / resumo da dor  (PROVISÓRIO)
│       └── tratativas_db.py    # gravação das tratativas
└── frontend/
    ├── iniciar_front.ps1
    ├── package.json · vite.config.js · index.html · .env.example
    └── src/
        ├── main.jsx · App.jsx · styles.css
        ├── services/api.js     # ÚNICO lugar com URLs da API
        ├── hooks/useApi.js     # loading / erro
        ├── constants/acolher.js
        └── components/         # Header, KpiCards, Fila, Cliente360, Timeline,
                                # GuiaAcolher, RegistroTratativa, Estado, Toast
```

## 1ª vez
```powershell
cd C:\caminho\AntiChurn
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned   # só se o PowerShell bloquear scripts
.\scripts\instalar.ps1
```

## PowerShell 1 — API
```powershell
cd C:\caminho\AntiChurn\backend
.\.venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
- OK quando aparecer `Application startup complete.` (leva ~10–20 s, lendo o Excel).
- Testar: http://127.0.0.1:8000/api/health · documentação: http://127.0.0.1:8000/docs
- Encerrar: `Ctrl + C`. Reiniciar: seta ↑ + Enter. Com `--reload`, salvar um `.py` reinicia sozinho.
- Erro: o traceback aparece nesta janela. `Address already in use` = porta 8000 ocupada
  (`Get-NetTCPConnection -LocalPort 8000` para ver quem usa).

## PowerShell 2 — React
```powershell
cd C:\caminho\AntiChurn\frontend
npm install      # só na 1ª vez ou quando mudar package.json
npm run dev
```
Abrir http://localhost:5173

## Juntos
```powershell
.\iniciar_tudo.ps1
```

## Endpoints
| Método | Rota | Uso no React |
|---|---|---|
| GET | /api/health | Header (status da base) |
| POST | /api/recarregar | recarrega o Excel sem reiniciar |
| GET | /api/filtros | Header (territórios) |
| GET | /api/kpis?territorio=&sub_rsi=&cidade=&segmento= | KpiCards |
| GET | /api/fila?prioridade=&busca=&territorio=&limite= | Fila |
| GET | /api/clientes/{chave} | Cliente360 |
| POST | /api/tratativas | RegistroTratativa |
| GET | /api/tratativas?chave= | histórico |

## Atualizar a base
Substitua `backend/data/tbl_antichurn.xlsx` (mesmo nome e colunas). A API percebe o arquivo novo
na próxima chamada, ou force com `Invoke-RestMethod -Method Post http://127.0.0.1:8000/api/recarregar`.

## ⚠ A CONFIRMAR
- **Score, P0/P1/P2 e entrada na fila não existem na base** — regra provisória em `backend/app/regras.py`.
  Fila = `FL_CHURN = 0` e score ≥ 1.
- **SLA (24/48/72h)** da proposta não foi implementado: a base não tem data de entrada na fila.
- A base só tem o **dia do 1º evento** (1ª ligação, 1ª VT, churn); os demais são contagens.
- `CHV_CTR_IBGE` tem chaves repetidas (27.336 linhas / 27.305 chaves); o detalhe usa a 1ª linha.
- Dia de vida = hoje − `DATA_D0`, limitado a 0–30.
