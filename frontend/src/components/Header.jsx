export default function Header({ tema, onTema, health, territorios, territorio, onTerritorio }) {
  const ok = health.data?.status === 'ok'
  return (
    <header>
      <div className="wrap">
        <div className="brand">
          <div className="logo">P&amp;P<b>›</b></div><div className="vsep" />
          <div>
            <h1>BERÇÁRIO <span>ANTICHURN</span> · CENTRAL DE TRATATIVAS</h1>
            <p className="sub">fila priorizada D0 → D30 · atuação online · Suporte Comercial RSI</p>
          </div>
        </div>
        <div className="right">
          <span className="pill" title={health.error?.message || ''}>
            <span className={`led ${ok ? '' : 'off'}`} />
            {health.loading ? 'CONECTANDO…' : ok ? <>BASE <b>{health.data.base.carregado_em}</b></> : <b>API OFFLINE</b>}
          </span>
          {ok && <span className="pill">PERÍODO <b>{health.data.base.periodos.join(', ')}</b> · <b>{health.data.base.linhas.toLocaleString('pt-BR')}</b> linhas</span>}
          <select className="btn" value={territorio} onChange={(e) => onTerritorio(e.target.value)} aria-label="Território">
            <option value="">TODOS OS TERRITÓRIOS</option>
            {territorios.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button type="button" className="btn" onClick={onTema}>◐ TEMA {tema === 'dark' ? 'CLARO' : 'ESCURO'}</button>
        </div>
      </div>
    </header>
  )
}
