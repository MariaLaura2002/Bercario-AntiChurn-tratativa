import { useEffect, useMemo, useState } from 'react'
import { ACOES, CAUSAS, RESULTADOS } from '../constants/acolher.js'

const fmtData = (v) => {
  if (!v) return '–'
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v)
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('pt-BR', v.length === 10 ? { dateStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' })
}
const lista = (v) => Array.isArray(v) && v.length ? v.join(' · ') : '–'
const RESPONSAVEIS = ['MARIA LAURA DA SILVA DO PRADO', 'ROBERTA VIEIRA RUBIN', 'GABRIELA GARCIA']
const contratoDaChave = (chave) => {
  const valor = String(chave ?? '').trim()
  return valor.length > 7 ? valor.slice(0, -7) : '–'
}

export default function HistoricoTratativas({ versao, onSelecionarCliente }) {
  const [dados, setDados] = useState([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [resultado, setResultado] = useState('')
  const [aberto, setAberto] = useState(null)
  const [editando, setEditando] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [excluindoId, setExcluindoId] = useState(null)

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
      const texto = [contratoDaChave(x.chv_ctr_ibge), x.chv_ctr_ibge, x.agente, x.resultado, x.compromisso, x.observacao].filter(Boolean).join(' ').toLowerCase()
      return (!b || texto.includes(b)) && (!resultado || x.resultado === resultado)
    })
  }, [dados, busca, resultado])

  const abrirEdicao = (x) => setEditando({
    ...x,
    responsavel_tratamento: x.responsavel_tratamento || '',
    nome_cliente: x.nome_cliente || '',
    causas: Array.isArray(x.causas) ? x.causas : [],
    acoes: Array.isArray(x.acoes) ? x.acoes : [],
    data_retorno: x.data_retorno || '',
    compromisso: x.compromisso || '',
    observacao: x.observacao || '',
  })
  const alterar = (campo, valor) => setEditando((atual) => ({ ...atual, [campo]: valor }))
  const alternar = (campo, valor) => setEditando((atual) => ({ ...atual, [campo]: atual[campo].includes(valor) ? atual[campo].filter((x) => x !== valor) : [...atual[campo], valor] }))
  const salvarEdicao = async () => {
    if (!editando?.responsavel_tratamento) return alert('Selecione o responsável pelo tratamento.')
    setSalvando(true)
    try {
      const payload = {
        chave: editando.chv_ctr_ibge, nome_cliente: editando.nome_cliente,
        responsavel_tratamento: editando.responsavel_tratamento, resultado: editando.resultado,
        sentimento_inicio: editando.sentimento_inicio || null, sentimento_fim: editando.sentimento_fim || null,
        causas: editando.causas, acoes: editando.acoes, compromisso: editando.compromisso,
        data_retorno: editando.data_retorno || null, observacao: editando.observacao,
      }
      const r = await fetch(`/api/tratativas/${editando.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (!r.ok) throw new Error(`Erro ${r.status} ao editar a tratativa`)
      const atualizada = await r.json()
      setDados((lista) => lista.map((item) => item.id === atualizada.id ? atualizada : item))
      setEditando(null)
    } catch (e) { alert(e.message) } finally { setSalvando(false) }
  }

  const excluirTratativa = async (x) => {
    const contrato = contratoDaChave(x.chv_ctr_ibge)
    const confirmar = window.confirm(`Deseja realmente excluir a tratativa #${x.id} do contrato ${contrato}?\n\nEsta ação não poderá ser desfeita.`)
    if (!confirmar) return
    setExcluindoId(x.id)
    try {
      const r = await fetch(`/api/tratativas/${x.id}`, { method: 'DELETE' })
      if (!r.ok) {
        let mensagem = `Erro ${r.status} ao excluir a tratativa`
        try {
          const detalhe = await r.json()
          if (detalhe?.detail) mensagem = detalhe.detail
        } catch {
          // Mantém a mensagem padrão quando a API não devolver JSON.
        }
        throw new Error(mensagem)
      }
      setDados((lista) => lista.filter((item) => item.id !== x.id))
      setAberto((idAtual) => idAtual === x.id ? null : idAtual)
      if (editando?.id === x.id) setEditando(null)
      alert(`Tratativa #${x.id} excluída com sucesso.`)
    } catch (e) {
      alert(e.message)
    } finally {
      setExcluindoId(null)
    }
  }
  const exportarCsv = () => {
    if (!filtrados.length) return
    const colunas = [
      ['ID', (x) => x.id], ['Data do registro', (x) => x.registrado_em],
      ['Contrato', (x) => contratoDaChave(x.chv_ctr_ibge)], ['CHV_CTR_IBGE', (x) => x.chv_ctr_ibge],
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
        <div className="hist-table-wrap"><div className="hist-demand-grid">
          {filtrados.map((x) => {
            const resultadoTexto = String(x.resultado || '')
            const normalizado = resultadoTexto.toLowerCase()
            const statusClass = normalizado.includes('titular') || normalizado.includes('terceiro') ? 'efetivo' : normalizado.includes('inválido') ? 'invalido' : normalizado.includes('retorno') ? 'retorno' : normalizado.includes('não atendeu') ? 'pendente' : 'neutro'
            return <article className={`hist-demand-card ${statusClass}`} key={x.id}>
              <header className="hist-demand-head"><div className="hist-demand-id"><i aria-hidden="true"/><span>TRATATIVA</span><b>#{x.id}</b></div><span className={`hist-demand-status ${statusClass}`}>{resultadoTexto || 'Sem resultado'}</span></header>
              <div className="hist-demand-body">
                <button className="hist-demand-contract" type="button" onClick={() => onSelecionarCliente?.(x.chv_ctr_ibge)}><span>CONTRATO:</span> {contratoDaChave(x.chv_ctr_ibge)}</button>
                <div className="hist-demand-line"><b>DATA/HORA:</b><span>{fmtData(x.registrado_em)}</span></div>
                <div className="hist-demand-line"><b>AGENTE:</b><span>{x.agente || '–'}</span></div>
                <div className="hist-demand-line"><b>RETORNO:</b><span>{fmtData(x.data_retorno)}</span></div>
                <div className="hist-demand-line hist-demand-key"><b>CHAVE:</b><span>{x.chv_ctr_ibge || '–'}</span></div>
              </div>
              <footer className="hist-demand-foot"><span><i aria-hidden="true"/> {resultadoTexto || 'Sem resultado'}</span><div className="hist-demand-actions"><button type="button" className="hist-demand-detail edit" onClick={() => abrirEdicao(x)} disabled={excluindoId === x.id}>EDITAR</button><button type="button" className="hist-demand-detail" onClick={() => setAberto(aberto === x.id ? null : x.id)} disabled={excluindoId === x.id}>{aberto === x.id ? 'FECHAR' : 'DETALHES'}</button><button type="button" className="hist-demand-detail delete" onClick={() => excluirTratativa(x)} disabled={excluindoId !== null}>{excluindoId === x.id ? 'EXCLUINDO...' : 'EXCLUIR'}</button></div></footer>
              {aberto === x.id && <div className="hist-demand-expanded"><div><b>Sentimento</b><span>{x.sentimento_inicio || '–'} → {x.sentimento_fim || '–'}</span></div><div><b>Causas</b><span>{lista(x.causas)}</span></div><div><b>Ações</b><span>{lista(x.acoes)}</span></div><div><b>Compromisso</b><span>{x.compromisso || '–'}</span></div><div className="wide"><b>Observação</b><span>{x.observacao || '–'}</span></div></div>}
            </article>
          })}
        </div></div>
      )}
      {editando && <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setEditando(null)}><div className="modal hist-edit-modal">
        <div className="modal-head"><b>EDITAR TRATATIVA · Contrato {contratoDaChave(editando.chv_ctr_ibge)}</b><button type="button" className="btn" onClick={() => setEditando(null)}>FECHAR</button></div>
        <div className="hist-edit-grid">
          <label><span>Responsável pelo tratamento</span><select value={editando.responsavel_tratamento} onChange={(e) => alterar('responsavel_tratamento', e.target.value)}><option value="">SELECIONE</option>{RESPONSAVEIS.map((n) => <option key={n}>{n}</option>)}</select></label>
          <label><span>Cliente contatado</span><input value={editando.nome_cliente} onChange={(e) => alterar('nome_cliente', e.target.value)} /></label>
          <label><span>Resultado</span><select value={editando.resultado} onChange={(e) => alterar('resultado', e.target.value)}>{RESULTADOS.map((n) => <option key={n}>{n}</option>)}</select></label>
          <label><span>Data de retorno</span><input type="date" value={editando.data_retorno} onChange={(e) => alterar('data_retorno', e.target.value)} /></label>
          <label><span>Sentimento inicial</span><select value={editando.sentimento_inicio || ''} onChange={(e) => alterar('sentimento_inicio', e.target.value ? Number(e.target.value) : null)}><option value="">–</option>{[1,2,3,4,5].map((n) => <option key={n}>{n}</option>)}</select></label>
          <label><span>Sentimento final</span><select value={editando.sentimento_fim || ''} onChange={(e) => alterar('sentimento_fim', e.target.value ? Number(e.target.value) : null)}><option value="">–</option>{[1,2,3,4,5].map((n) => <option key={n}>{n}</option>)}</select></label>
          <fieldset><legend>Causas</legend>{CAUSAS.map((n) => <label className="hist-check" key={n}><input type="checkbox" checked={editando.causas.includes(n)} onChange={() => alternar('causas', n)} />{n}</label>)}</fieldset>
          <fieldset><legend>Ações tomadas</legend>{ACOES.map((n) => <label className="hist-check" key={n}><input type="checkbox" checked={editando.acoes.includes(n)} onChange={() => alternar('acoes', n)} />{n}</label>)}</fieldset>
          <label className="wide"><span>Compromisso</span><textarea rows="2" value={editando.compromisso} onChange={(e) => alterar('compromisso', e.target.value)} /></label>
          <label className="wide"><span>Observação</span><textarea rows="3" value={editando.observacao} onChange={(e) => alterar('observacao', e.target.value)} /></label>
        </div>
        <div className="modal-actions"><button type="button" className="btn" onClick={() => setEditando(null)}>CANCELAR</button><button type="button" className="btn red" disabled={salvando} onClick={salvarEdicao}>{salvando ? 'SALVANDO...' : 'SALVAR ALTERAÇÕES'}</button></div>
      </div></div>}
    </section>
  )
}
