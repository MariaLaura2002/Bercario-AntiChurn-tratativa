import { api } from '../services/api.js'
import { useApi } from '../hooks/useApi.js'
import { Carregando, Erro, Vazio } from './Estado.jsx'
import Timeline from './Timeline.jsx'
import GuiaAcolher from './GuiaAcolher.jsx'

const COR = { t: 'var(--cy)', f: 'var(--am)', k: 'var(--vi)', o: 'var(--gr)' }
const br = (d) => (d ? d.split('-').reverse().join('/') : '–')
// CD_OPERADORA vem da tbl_antichurn. Números com casas decimais (ex.: 123.0) viram inteiros.
const operadora = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return null
  const n = Number(v)
  return Number.isFinite(n) && Number.isInteger(n) ? String(n) : String(v).trim()
}
const OPERADORA_STYLE = { display: 'inline-flex', alignItems: 'center', gap: 6, marginRight: 10, padding: '3px 10px', border: '1px solid rgba(63,181,214,.55)', borderRadius: 5, background: 'rgba(63,181,214,.12)', color: 'var(--cy)', font: '800 13px var(--mono)', letterSpacing: '.05em', verticalAlign: 'middle' }
const OPERADORA_VAZIA_STYLE = { ...OPERADORA_STYLE, borderColor: 'var(--line)', background: 'var(--chip)', color: 'var(--mut)', fontWeight: 600 }

export default function Cliente360({ chave, versao }) {
  const { data: c, loading, error, recarregar } = useApi(
    () => (chave ? api.cliente(chave) : Promise.resolve(null)), [chave, versao])

  const titulo = <div className="ch"><span className="t"><em>[02]</em>CLIENTE 360 · JORNADA NO BERÇÁRIO</span><span className="x">contrato · chave CTR+IBGE</span></div>
  if (!chave) return <div className="card">{titulo}<Vazio texto="Selecione um cliente na fila." /></div>
  if (error) return <div className="card">{titulo}<Erro erro={error} onTentar={recarregar} /></div>
  if (loading && !c) return <div className="card">{titulo}<Carregando /></div>
  if (!c) return null
  const r = c.registro
  const cdOperadora = operadora(r.CD_OPERADORA)

  return (
    <div className="card">
      {titulo}
      <div className="hero">
        <div><h2>
            {cdOperadora
              ? <span style={OPERADORA_STYLE} title="Código da operadora (CD_OPERADORA)">OPERADORA {cdOperadora}</span>
              : <span style={OPERADORA_VAZIA_STYLE} title="CD_OPERADORA vazio na base">OPERADORA NÃO INFORMADA</span>}
            Contrato {c.contrato || r.CONTRATO || '–'}
          </h2>
            <div className="meta mono">Chave {c.chave_mascarada}</div>
          <div className="meta">{r.CIDADE} · {r.TERRITORIO_RSI} · SUB {r.SUB_RSI} · {r.SEGMENTO_PORTE} · D0 {br(r.DATA_D0)} · corte {br(r.DATA_CORTE_30D)} · <b style={{ color: 'var(--tx)' }}>dia de vida D+{c.dia_vida} de 30</b></div>
          <div className="chips">{c.chips.map((x) => <span key={x[1]} className={`c ${x[0]}`}>{x[1]}</span>)}
            <span className="c">{r.JORNADA_30D}</span><span className="c">{r.DESFECHO}</span></div>
        </div>
        <div className="score"><div className="n">{c.score}</div><div className="l">SCORE · {c.prioridade}</div></div>
      </div>
      <div className="dor"><div className="ic">!</div><div><b>A DOR DESTE CLIENTE · RESUMO AUTOMÁTICO</b><p>{c.dor}</p></div></div>
      <Timeline eventos={c.eventos} diaVida={c.dia_vida} />
      <div className="two">
        <div className="box"><h4>LIGAÇÕES NA JANELA · MOTIVO</h4>
          <table className="calls"><tbody>
            {c.ligacoes.map((l) => (
              <tr key={l.motivo}><td>{l.qtd}×</td><td><span className="dot" style={{ background: COR[l.tipo] }} />{l.motivo}</td></tr>
            ))}
            <tr><td>{r.QTD_LIGACOES_30D}</td><td><b>Total</b>{r.FL_LIG_GEROU_VT ? ' · ligação gerou VT' : ''}</td></tr>
          </tbody></table>
        </div>
        <div className="box"><h4>VISITAS E OS · JANELA</h4>
          <table className="calls"><tbody>
            <tr><td>{r.QTD_VT_AGENDADA_RANGE}</td><td>VT agendada(s)</td></tr>
            <tr><td>{r.QTD_VT_EXECUTADAS_30D}</td><td>VT executada(s)</td></tr>
            <tr><td>{r.QTD_VT_CANCELADAS_30D}</td><td>VT cancelada(s)</td></tr>
            <tr><td>{r.QTD_OS_TT_RANGE}</td><td>OS no range · {r.QTD_S_PADRAO_RANGE} fora do padrão</td></tr>
          </tbody></table>
        </div>
      </div>
      {c.tratativas.length > 0 && (
        <div className="two" style={{ gridTemplateColumns: '1fr' }}>
          <div className="box"><h4>TRATATIVAS ANTERIORES ({c.tratativas.length})</h4>
            <table className="calls"><tbody>
              {c.tratativas.map((t) => (
                <tr key={t.id}><td>{br(t.registrado_em.slice(0, 10)).slice(0, 5)}</td>
                  <td>{t.resultado}{t.sentimento_inicio ? ` · ${t.sentimento_inicio}→${t.sentimento_fim ?? '–'}` : ''}{t.data_retorno ? ` · retorno ${br(t.data_retorno)}` : ''}{t.observacao ? ` · ${t.observacao}` : ''}</td></tr>
              ))}
            </tbody></table>
          </div>
        </div>
      )}
      <GuiaAcolher chave={chave} />
    </div>
  )
}
