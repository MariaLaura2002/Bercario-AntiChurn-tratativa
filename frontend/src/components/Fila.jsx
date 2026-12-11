import { useEffect, useState } from 'react'
import { api } from '../services/api.js'
import { useApi } from '../hooks/useApi.js'
import { Carregando, Erro, Vazio } from './Estado.jsx'

const RESPONSAVEIS = ['MARIA LAURA DA SILVA DO PRADO', 'ROBERTA VIEIRA RUBIN', 'GABRIELA GARCIA']
const CANAIS_REABERTURA = ['WhatsApp', 'Ligação', 'Loja', 'E-mail', 'Outro']
const textoReabertura = (x) => {
  if (!x.reaberturas) return ''
  const dias = x.dias_apos_conclusao
  return `REABERTO · ${x.reaberturas}ª vez${dias !== null && dias !== undefined ? ` · ${dias} dia(s) após conclusão` : ''}`
}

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
  const [reabrindo, setReabrindo] = useState('')
  const [formReab, setFormReab] = useState({ motivo: '', canal: CANAIS_REABERTURA[0] })
  const [salvandoReab, setSalvandoReab] = useState(false)

  useEffect(() => { const t = setTimeout(() => setBusca(digitado), 350); return () => clearTimeout(t) }, [digitado])

  const { data, loading, error, recarregar } = useApi(
    () => api.fila({ prioridade, busca, territorio, cidade, finalizados, limite: 300 }), [prioridade, busca, territorio, cidade, finalizados, versao, atualizacaoReserva])
  const cidades = useApi(() => api.filtros({ territorio }), [territorio])
  // A base possui chaves repetidas (mesmo cliente em mais de uma linha). Chaves repetidas
  // na lista fazem o React reaproveitar cartões antigos e deixá-los na tela após a busca.
  // Mantém apenas a primeira ocorrência de cada chave (a de maior score, pois a API já ordena).
  const itensApi = (() => {
    const vistos = new Set()
    return (data?.itens || []).filter((x) => {
      const k = String(x.chave ?? '')
      if (vistos.has(k)) return false
      vistos.add(k)
      return true
    })
  })()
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
  const abrirReabertura = (e, x) => {
    e.stopPropagation()
    setFormReab({ motivo: '', canal: CANAIS_REABERTURA[0] })
    setReabrindo(reabrindo === x.chave ? '' : x.chave)
  }
  const confirmarReabertura = async (e, x) => {
    e.stopPropagation()
    if (!responsavelAtual) return alert('Selecione seu nome em "QUEM ESTÁ OPERANDO?" antes de reabrir o caso.')
    if (!formReab.motivo.trim()) return alert('Informe o motivo do retorno do cliente.')
    setSalvandoReab(true)
    try {
      const resp = await fetch(`/api/reaberturas/${encodeURIComponent(x.chave)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...formReab, motivo: formReab.motivo.trim(), responsavel: responsavelAtual }),
      })
      if (!resp.ok) {
        let msg = `Erro ${resp.status}`
        try { msg = (await resp.json()).detail || msg } catch { /* mantém a mensagem padrão */ }
        throw new Error(msg)
      }
      setReabrindo('')
      if (selecionada === x.chave) onSelecionar(null)
      setAtualizacaoReserva((v) => v + 1)
      alert('Caso reaberto. O cliente voltou para a fila da Central.')
    } catch (erro) { alert(erro.message) } finally { setSalvandoReab(false) }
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
      {/* key recria a lista a cada nova consulta, sem sobras da lista anterior */}
      <div className="q" key={`${finalizados}|${prioridade}|${cidade}|${territorio}|${termoBusca}`}>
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
            {x.critico_novamente && !modoFinalizados && (
              <div className="crit-novo-selo" title="Cliente já tratado, mas a base mostrou evento novo e ele está crítico">
                ⚠ CRÍTICO NOVAMENTE{x.eventos_novos?.length ? ` · ${x.eventos_novos.join(', ')}` : ''}
              </div>
            )}
            {x.reaberturas > 0 && (!x.finalizado || modoFinalizados) && (
              <div className={`reab-selo ${x.finalizado ? 'antigo' : ''}`} title={x.reaberto_em ? `Último retorno em ${new Date(x.reaberto_em).toLocaleString('pt-BR')}` : undefined}>
                ↺ {x.finalizado ? `JÁ REABERTO ${x.reaberturas}x` : textoReabertura(x)}
              </div>
            )}
            {modoFinalizados && <div className="reab-area" onClick={(e) => e.stopPropagation()}>
              {reabrindo !== x.chave
                ? <button type="button" className="reab-btn" onClick={(e) => abrirReabertura(e, x)}>↺ CLIENTE VOLTOU</button>
                : <div className="reab-form">
                    <span className="reab-titulo">RETORNO APÓS CONCLUSÃO</span>
                    <select value={formReab.canal} onChange={(e) => setFormReab((f) => ({ ...f, canal: e.target.value }))} aria-label="Canal do retorno">
                      {CANAIS_REABERTURA.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input placeholder="Motivo do retorno (ex.: lentidão voltou)" value={formReab.motivo} maxLength={500}
                      onChange={(e) => setFormReab((f) => ({ ...f, motivo: e.target.value }))} />
                    <div className="reab-acoes">
                      <button type="button" className="reab-cancelar" disabled={salvandoReab} onClick={(e) => { e.stopPropagation(); setReabrindo('') }}>CANCELAR</button>
                      <button type="button" className="reab-confirmar" disabled={salvandoReab} onClick={(e) => confirmarReabertura(e, x)}>{salvandoReab ? 'SALVANDO…' : 'REABRIR CASO'}</button>
                    </div>
                  </div>}
            </div>}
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
