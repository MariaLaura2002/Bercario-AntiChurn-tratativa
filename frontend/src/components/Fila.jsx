import { useEffect, useState } from 'react'
import { api } from '../services/api.js'
import { useApi } from '../hooks/useApi.js'
import { Carregando, Erro, Vazio } from './Estado.jsx'

export default function Fila({ territorio, selecionada, onSelecionar, versao, registrarNavegacao }) {
  const [prioridade, setPrioridade] = useState('')
  const [digitado, setDigitado] = useState('')
  const [busca, setBusca] = useState('')

  useEffect(() => { const t = setTimeout(() => setBusca(digitado), 350); return () => clearTimeout(t) }, [digitado])

  const { data, loading, error, recarregar } = useApi(
    () => api.fila({ prioridade, busca, territorio, limite: 300 }), [prioridade, busca, territorio, versao])
  const itens = data?.itens || []

  // seleciona o primeiro automaticamente e expõe "próximo" para o App
  useEffect(() => {
    if (!selecionada && itens.length) onSelecionar(itens[0].chave)
    registrarNavegacao(() => (atual) => {
      const i = itens.findIndex((x) => x.chave === atual)
      return itens.length ? itens[(i + 1) % itens.length].chave : null
    })
  }, [itens]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="card">
      <div className="ch"><span className="t"><em>[01]</em>FILA PRIORIZADA</span>
        <span className="x">{data ? `${itens.length} de ${data.total.toLocaleString('pt-BR')} · por score` : ''}</span></div>
      <div className="qtools">
        <div className="seg">
          {['', 'P0', 'P1', 'P2'].map((p) => (
            <button type="button" key={p || 'ALL'} className={prioridade === p ? 'on' : ''} onClick={() => setPrioridade(p)}>{p || 'TODOS'}</button>
          ))}
        </div>
        <input className="search" placeholder="buscar contrato / chave / cidade" value={digitado} onChange={(e) => setDigitado(e.target.value)} />
      </div>
      <div className="q">
        {loading && !data && <Carregando />}
        {error && <Erro erro={error} onTentar={recarregar} />}
        {data && !itens.length && <Vazio texto="Nenhum cliente para este filtro." />}
        {itens.map((x) => (
          <div key={x.chave} className={`qi ${x.chave === selecionada ? 'on' : ''}`} onClick={() => onSelecionar(x.chave)}>
            <div className="qr"><span className={`pr ${x.prioridade.toLowerCase()}`}>{x.prioridade}</span>
              <span className="qk">Contrato {x.contrato || '–'}</span>
              <span className="sla">{x.tratado ? '✓ tratado' : `score ${x.score}`}</span></div>
            <div className="qm">Chave {x.chave_mascarada} · {x.cidade} · {x.territorio} · D0 {x.data_d0.split('-').reverse().slice(0, 2).join('/')} · <b style={{ color: 'var(--tx)' }}>D+{x.dia_vida}</b></div>
            <div className="chips">{x.chips.map((c) => <span key={c[1]} className={`c ${c[0]}`}>{c[1]}</span>)}</div>
            <div className="life"><i style={{ width: `${(x.dia_vida / 30) * 100}%` }} /></div>
          </div>
        ))}
      </div>
    </div>
  )
}
