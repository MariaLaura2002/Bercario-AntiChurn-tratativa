import { useEffect, useState } from 'react'
import { api } from '../services/api.js'
import { useApi } from '../hooks/useApi.js'
import { Carregando, Erro, Vazio } from './Estado.jsx'

const RESPONSAVEIS = ['MARIA LAURA DA SILVA DO PRADO', 'ROBERTA VIEIRA RUBIN', 'GABRIELA GARCIA']

export default function Fila({ territorio, selecionada, onSelecionar, versao, registrarNavegacao, modoFinalizados = false }) {
  const contratoDaChave = (chave) => {
    const valor = String(chave ?? '').trim()
    return valor.length > 7 ? valor.slice(0, -7) : ''
  }
  const [prioridade, setPrioridade] = useState('')
  const [digitado, setDigitado] = useState('')
  const [busca, setBusca] = useState('')
  const [cidade, setCidade] = useState('')
  const finalizados = modoFinalizados
  const [responsavelAtual, setResponsavelAtual] = useState(() => localStorage.getItem('antichurn_responsavel') || '')
  const [atualizacaoReserva, setAtualizacaoReserva] = useState(0)
  const [acaoReserva, setAcaoReserva] = useState('')

  useEffect(() => { const t = setTimeout(() => setBusca(digitado), 350); return () => clearTimeout(t) }, [digitado])

  const { data, loading, error, recarregar } = useApi(
    () => api.fila({ prioridade, busca, territorio, cidade, finalizados, limite: 300 }), [prioridade, busca, territorio, cidade, finalizados, versao, atualizacaoReserva])
  const cidades = useApi(() => api.filtros({ territorio }), [territorio])
  const itensApi = data?.itens || []
  const termoBusca = busca.trim()
  const buscaNumerica = /^\d+$/.test(termoBusca)
  const itens = buscaNumerica
    ? itensApi.filter((x) => {
        const chaveCompleta = String(x.chave ?? '').trim()
        const contratoCalculado = contratoDaChave(chaveCompleta)
        return contratoCalculado === termoBusca || chaveCompleta === termoBusca
      })
    : itensApi

  useEffect(() => { setCidade('') }, [territorio])

  // Seleciona o resultado apenas depois que a nova consulta terminou.
  // Durante a digitação, preserva o cliente atual para o formulário não ser desmontado.
  useEffect(() => {
    if (loading || !data) return

    if (buscaNumerica) {
      const chaveEncontrada = itens[0]?.chave || null
      if (chaveEncontrada !== selecionada) onSelecionar(chaveEncontrada)
    } else if (!selecionada && itens.length) {
      onSelecionar(itens[0].chave)
    }

    registrarNavegacao(() => (atual) => {
      const i = itens.findIndex((x) => x.chave === atual)
      return itens.length ? itens[(i + 1) % itens.length].chave : null
    })
  }, [loading, data, buscaNumerica, termoBusca]) // eslint-disable-line react-hooks/exhaustive-deps

  const trocarResponsavel = (nome) => {
    setResponsavelAtual(nome)
    if (nome) localStorage.setItem('antichurn_responsavel', nome)
    else localStorage.removeItem('antichurn_responsavel')
  }
  const assumir = async (e, x) => {
    e.stopPropagation()
    if (!responsavelAtual) return alert('Selecione seu nome antes de assumir uma demanda.')
    setAcaoReserva(x.chave)
    try {
      await api.assumirDemanda(x.chave, responsavelAtual)
      onSelecionar(x.chave)
      setAtualizacaoReserva((v) => v + 1)
    } catch (erro) { alert(erro.message) } finally { setAcaoReserva('') }
  }
  const liberar = async (e, x) => {
    e.stopPropagation(); setAcaoReserva(x.chave)
    try { await api.liberarDemanda(x.chave, responsavelAtual); if (selecionada === x.chave) onSelecionar(null); setAtualizacaoReserva((v) => v + 1) }
    catch (erro) { alert(erro.message) } finally { setAcaoReserva('') }
  }
  const selecionar = (x) => {
    if (x.demanda_assumida && x.assumida_por !== responsavelAtual) return alert(`Demanda já assumida por ${x.assumida_por}.`)
    onSelecionar(x.chave)
  }


  return (
    <div className="card">
      <div className="ch"><span className="t"><em>[01]</em>FILA PRIORIZADA</span>
        <span className="x">{data ? `${itens.length} de ${(buscaNumerica ? itens.length : data.total).toLocaleString('pt-BR')} · por score` : ''}</span></div>
      <div className="qtools">
        <select className="fila-responsavel" value={responsavelAtual} onChange={(e) => trocarResponsavel(e.target.value)} aria-label="Identificação de quem está operando">
          <option value="">QUEM ESTÁ OPERANDO?</option>
          {RESPONSAVEIS.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
        </select>
        <div className="seg">
          {!modoFinalizados && ['', 'P0', 'P1', 'P2'].map((p) => (
            <button type="button" key={p || 'ALL'} className={prioridade === p ? 'on' : ''} onClick={() => { setPrioridade(p); onSelecionar(null) }}>{p || 'TODOS'}</button>
          ))}
          {modoFinalizados && <span className="finalizados-label">✓ CLIENTES FINALIZADOS</span>}
        </div>
        <select className="fila-cidade" value={cidade} onChange={(e) => { setCidade(e.target.value); onSelecionar(null) }} aria-label="Filtrar a fila por cidade">
          <option value="">TODAS AS CIDADES</option>
          {(cidades.data?.cidades || []).map((nome) => <option key={nome} value={nome}>{nome}</option>)}
        </select>
        <input className="search" placeholder="buscar contrato exato / chave / cidade" value={digitado} onChange={(e) => setDigitado(e.target.value)} />
      </div>
      <div className="q">
        {loading && !data && <Carregando />}
        {error && <Erro erro={error} onTentar={recarregar} />}
        {data && !itens.length && <Vazio texto="Nenhum cliente para este filtro." />}
        {itens.map((x) => (
          <div key={x.chave} className={`qi ${x.chave === selecionada ? 'on' : ''} ${x.demanda_assumida && x.assumida_por !== responsavelAtual ? 'demanda-bloqueada' : ''}`} onClick={() => selecionar(x)}>
            <div className="qr"><span className={`pr ${x.prioridade.toLowerCase()}`}>{x.prioridade}</span>
              <span className="qk">Contrato {contratoDaChave(x.chave) || '–'}</span>
              <span className={x.tratado ? 'sla tratativa-sinal' : 'sla'} title={x.acoes_tratativa?.length ? `Ação tomada: ${x.acoes_tratativa.join(' · ')}` : undefined}>
                {x.finalizado ? '✓ FINALIZADO' : x.tratado ? `✓ ${x.sinal_tratativa || 'TRATADO'}` : `score ${x.score}`}
              </span></div>
            <div className="qm">Chave {x.chave_mascarada} · {x.cidade} · {x.territorio} · D0 {x.data_d0.split('-').reverse().slice(0, 2).join('/')} · <b style={{ color: 'var(--tx)' }}>D+{x.dia_vida}</b></div>
            <div className="chips">{x.chips.map((c) => <span key={c[1]} className={`c ${c[0]}`}>{c[1]}</span>)}</div>
            {!modoFinalizados && <div className="demanda-reserva">
              {!x.demanda_assumida && <button type="button" disabled={acaoReserva === x.chave} onClick={(e) => assumir(e, x)}>ASSUMIR DEMANDA</button>}
              {x.demanda_assumida && x.assumida_por === responsavelAtual && <><span className="minha-demanda">✓ COMIGO</span><button type="button" className="liberar" disabled={acaoReserva === x.chave} onClick={(e) => liberar(e, x)}>LIBERAR</button></>}
              {x.demanda_assumida && x.assumida_por !== responsavelAtual && <span className="outra-demanda">🔒 {x.assumida_por}</span>}
            </div>}
            <div className="life"><i style={{ width: `${(x.dia_vida / 30) * 100}%` }} /></div>
          </div>
        ))}
      </div>
    </div>
  )
}
