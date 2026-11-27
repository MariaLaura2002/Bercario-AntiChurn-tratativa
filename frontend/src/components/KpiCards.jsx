import { api } from '../services/api.js'
import { useApi } from '../hooks/useApi.js'
import { Erro } from './Estado.jsx'

const n = (v) => (v == null ? '–' : Number(v).toLocaleString('pt-BR'))

export default function KpiCards({ filtros, versao }) {
  const { data: k, error, recarregar } = useApi(() => api.kpis(filtros), [filtros.territorio, versao])
  if (error) return <section className="kpis"><div style={{ gridColumn: '1/-1' }}><Erro erro={error} onTentar={recarregar} /></div></section>
  const pctEf = k && k.tratativas_total ? Math.round((k.contato_efetivo / k.tratativas_total) * 100) : 0
  return (
    <section className="kpis">
      <div className="kpi"><div className="k"><i style={{ background: 'var(--red)' }} />Fila priorizada</div>
        <div className="v">{n(k?.fila_total)}<small>clientes</small></div>
        <div className="s">P0 {n(k?.fila_p0)} · P1 {n(k?.fila_p1)} · P2 {n(k?.fila_p2)}</div></div>
      <div className="kpi hot"><div className="k"><i style={{ background: 'var(--ch)' }} />P0 críticos</div>
        <div className="v" style={{ color: 'var(--ch)' }}>{n(k?.fila_p0)}<small>na fila</small></div>
        <div className="s">score provisório · a confirmar</div></div>
      <div className="kpi"><div className="k"><i style={{ background: 'var(--cy)' }} />Contato efetivo</div>
        <div className="v">{n(k?.contato_efetivo)}<small>de {n(k?.tratativas_total)} tratativas</small></div>
        <div className="bar"><i style={{ width: `${pctEf}%` }} /></div></div>
      <div className="kpi"><div className="k"><i style={{ background: 'var(--ok)' }} />Tratativas · 7 dias</div>
        <div className="v">{n(k?.tratativas_semana)}</div>
        <div className="s">{n(k?.retornos_hoje)} retorno(s) agendado(s) para hoje</div></div>
      <div className="kpi"><div className="k"><i style={{ background: 'var(--vi)' }} />Sentimento médio</div>
        <div className="v">{k?.sentimento_inicio_medio == null ? '–' : `${String(k.sentimento_inicio_medio).replace('.', ',')} → ${String(k.sentimento_fim_medio ?? '–').replace('.', ',')}`}</div>
        <div className="s">início → fim da tratativa (1–5)</div></div>
      <div className="kpi"><div className="k"><i style={{ background: 'var(--am)' }} />Churn 30D · base</div>
        <div className="v">{k?.pct_churn_30d == null ? '–' : `${String(k.pct_churn_30d).replace('.', ',')}%`}</div>
        <div className="s">{n(k?.churn_30d)} de {n(k?.base_total)} instalações</div></div>
    </section>
  )
}
