import { useEffect, useMemo, useState } from 'react'

const RESPONSAVEIS = ['MARIA LAURA DA SILVA DO PRADO', 'ROBERTA VIEIRA RUBIN', 'GABRIELA GARCIA']
const ORDEM = ['FINALIZADO', 'FINALIZADO (N ATENDEU)', 'PENDENTE (EM TRATAMENTO)', 'EM TENTATIVA DE CONTATO']
const COR = { 'FINALIZADO': 'ok', 'FINALIZADO (N ATENDEU)': 'mut', 'PENDENTE (EM TRATAMENTO)': 'am', 'EM TENTATIVA DE CONTATO': 'cy' }

// ------------------------------------------------------------------ utilidades
const iso = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10) }
const somaDias = (dataIso, n) => { const d = new Date(`${dataIso}T12:00:00`); d.setDate(d.getDate() + n); return iso(d) }
const segunda = (dataIso) => { const d = new Date(`${dataIso}T12:00:00`); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d) }
const br = (v) => v ? new Date(`${String(v).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '–'
const brCurta = (v) => v ? new Date(`${String(v).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '–'
const brHora = (v) => { if (!v) return '–'; const d = new Date(v); return Number.isNaN(d.getTime()) ? v : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }
const dois = (n) => String(n).padStart(2, '0')
const primeiroNome = (n) => (n || '').split(' ')[0] || 'SEM RESPONSÁVEL'
const frase = (t) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); if (!s) return ''; const x = s[0].toUpperCase() + s.slice(1); return /[.!?]$/.test(x) ? x : `${x}.` }
const juntar = (l, conj = 'e') => { const a = l.filter(Boolean); return a.length <= 1 ? (a[0] || '') : `${a.slice(0, -1).join(', ')} ${conj} ${a[a.length - 1]}` }
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const csvCel = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
const saudacao = () => { const h = new Date().getHours(); return h < 12 ? 'bom dia' : h < 18 ? 'boa tarde' : 'boa noite' }

function identificacao(c) {
  return [`Contrato ${c.contrato}`, c.cliente ? `cliente ${c.cliente}` : null, c.cidade, c.dia_vida !== null && c.dia_vida !== undefined ? `D+${c.dia_vida}` : null]
    .filter(Boolean).join(' · ')
}
function dor(c) {
  return [c.categorias?.join(' + '), c.causas?.join(', ')].filter(Boolean).join(' · ')
}
function proximoPasso(c) {
  return [c.compromisso ? frase(c.compromisso) : '', c.data_retorno ? `Retorno previsto para ${br(c.data_retorno)}.` : ''].filter(Boolean).join(' ')
}
function textoReabertura(c) {
  const r = c.reaberturas?.[c.reaberturas.length - 1]
  if (!r) return ''
  return `Posteriormente, o cliente voltou a chamar em ${brCurta(r.em)}${r.canal ? ` (${r.canal})` : ''}, depois do caso encerrado${r.motivo ? `: ${String(r.motivo).trim().replace(/\.$/, '').replace(/^./, (x) => x.toLowerCase())}` : ''}.`
}

// Monta o relato do caso: observações em ordem + ação + reabertura + complemento manual
function relatoCaso(c, complemento) {
  const partes = (c.relato || []).map((r) => r.texto)
  if (!partes.length) partes.push('[Sem observação registrada na tratativa.]')
  if (c.voltou_apos_conclusao) partes.push(textoReabertura(c))
  if (complemento?.trim()) partes.push(frase(complemento))
  return partes.join(' ')
}

// ====================================================================== tela
export default function FechamentoResponsavel({ territorio = '', onAvisar }) {
  const hoje = iso(new Date())
  const [inicio, setInicio] = useState(hoje)
  const [fim, setFim] = useState(hoje)
  const [responsavel, setResponsavel] = useState('')
  const [cidade, setCidade] = useState('')
  const [cidades, setCidades] = useState([])
  const [dados, setDados] = useState(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [abertos, setAbertos] = useState({})
  const chaveLocal = `fechamento:${inicio}:${fim}:${responsavel || 'equipe'}:${cidade || '*'}`
  const [extras, setExtras] = useState({ intro: '', fechamento: '', complementos: {} })
  const [textoEditado, setTextoEditado] = useState(null)

  useEffect(() => {
    fetch(`/api/filtros${territorio ? `?territorio=${encodeURIComponent(territorio)}` : ''}`)
      .then((r) => r.ok ? r.json() : { cidades: [] }).then((j) => setCidades(j.cidades || [])).catch(() => setCidades([]))
  }, [territorio])

  const carregar = async () => {
    setLoading(true); setErro('')
    try {
      const q = new URLSearchParams({ inicio, fim })
      if (responsavel) q.set('responsavel', responsavel)
      if (territorio) q.set('territorio', territorio)
      if (cidade) q.set('cidade', cidade)
      const resp = await fetch(`/api/relatorio/fechamento?${q}`)
      if (!resp.ok) { let m = `Erro ${resp.status}`; try { m = (await resp.json()).detail || m } catch { /* padrão */ } throw new Error(m) }
      setDados(await resp.json())
    } catch (e) { setErro(e.message || 'Não foi possível gerar o fechamento.') } finally { setLoading(false) }
  }
  useEffect(() => { carregar() }, [inicio, fim, responsavel, cidade, territorio])

  // Textos complementares ficam salvos neste navegador por período/responsável
  useEffect(() => {
    try { setExtras({ intro: '', fechamento: '', complementos: {}, ...(JSON.parse(localStorage.getItem(chaveLocal) || '{}')) }) } catch { setExtras({ intro: '', fechamento: '', complementos: {} }) }
    setTextoEditado(null)
  }, [chaveLocal])
  const salvarExtras = (novo) => { setExtras(novo); setTextoEditado(null); try { localStorage.setItem(chaveLocal, JSON.stringify(novo)) } catch { /* sem armazenamento */ } }

  const periodoTxt = dados?.periodo?.dia_unico ? `no dia ${brCurta(dados.periodo.inicio)}` : dados ? `entre ${brCurta(dados.periodo.inicio)} e ${brCurta(dados.periodo.fim)}` : ''
  const grupos = useMemo(() => {
    const g = Object.fromEntries(ORDEM.map((s) => [s, []]))
    ;(dados?.casos || []).forEach((c) => g[c.status]?.push(c))
    return g
  }, [dados])

  const introPadrao = useMemo(() => {
    if (!dados) return ''
    const onde = cidade || dados.cidade_principal
    const base = `Aqui da minha parte, ${periodoTxt}, trabalhei ${dados.total} caso(s)${onde && cidade ? ` de ${onde}` : ''}`
    const comTent = (dados.casos || []).filter((c) => c.tentativas?.length).length
    return `${base}${comTent ? `, com novas tentativas de contato em ${comTent} deles` : ''}.`
  }, [dados, periodoTxt, cidade])

  // ------------------------------------------------------------ texto do e-mail
  const blocos = useMemo(() => {
    if (!dados) return null
    const intro = extras.intro?.trim() || introPadrao
    const comp = extras.complementos || {}
    const fin = grupos['FINALIZADO'], pend = grupos['PENDENTE (EM TRATAMENTO)'], sem = grupos['FINALIZADO (N ATENDEU)'], tent = grupos['EM TENTATIVA DE CONTATO']
    const detalhe = []
    if (fin.length) detalhe.push({
      titulo: fin.length === 1 ? 'Do finalizado:' : `Dos ${dois(fin.length)} finalizados:`,
      itens: fin.map((c) => ({ cab: `${identificacao(c)}${dor(c) ? ` · ${dor(c)}` : ''}`, corpo: relatoCaso(c, comp[c.chave]), acao: c.acoes.length ? `Ação: ${juntar(c.acoes)}.` : '' })),
    })
    if (pend.length) detalhe.push({
      titulo: pend.length === 1 ? 'Do caso pendente:' : `Dos ${dois(pend.length)} casos pendentes:`,
      itens: pend.map((c) => ({ cab: `${identificacao(c)}${dor(c) ? ` · ${dor(c)}` : ''}`, corpo: relatoCaso(c, comp[c.chave]), acao: [c.acoes.length ? `Ação: ${juntar(c.acoes)}.` : 'Ação: [descrever].', proximoPasso(c)].filter(Boolean).join(' ') })),
    })
    if (sem.length) detalhe.push({
      // Mesmo padrão de canais para todos: uma frase só, como no fechamento manual.
      titulo: dados.padrao_tentativas
        ? `${sem.length === 1 ? 'Do caso sem sucesso de contato' : `Dos ${dois(sem.length)} casos sem sucesso de contato`}, fiz ${dados.padrao_tentativas}.`
        : (sem.length === 1 ? 'Do caso sem sucesso de contato:' : `Dos ${dois(sem.length)} casos sem sucesso de contato:`),
      semNegrito: Boolean(dados.padrao_tentativas),
      itens: dados.padrao_tentativas ? [] : sem.map((c) => ({ cab: identificacao(c), corpo: c.tentativas_resumo ? `${c.tentativas_resumo[0].toUpperCase()}${c.tentativas_resumo.slice(1)}, sem retorno.` : 'Sem contato efetivo.', acao: '' })),
    })
    if (tent.length) detalhe.push({
      titulo: `Em tentativa de contato (${dois(tent.length)}):`,
      itens: tent.map((c) => ({ cab: identificacao(c), corpo: `${c.tentativas_resumo ? `${c.tentativas_resumo[0].toUpperCase()}${c.tentativas_resumo.slice(1)}` : 'Tentativa registrada'}; seguimos tentando.`, acao: '' })),
    })
    return { intro, detalhe, fechamento: extras.fechamento?.trim() || '' }
  }, [dados, extras, grupos, introPadrao])

  const textoGerado = useMemo(() => {
    if (!dados || !blocos) return ''
    const linhas = [`Olá, ${saudacao()}!`, '', blocos.intro, '', `Encerrei ${dados.periodo.dia_unico ? 'o dia' : 'o período'} com esse resumo:`, '']
    dados.quadro.forEach((q) => {
      linhas.push(`${q.apelido}\t${q.total}`)
      q.linhas.forEach((l) => linhas.push(`${l.status}\t${l.qtd}\t${l.pct}%`))
      linhas.push('')
    })
    if (blocos.detalhe.length) { linhas.push('No detalhe:', '') }
    blocos.detalhe.forEach((b) => {
      linhas.push(b.titulo)
      b.itens.forEach((it, i) => {
        linhas.push(`${b.itens.length > 1 ? `${i + 1}. ` : ''}${it.cab}`)
        linhas.push(it.corpo)
        if (it.acao) linhas.push(it.acao)
        linhas.push('')
      })
      if (!b.itens.length) linhas.push('')
    })
    if (blocos.fechamento) linhas.push(blocos.fechamento, '')
    return linhas.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  }, [dados, blocos])

  const htmlGerado = useMemo(() => {
    if (!dados || !blocos) return ''
    const td = 'style="border:1px solid #bfbfbf;padding:4px 10px;font-family:Calibri,Arial;font-size:11pt"'
    const p = (t, b = false) => `<p style="margin:0 0 8px;font-family:Calibri,Arial;font-size:11pt">${b ? `<b>${esc(t)}</b>` : esc(t)}</p>`
    let h = p(`Olá, ${saudacao()}!`) + p(blocos.intro) + p(`Encerrei ${dados.periodo.dia_unico ? 'o dia' : 'o período'} com esse resumo:`)
    dados.quadro.forEach((q) => {
      h += `<table style="border-collapse:collapse;margin:0 0 12px">`
      h += `<tr><td ${td}><b>${esc(q.apelido)}</b></td><td ${td} align="right"><b>${q.total}</b></td><td ${td} align="right"><b>100%</b></td></tr>`
      q.linhas.forEach((l) => { h += `<tr><td ${td}>${esc(l.status)}</td><td ${td} align="right">${l.qtd}</td><td ${td} align="right">${l.pct}%</td></tr>` })
      h += `</table>`
    })
    if (blocos.detalhe.length) h += p('No detalhe:', true)
    blocos.detalhe.forEach((b) => {
      h += p(b.titulo, !b.semNegrito)
      if (b.itens.length) {
        h += `<ol style="margin:0 0 10px;padding-left:22px;font-family:Calibri,Arial;font-size:11pt">`
        b.itens.forEach((it) => { h += `<li style="margin-bottom:8px"><b>${esc(it.cab)}</b><br>${esc(it.corpo)}${it.acao ? `<br><b>${esc(it.acao.split(':')[0])}:</b>${esc(it.acao.slice(it.acao.indexOf(':') + 1))}` : ''}</li>` })
        h += `</ol>`
      }
    })
    if (blocos.fechamento) h += p(blocos.fechamento)
    return h
  }, [dados, blocos])

  const texto = textoEditado ?? textoGerado

  const copiarTexto = async () => { await navigator.clipboard.writeText(texto); onAvisar?.('✓ Texto copiado') }
  const copiarFormatado = async () => {
    try {
      if (textoEditado !== null) throw new Error('editado')
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([htmlGerado], { type: 'text/html' }), 'text/plain': new Blob([texto], { type: 'text/plain' }) })])
      onAvisar?.('✓ Copiado com tabela. Cole no Outlook')
    } catch {
      await navigator.clipboard.writeText(texto)
      onAvisar?.(textoEditado !== null ? '✓ Texto editado copiado (sem formatação)' : '✓ Texto copiado (navegador sem suporte a formatação)')
    }
  }
  const exportarCsv = () => {
    if (!dados) return
    const l = [['RESPONSAVEL', 'SITUACAO', 'CONTRATO', 'CLIENTE', 'CIDADE', 'D+', 'CATEGORIA', 'CAUSA', 'ACOES', 'RELATO', 'PROXIMO_PASSO', 'RETORNO', 'TENTATIVAS', 'VOLTOU_APOS_CONCLUSAO']]
    dados.casos.forEach((c) => l.push([c.responsavel, c.status, c.contrato, c.cliente, c.cidade, c.dia_vida, c.categorias.join(' + '), c.causas.join(', '), c.acoes.join(', '),
      (c.relato || []).map((r) => r.texto).join(' '), c.compromisso, c.data_retorno, c.tentativas.map((t) => `${t.etapa}ª ${t.canal || '-'} ${t.resultado}`).join(' | '), c.voltou_apos_conclusao ? 'SIM' : '']))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + l.map((x) => x.map(csvCel).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' }))
    a.download = `fechamento_${inicio}_${fim}${responsavel ? `_${primeiroNome(responsavel).toLowerCase()}` : ''}.csv`; a.click(); URL.revokeObjectURL(a.href)
  }

  const atalho = (tipo) => {
    if (tipo === 'hoje') { setInicio(hoje); setFim(hoje) }
    if (tipo === 'ontem') { const o = somaDias(hoje, -1); setInicio(o); setFim(o) }
    if (tipo === 'semana') { setInicio(segunda(hoje)); setFim(hoje) }
  }

  // Renderizado como função (não como componente) para o campo de complemento não perder o foco ao digitar.
  const caso = (c, n) => {
    const aberto = abertos[c.chave]
    return <article key={c.chave} className={`fx-caso ${COR[c.status]}`}>
      <div className="fx-caso-topo">
        {n && <span className="fx-n">{n}</span>}
        <b>Contrato {c.contrato}</b>
        {c.cliente && <span className="fx-cliente">{c.cliente}</span>}
        <small>{[c.cidade, c.territorio, c.prioridade, c.score !== null && c.score !== undefined ? `score ${c.score}` : null, c.dia_vida !== null && c.dia_vida !== undefined ? `D+${c.dia_vida}` : null].filter(Boolean).join(' · ')}</small>
        {!responsavel && <em className="fx-resp">{primeiroNome(c.responsavel)}</em>}
      </div>
      {(c.categorias.length > 0 || c.causas.length > 0) && <div className="fx-dor"><span>DOR</span>{dor(c)}</div>}
      <div className="fx-bloco"><span>O QUE ACONTECEU</span>
        {c.relato.length ? <ul>{c.relato.map((r, i) => <li key={i} className={r.no_periodo ? '' : 'antes'}><small>{brHora(r.em)}</small>{r.texto}</li>)}</ul>
          : <p className="fx-falta">Sem observação registrada. Complete abaixo ou edite a tratativa no Histórico.</p>}
      </div>
      {c.voltou_apos_conclusao && <div className="fx-alerta">↺ {textoReabertura(c)}</div>}
      <div className="fx-grid">
        <div><span>AÇÃO TOMADA</span><p>{c.acoes.length ? juntar(c.acoes) : '–'}</p></div>
        <div><span>PRÓXIMO PASSO</span><p>{proximoPasso(c) || (c.status.startsWith('FINALIZADO') ? 'Caso encerrado.' : '–')}</p></div>
        <div><span>SENTIMENTO</span><p>{c.sentimento_inicio || '–'} → {c.sentimento_fim || '–'}</p></div>
      </div>
      {c.tentativas.length > 0 && <div className="fx-tent">{c.tentativas.map((t) => <span key={`${t.etapa}-${t.em}`} className={t.canal ? '' : 'sem-canal'} title={t.responsavel || ''}>{t.etapa}ª · {t.canal || 'canal?'} · {t.resultado} · {brCurta(t.em)}</span>)}</div>}
      <button type="button" className="rs-link no-print" onClick={() => setAbertos((a) => ({ ...a, [c.chave]: !a[c.chave] }))}>{aberto ? '▾ ocultar histórico completo' : `▸ histórico completo (${c.tratativas.length} tratativa(s))`}</button>
      {aberto && <ol className="rs-timeline">{c.tratativas.map((t, i) => <li key={i} className="tratativa"><small>{brHora(t.em)}</small>{t.resultado}{t.acoes.length ? ` · ${t.acoes.join(', ')}` : ''}{t.data_retorno ? ` · retorno ${br(t.data_retorno)}` : ' · concluída'} · {primeiroNome(t.responsavel)}</li>)}</ol>}
      <label className="no-print"><span className="rs-mini-tit">COMPLEMENTO PARA O RELATÓRIO (opcional)</span>
        <textarea className="in" rows={2} value={extras.complementos?.[c.chave] || ''} placeholder="Ex.: Pedi ajuda a Operações e Territorial (Ivone). Estou aguardando retorno."
          onChange={(e) => salvarExtras({ ...extras, complementos: { ...extras.complementos, [c.chave]: e.target.value } })} /></label>
    </article>
  }

  const Compacto = ({ lista }) => <div className="rs-tabela-wrap"><table className="rs-tabela">
    <thead><tr><th>Contrato</th><th>Cidade</th><th className="n">D+</th>{!responsavel && <th>Resp.</th>}<th>Tentativas</th><th>Última</th></tr></thead>
    <tbody>{lista.map((c) => <tr key={c.chave}><td className="mono">{c.contrato}</td><td>{c.cidade || '–'}</td><td className="n">{c.dia_vida ?? '–'}</td>{!responsavel && <td>{primeiroNome(c.responsavel)}</td>}
      <td>{c.tentativas.length ? c.tentativas.map((t) => `${t.etapa}ª ${t.canal || '?'}`).join(' · ') : '–'}</td><td>{c.tentativas.length ? brHora(c.tentativas[c.tentativas.length - 1].em) : brHora(c.tratativas[c.tratativas.length - 1]?.em)}</td></tr>)}</tbody>
  </table></div>

  const q = dados?.pendencias_qualidade || {}
  return <section className="rs fx">
    <div className="card rs-header">
      <div className="rs-header-tit">
        <span>FECHAMENTO DETALHADO · CASO A CASO</span>
        <h2>O que foi feito, com quem e o que ficou pendente</h2>
        <p>{dados ? `${br(dados.periodo.inicio)}${dados.periodo.dia_unico ? '' : ` a ${br(dados.periodo.fim)}`} · ${responsavel || 'toda a equipe'}${cidade ? ` · ${cidade}` : ''}${territorio ? ` · ${territorio}` : ''}` : 'Carregando…'}</p>
      </div>
      <div className="rs-controles no-print">
        <div className="rs-semana">
          <label className="fx-data"><span>DE</span><input type="date" value={inicio} onChange={(e) => e.target.value && setInicio(e.target.value)} /></label>
          <label className="fx-data"><span>ATÉ</span><input type="date" value={fim} onChange={(e) => e.target.value && setFim(e.target.value)} /></label>
          <button type="button" className="btn" onClick={() => atalho('hoje')}>HOJE</button>
          <button type="button" className="btn" onClick={() => atalho('ontem')}>ONTEM</button>
          <button type="button" className="btn" onClick={() => atalho('semana')}>SEMANA</button>
        </div>
        <div className="fx-filtros">
          <select className="in" value={responsavel} onChange={(e) => setResponsavel(e.target.value)} aria-label="Responsável">
            <option value="">TODA A EQUIPE</option>{RESPONSAVEIS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <select className="in" value={cidade} onChange={(e) => setCidade(e.target.value)} aria-label="Cidade">
            <option value="">TODAS AS CIDADES</option>{cidades.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className="rs-botoes">
          <button type="button" className="btn" onClick={carregar}>↻ ATUALIZAR</button>
          <button type="button" className="btn" onClick={exportarCsv} disabled={!dados?.total}>⤓ CSV</button>
          <button type="button" className="btn" onClick={copiarTexto} disabled={!dados?.total}>⧉ COPIAR TEXTO</button>
          <button type="button" className="btn red" onClick={copiarFormatado} disabled={!dados?.total}>✉ COPIAR PARA E-MAIL</button>
        </div>
      </div>
    </div>

    {loading && <div className="card estado">Montando o fechamento…</div>}
    {erro && <div className="card estado erro">{erro}<button className="btn" onClick={carregar}>TENTAR NOVAMENTE</button></div>}

    {!loading && !erro && dados && <>
      {!dados.total ? <div className="card rs-vazio">Nenhuma tratativa ou tentativa registrada neste período{responsavel ? ` por ${responsavel}` : ''}.</div> : <>
        {/* -------- quadro-resumo */}
        <div className="fx-topo">
          {dados.quadro.map((qd) => <div className="card fx-quadro" key={qd.responsavel}>
            <table>
              <thead><tr><th>{qd.apelido}</th><th className="n">{qd.total}</th><th className="n">100%</th></tr></thead>
              <tbody>{qd.linhas.map((l) => <tr key={l.status} className={COR[l.status]}><td><i />{l.status}</td><td className="n">{l.qtd}</td><td className="n">{l.pct}%</td></tr>)}</tbody>
            </table>
          </div>)}
          <div className="card fx-qualidade">
            <span className="rs-mini-tit">CONFERÊNCIA ANTES DE ENVIAR</span>
            <ul>
              <li className={q.sem_observacao ? 'alerta' : 'ok'}>{q.sem_observacao ? `${q.sem_observacao} caso(s) com contato sem observação. O relato fica vazio.` : 'Todos os casos com contato têm observação.'}</li>
              <li className={q.tentativas_sem_canal ? 'alerta' : 'ok'}>{q.tentativas_sem_canal ? `${q.tentativas_sem_canal} tentativa(s) sem canal registrado.` : 'Todas as tentativas têm canal.'}</li>
              <li className={q.sem_categoria ? 'alerta' : 'ok'}>{q.sem_categoria ? `${q.sem_categoria} caso(s) sem categoria da dor.` : 'Todos os casos com contato têm categoria.'}</li>
              {dados.assumidos_sem_acao?.length > 0 && <li className="alerta">{dados.assumidos_sem_acao.length} demanda(s) assumida(s) sem nenhuma ação registrada.</li>}
            </ul>
          </div>
        </div>

        <div className="card fx-intro no-print">
          <label><span className="rs-mini-tit">ABERTURA DO E-MAIL</span>
            <textarea className="in" rows={2} value={extras.intro} placeholder={introPadrao} onChange={(e) => salvarExtras({ ...extras, intro: e.target.value })} /></label>
          <small>Ex.: “Aqui da minha parte, no dia 04, dos 10 casos críticos de Ribeirão que combinamos, iniciei com as novas tentativas de contato apenas com os clientes que não retornaram nos dias anteriores.” Se ficar vazio, uso o texto sugerido.</small>
        </div>

        {/* -------- casos */}
        {grupos['FINALIZADO'].length > 0 && <section className="fx-grupo"><h3 className="ok">FINALIZADO COM CONTATO <b>{grupos['FINALIZADO'].length}</b></h3>
          <div className="fx-casos">{grupos['FINALIZADO'].map((c, i) => caso(c, grupos['FINALIZADO'].length > 1 ? i + 1 : null))}</div></section>}
        {grupos['PENDENTE (EM TRATAMENTO)'].length > 0 && <section className="fx-grupo"><h3 className="am">PENDENTE (EM TRATAMENTO) <b>{grupos['PENDENTE (EM TRATAMENTO)'].length}</b></h3>
          <div className="fx-casos">{grupos['PENDENTE (EM TRATAMENTO)'].map((c, i) => caso(c, i + 1))}</div></section>}
        {grupos['FINALIZADO (N ATENDEU)'].length > 0 && <section className="fx-grupo card"><h3 className="mut">FINALIZADO SEM CONTATO (NÃO ATENDEU) <b>{grupos['FINALIZADO (N ATENDEU)'].length}</b></h3>
          {dados.padrao_tentativas && <p className="fx-padrao">Padrão das tentativas: {dados.padrao_tentativas}.</p>}
          <Compacto lista={grupos['FINALIZADO (N ATENDEU)']} /></section>}
        {grupos['EM TENTATIVA DE CONTATO'].length > 0 && <section className="fx-grupo card"><h3 className="cy">EM TENTATIVA DE CONTATO <b>{grupos['EM TENTATIVA DE CONTATO'].length}</b></h3>
          <Compacto lista={grupos['EM TENTATIVA DE CONTATO']} /></section>}
        {dados.assumidos_sem_acao?.length > 0 && <section className="fx-grupo card"><h3 className="ch">ASSUMIDOS SEM AÇÃO REGISTRADA <b>{dados.assumidos_sem_acao.length}</b></h3>
          <div className="rs-tabela-wrap"><table className="rs-tabela"><thead><tr><th>Contrato</th><th>Cidade</th><th>Prioridade</th><th>Responsável</th><th>Assumido em</th></tr></thead>
            <tbody>{dados.assumidos_sem_acao.map((a) => <tr key={a.chave}><td className="mono">{a.contrato}</td><td>{a.cidade || '–'}</td><td>{a.prioridade || '–'}</td><td>{primeiroNome(a.responsavel)}</td><td>{brHora(a.assumido_em)}</td></tr>)}</tbody></table></div></section>}

        {/* -------- e-mail */}
        <div className="card fx-email no-print">
          <div className="fx-email-topo"><span className="rs-mini-tit">TEXTO PARA ENVIO {textoEditado !== null && <em>· editado manualmente</em>}</span>
            <div className="rs-botoes">
              {textoEditado !== null && <button type="button" className="btn" onClick={() => setTextoEditado(null)}>↺ REGERAR</button>}
              <button type="button" className="btn" onClick={copiarTexto}>⧉ COPIAR TEXTO</button>
              <button type="button" className="btn red" onClick={copiarFormatado}>✉ COPIAR PARA E-MAIL</button>
            </div></div>
          <label><span className="rs-mini-tit">ENCERRAMENTO (opcional)</span>
            <input className="in" value={extras.fechamento} placeholder="Ex.: Sigo acompanhando os pendentes e atualizo amanhã." onChange={(e) => salvarExtras({ ...extras, fechamento: e.target.value })} /></label>
          <textarea className="fx-texto" rows={22} value={texto} onChange={(e) => setTextoEditado(e.target.value)} />
          <small>“Copiar para e-mail” leva a tabela formatada para o Outlook. Se você editar o texto aqui, a cópia sai em texto simples.</small>
        </div>
      </>}
    </>}
  </section>
}
