import { Fragment, useEffect, useMemo, useState } from 'react'

const fmtData = (v) => {
  if (!v) return '–'
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v)
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('pt-BR', v.length === 10 ? { dateStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' })
}
const lista = (v) => Array.isArray(v) && v.length ? v.join(' · ') : '–'

export default function HistoricoTratativas({ versao, onSelecionarCliente }) {
  const [dados, setDados] = useState([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [resultado, setResultado] = useState('')
  const [aberto, setAberto] = useState(null)

  const carregar = async () => {
    setLoading(true); setErro('')
    try {
      const r = await fetch('/api/tratativas')
      if (!r.ok) throw new Error(`Erro ${r.status} ao consultar o histórico`)
      setDados(await r.json())
    } catch (e) { setErro(e.message) } finally { setLoading(false) }
  }
  useEffect(() => { carregar() }, [versao])

  const resultados = useMemo(() => [...new Set(dados.map((x) => x.resultado).filter(Boolean))].sort(), [dados])
  const filtrados = useMemo(() => {
    const b = busca.trim().toLowerCase()
    return dados.filter((x) => {
      const texto = [x.contrato, x.chv_ctr_ibge, x.agente, x.resultado, x.compromisso, x.observacao].filter(Boolean).join(' ').toLowerCase()
      return (!b || texto.includes(b)) && (!resultado || x.resultado === resultado)
    })
  }, [dados, busca, resultado])

  const exportarCsv = () => {
    if (!filtrados.length) return
    const colunas = [
      ['ID', (x) => x.id], ['Data do registro', (x) => x.registrado_em],
      ['Contrato', (x) => x.contrato], ['CHV_CTR_IBGE', (x) => x.chv_ctr_ibge],
      ['Agente', (x) => x.agente], ['Resultado', (x) => x.resultado],
      ['Sentimento inicial', (x) => x.sentimento_inicio], ['Sentimento final', (x) => x.sentimento_fim],
      ['Causas', (x) => lista(x.causas)], ['Ações', (x) => lista(x.acoes)],
      ['Compromisso', (x) => x.compromisso], ['Data de retorno', (x) => x.data_retorno],
      ['Observação', (x) => x.observacao],
    ]
    const limpar = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`
    const linhas = [colunas.map(([nome]) => limpar(nome)).join(';'), ...filtrados.map((x) => colunas.map(([, obter]) => limpar(obter(x))).join(';'))]
    const blob = new Blob([`\uFEFF${linhas.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const agora = new Date()
    const data = agora.toISOString().slice(0, 10).replaceAll('-', '')
    const hora = agora.toTimeString().slice(0, 8).replaceAll(':', '')
    a.href = url; a.download = `historico_tratativas_${data}_${hora}.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="card hist-card">
      <div className="ch"><span className="t"><em>[05]</em>HISTÓRICO DE TRATATIVAS</span><span className="x">{filtrados.length} de {dados.length} registros · SQLite</span></div>
      <div className="hist-tools">
        <input className="search" placeholder="buscar contrato, chave, agente ou observação" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className="select" value={resultado} onChange={(e) => setResultado(e.target.value)}>
          <option value="">Todos os resultados</option>
          {resultados.map((x) => <option key={x}>{x}</option>)}
        </select>
        <div className="hist-actions"><button type="button" className="btn" onClick={carregar}>↻ ATUALIZAR</button><button type="button" className="btn red" onClick={exportarCsv} disabled={!filtrados.length}>⇩ EXPORTAR CSV</button></div>
      </div>
      {loading && <div className="hist-state">Carregando histórico…</div>}
      {erro && <div className="hist-state erro">⚠ {erro}</div>}
      {!loading && !erro && !filtrados.length && <div className="hist-state">Nenhuma tratativa localizada.</div>}
      {!loading && !erro && !!filtrados.length && (
        <div className="hist-table-wrap"><table className="hist-table">
          <thead><tr><th>Data/hora</th><th>Contrato</th><th>Resultado</th><th>Agente</th><th>Retorno</th><th></th></tr></thead>
          <tbody>{filtrados.map((x) => (
            <Fragment key={x.id}>
              <tr className={aberto === x.id ? 'open' : ''}>
                <td className="mono">{fmtData(x.registrado_em)}</td>
                <td><button className="hist-link" type="button" onClick={() => onSelecionarCliente?.(x.chv_ctr_ibge)}>{x.contrato || '–'}</button><small>{x.chv_ctr_ibge}</small></td>
                <td><span className="hist-status">{x.resultado}</span></td>
                <td>{x.agente || '–'}</td><td>{fmtData(x.data_retorno)}</td>
                <td><button type="button" className="btn" onClick={() => setAberto(aberto === x.id ? null : x.id)}>{aberto === x.id ? 'FECHAR' : 'DETALHES'}</button></td>
              </tr>
              {aberto === x.id && <tr className="hist-detail-row"><td className="hist-detail" colSpan="6"><div className="hist-detail-grid">
                <div><b>Sentimento</b><span>{x.sentimento_inicio || '–'} → {x.sentimento_fim || '–'}</span></div>
                <div><b>Causas</b><span>{lista(x.causas)}</span></div><div><b>Ações</b><span>{lista(x.acoes)}</span></div>
                <div><b>Compromisso</b><span>{x.compromisso || '–'}</span></div><div className="wide"><b>Observação</b><span>{x.observacao || '–'}</span></div>
              </div></td></tr>}
            </Fragment>
          ))}</tbody>
        </table></div>
      )}
    </section>
  )
}
