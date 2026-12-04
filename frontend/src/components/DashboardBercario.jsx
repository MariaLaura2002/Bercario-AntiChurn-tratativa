import { useState } from 'react'

export default function DashboardBercario() {
  const [erro, setErro] = useState(false)

  return (
    <section className="dashboard-bercario" aria-label="Dashboard de monitoramento do Berçário AntiChurn">
      <div className="dashboard-bercario-topo">
        <div>
          <span>VISÃO ANALÍTICA</span>
          <h2>Monitor D0 → D30</h2>
          <p>Funil, contact rate, visitas técnicas, churn, jornadas e cidades em alerta.</p>
        </div>
        <a className="btn dashboard-bercario-abrir" href="/bercario_antichurn_v4.html" target="_blank" rel="noreferrer">
          ABRIR EM TELA CHEIA
        </a>
      </div>

      {erro ? (
        <div className="card dashboard-bercario-erro">
          <b>Não foi possível carregar o dashboard.</b>
          <span>Confirme se o arquivo bercario_antichurn_v4.html está dentro da pasta public do frontend.</span>
        </div>
      ) : (
        <div className="dashboard-bercario-frame-wrap">
          <iframe
            className="dashboard-bercario-frame"
            src="/bercario_antichurn_v4.html"
            title="Berçário AntiChurn - Monitor D0 a D30"
            onError={() => setErro(true)}
          />
        </div>
      )}
    </section>
  )
}
