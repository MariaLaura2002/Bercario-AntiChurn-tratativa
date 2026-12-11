import { useEffect, useMemo, useState } from 'react'
import FechamentoResponsavel from './FechamentoResponsavel.jsx'
import ResumoDia from './ResumoDia.jsx'

const RESPONSAVEIS = ['MARIA LAURA DA SILVA DO PRADO', 'ROBERTA VIEIRA RUBIN', 'GABRIELA GARCIA']
const STATUS_PILOTO = [
  { id: 'verde', rotulo: 'NO RUMO' },
  { id: 'amarelo', rotulo: 'ATENÇÃO' },
  { id: 'vermelho', rotulo: 'CRÍTICO' },
]
const STATUS_ACAO = ['Não iniciada', 'Em andamento', 'Concluída', 'Cancelada']
const NIVEL = { positivo: 'POSITIVO', atencao: 'ATENÇÃO', critico: 'CRÍTICO', info: 'LEITURA' }

// ------------------------------------------------------------------ utilidades
const iso = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10) }
const segunda = (dataIso) => { const d = new Date(`${dataIso}T12:00:00`); const dia = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dia); return iso(d) }
const somaDias = (dataIso, n) => { const d = new Date(`${dataIso}T12:00:00`); d.setDate(d.getDate() + n); return iso(d) }
const br = (dataIso) => dataIso ? new Date(`${String(dataIso).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '–'
const brHora = (v) => { if (!v) return '–'; const d = new Date(v); return Number.isNaN(d.getTime()) ? v : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }
const num = (v, casas = 0) => v === null || v === undefined ? '–' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
const pct = (v) => v === null || v === undefined ? '–' : `${num(v, 1)}%`
const sinal = (v, casas = 1) => v === null || v === undefined ? '–' : `${v > 0 ? '+' : ''}${num(v, casas)}`
const novaAcao = () => ({ id: Math.random().toString(36).slice(2), acao: '', origem: '', responsavel: '', prazo: '', indicador: '', status: 'Não iniciada' })
const conteudoVazio = () => ({ status: '', resumo: '', decisoes: '', aprendizados: {}, plano: [], observacoes: '' })
const csvCelula = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`

// Definição do painel: [chave, rótulo, tipo de formatação, melhor quando, fórmula]
const PAINEL = [
  ['VOLUME E COBERTURA', [
    ['tratativas', 'Tratativas registradas', 'n', 'alto', 'Registros no histórico no período'],
    ['clientes', 'Clientes únicos tratados', 'n', 'alto', 'Chaves distintas com tratativa'],
    ['clientes_p0_tratados', 'Clientes P0 tratados', 'n', 'alto', 'Clientes tratados com prioridade P0 na base'],
    ['responsaveis', 'Responsáveis ativos', 'n', null, 'Pessoas com ao menos uma tratativa'],
    ['dias_d0_primeiro_contato_mediana', 'Dias do D0 ao 1º atendimento (mediana)', 'd1', 'baixo', 'Mediana de dias entre a ativação e a 1ª tratativa'],
  ]],
  ['CONTACTABILIDADE', [
    ['contato_efetivo_pct', 'Contato efetivo', 'p', 'alto', 'Tratativas com titular ou terceiro ÷ tratativas'],
    ['sem_sucesso', 'Tratativas sem sucesso', 'n', 'baixo', 'Não atendeu ou número inválido'],
    ['tentativas', 'Tentativas registradas', 'n', null, 'Etapas 1ª, 2ª e 3ª registradas no período'],
    ['tentativas_por_cliente', 'Tentativas por cliente', 'd1', 'baixo', 'Tentativas ÷ clientes com tentativa'],
    ['sem_contato_3', 'Sem contato após 3 tentativas', 'n', 'baixo', 'Clientes com 3 tentativas e nenhum contato efetivo'],
  ]],
  ['CONCLUSÃO E REABERTURA', [
    ['concluidas_com_contato_pct', 'Concluídas com contato efetivo', 'p', 'alto', 'Sem data de retorno e com contato ÷ tratativas'],
    ['concluidas_sem_contato_pct', 'Concluídas sem contato', 'p', 'baixo', 'Sem data de retorno e sem contato ÷ tratativas (não é resolução)'],
    ['em_acompanhamento', 'Em acompanhamento', 'n', null, 'Tratativas com data de retorno'],
    ['reaberturas', 'Casos reabertos', 'n', 'baixo', 'Clientes que voltaram após a conclusão'],
    ['reabertura_dias_media', 'Dias até a reabertura (média)', 'd1', 'alto', 'Média de dias entre conclusão e retorno'],
    ['taxa_reabertura_acum_pct', 'Taxa de reabertura acumulada', 'p', 'baixo', 'Clientes reabertos ÷ clientes com caso concluído até o fim do período'],
  ]],
  ['EXPERIÊNCIA E RETENÇÃO', [
    ['sentimento_inicio', 'Sentimento no início (1–5)', 'd1', 'alto', 'Média, apenas tratativas com início e fim'],
    ['sentimento_fim', 'Sentimento no fim (1–5)', 'd1', 'alto', 'Média, apenas tratativas com início e fim'],
    ['sentimento_delta', 'Δ sentimento', 's', 'alto', 'Fim − início'],
    ['sentimento_melhora_pct', 'Tratativas com melhora', 'p', 'alto', 'Fim > início ÷ tratativas avaliadas'],
    ['churn_30d_tratados_pct', 'Churn D30 · clientes tratados', 'p', 'baixo', 'FL_CHURN_30D dos clientes tratados (indício, não causalidade)'],
    ['churn_apos_tratativa', 'Churn após o 1º atendimento', 'n', 'baixo', 'Clientes com data de churn ≥ data da 1ª tratativa'],
  ]],
]

const fmt = (v, tipo) => tipo === 'p' ? pct(v) : tipo === 'd1' ? num(v, 1) : tipo === 's' ? sinal(v, 2) : num(v)
const variacaoTexto = (a, b, tipo) => {
  if (a === null || a === undefined || b === null || b === undefined) return { txt: '–', classe: '' }
  if (tipo === 'p') return { txt: `${sinal(a - b)} p.p.`, delta: a - b }
  if (tipo === 'd1' || tipo === 's') return { txt: sinal(a - b, 2), delta: a - b }
  if (!b) return { txt: a ? 'novo' : '0', delta: a }
  return { txt: `${sinal(((a - b) / b) * 100)}%`, delta: a - b }
}
const classeVar = (delta, melhor) => {
  if (!melhor || !delta) return 'neutro'
  return (melhor === 'alto' ? delta > 0 : delta < 0) ? 'bom' : 'ruim'
}

function Barra({ valor, max, tom = '' }) {
  const largura = max ? Math.max(2, Math.min(100, (valor / max) * 100)) : 0
  return <i className={`rs-barra ${tom}`}><em style={{ width: `${largura}%` }} /></i>
}

function Secao({ n, titulo, sub, children, acao }) {
  return <section className="card rs-secao">
    <div className="rs-secao-topo"><div><span className="rs-num">{String(n).padStart(2, '0')}</span><div><h3>{titulo}</h3>{sub && <p>{sub}</p>}</div></div>{acao}</div>
    {children}
  </section>
}

function Tabela({ colunas, linhas, vazio = 'Sem registros no período.' }) {
  if (!linhas.length) return <div className="rs-vazio">{vazio}</div>
  return <div className="rs-tabela-wrap"><table className="rs-tabela">
    <thead><tr>{colunas.map((c) => <th key={c.k} className={c.num ? 'n' : ''}>{c.t}</th>)}</tr></thead>
    <tbody>{linhas.map((l, i) => <tr key={i} className={l._fraco ? 'fraco' : ''}>{colunas.map((c) => <td key={c.k} className={c.num ? 'n' : ''}>{c.f ? c.f(l) : (l[c.k] ?? '–')}</td>)}</tr>)}</tbody>
  </table></div>
}

function Ranking({ titulo, itens, total, campo = 'qtd', rotulo = (x) => x.nome, extra }) {
  const max = Math.max(1, ...itens.map((x) => x[campo] || 0))
  return <div className="rs-ranking"><span className="rs-mini-tit">{titulo}</span>
    {itens.length ? itens.slice(0, 8).map((x, i) => <div className="rs-rank-linha" key={`${rotulo(x)}-${i}`}>
      <em>{i + 1}</em><span title={rotulo(x)}>{rotulo(x)}</span><Barra valor={x[campo]} max={max} /><b>{num(x[campo])}</b>
      <small>{x.pct !== undefined && x.pct !== null ? pct(x.pct) : total ? pct((x[campo] / total) * 100) : ''}</small>{extra && extra(x)}
    </div>) : <div className="rs-vazio">Sem registros.</div>}
  </div>
}

// ====================================================================== tela
function AnaliseSemanal({ territorio = '', onAvisar }) {
  const [semana, setSemana] = useState(() => segunda(iso(new Date())))
  const [responsavel, setResponsavel] = useState('')
  const [dados, setDados] = useState(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [conteudo, setConteudo] = useState(conteudoVazio())
  const [autor, setAutor] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [alterado, setAlterado] = useState(false)
  const [abertos, setAbertos] = useState({})

  const carregar = async () => {
    setLoading(true); setErro('')
    try {
      const q = new URLSearchParams({ semana })
      if (territorio) q.set('territorio', territorio)
      if (responsavel) q.set('responsavel', responsavel)
      const resp = await fetch(`/api/relatorio/semanal?${q}`)
      if (!resp.ok) { let m = `Erro ${resp.status}`; try { m = (await resp.json()).detail || m } catch { /* padrão */ } throw new Error(m) }
      const j = await resp.json()
      setDados(j)
      setConteudo({ ...conteudoVazio(), ...(j.analise?.conteudo || {}) })
      setAlterado(false)
    } catch (e) { setErro(e.message || 'Não foi possível gerar o relatório.') } finally { setLoading(false) }
  }
  useEffect(() => { carregar() }, [semana, territorio, responsavel])

  const editar = (k, v) => { setConteudo((c) => ({ ...c, [k]: v })); setAlterado(true) }
  const editarAcao = (id, k, v) => { setConteudo((c) => ({ ...c, plano: c.plano.map((a) => a.id === id ? { ...a, [k]: v } : a) })); setAlterado(true) }
  const editarAprendizado = (chave, v) => { setConteudo((c) => ({ ...c, aprendizados: { ...c.aprendizados, [chave]: v } })); setAlterado(true) }

  const salvar = async () => {
    if (!autor) { onAvisar?.('Selecione quem está salvando a análise.'); return }
    setSalvando(true)
    try {
      const resp = await fetch(`/api/relatorio/semanal/${dados.periodo.inicio}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conteudo, atualizado_por: autor, territorio: territorio || null, responsavel: responsavel || null }),
      })
      if (!resp.ok) throw new Error(`Erro ${resp.status}`)
      const j = await resp.json()
      setDados((d) => ({ ...d, analise: j })); setAlterado(false)
      onAvisar?.('✓ Análise da semana salva')
    } catch (e) { onAvisar?.(`⚠ Não foi possível salvar: ${e.message}`) } finally { setSalvando(false) }
  }

  const importarPendentes = () => {
    const ant = dados?.analise_anterior?.conteudo?.plano || []
    const pend = ant.filter((a) => !['Concluída', 'Cancelada'].includes(a.status) && a.acao)
    if (!pend.length) { onAvisar?.('Nenhuma ação pendente na semana anterior.'); return }
    const existentes = new Set(conteudo.plano.map((a) => a.acao))
    const novas = pend.filter((a) => !existentes.has(a.acao)).map((a) => ({ ...a, id: Math.random().toString(36).slice(2), origem: a.origem ? `${a.origem} (sem. anterior)` : 'Semana anterior' }))
    editar('plano', [...conteudo.plano, ...novas])
    onAvisar?.(`${novas.length} ação(ões) importada(s)`)
  }

  const m = dados?.indicadores?.semana || {}
  const ma = dados?.indicadores?.anterior || {}
  const mc = dados?.indicadores?.acumulado || {}
  const d = dados?.diagnostico || {}
  const rotuloSemana = dados ? `${br(dados.periodo.inicio)} a ${br(dados.periodo.fim)}` : ''

  const mensagensAuto = useMemo(() => {
    if (!dados) return []
    const out = []
    out.push(`${num(m.tratativas)} tratativas com ${num(m.clientes)} clientes; contato efetivo de ${pct(m.contato_efetivo_pct)} (semana anterior: ${pct(ma.contato_efetivo_pct)}).`)
    out.push(`${num(m.concluidas_com_contato)} conclusões com contato efetivo e ${num(m.concluidas_sem_contato)} sem contato, que não contam como resolução.`)
    if (d.causas?.[0]) out.push(`Principal dor: ${d.causas[0].nome} (${num(d.causas[0].qtd)} caso(s), ${pct(d.causas[0].pct)}).`)
    if (m.sentimento_delta !== null && m.sentimento_delta !== undefined) out.push(`Sentimento evoluiu ${sinal(m.sentimento_delta, 2)} ponto em média, em ${num(m.sentimento_avaliadas)} avaliação(ões).`)
    if (m.reaberturas) out.push(`${num(m.reaberturas)} caso(s) reaberto(s), em média ${num(m.reabertura_dias_media, 1)} dia(s) após a conclusão.`)
    if (m.churn_apos_tratativa) out.push(`${num(m.churn_apos_tratativa)} cliente(s) atendido(s) com churn registrado após o 1º atendimento.`)
    return out
  }, [dados])

  const textoEmail = useMemo(() => {
    if (!dados) return ''
    const st = STATUS_PILOTO.find((s) => s.id === conteudo.status)
    const ins = (dados.insights || []).filter((i) => i.nivel !== 'info').slice(0, 5)
    const plano = conteudo.plano.filter((a) => a.acao)
    return [
      `Piloto Berçário AntiChurn · Relatório semanal · ${rotuloSemana}${territorio ? ` · ${territorio}` : ''}${responsavel ? ` · ${responsavel}` : ''}`,
      st ? `Status do piloto: ${st.rotulo}` : '',
      '',
      'RESUMO EXECUTIVO',
      conteudo.resumo?.trim() || mensagensAuto.map((x) => `• ${x}`).join('\n'),
      '',
      'INDICADORES (semana | anterior | acumulado)',
      `• Tratativas: ${num(m.tratativas)} | ${num(ma.tratativas)} | ${num(mc.tratativas)}`,
      `• Contato efetivo: ${pct(m.contato_efetivo_pct)} | ${pct(ma.contato_efetivo_pct)} | ${pct(mc.contato_efetivo_pct)}`,
      `• Concluídas com contato: ${pct(m.concluidas_com_contato_pct)} | ${pct(ma.concluidas_com_contato_pct)} | ${pct(mc.concluidas_com_contato_pct)}`,
      `• Concluídas sem contato: ${pct(m.concluidas_sem_contato_pct)} | ${pct(ma.concluidas_sem_contato_pct)} | ${pct(mc.concluidas_sem_contato_pct)}`,
      `• Δ sentimento: ${sinal(m.sentimento_delta, 2)} | ${sinal(ma.sentimento_delta, 2)} | ${sinal(mc.sentimento_delta, 2)}`,
      `• Reaberturas: ${num(m.reaberturas)} | ${num(ma.reaberturas)} | taxa acumulada ${pct(mc.taxa_reabertura_acum_pct)}`,
      '',
      'PRINCIPAIS INSIGHTS',
      ins.length ? ins.map((i) => `• ${i.titulo}: ${i.evidencia}`).join('\n') : '• Sem pontos de atenção relevantes.',
      '',
      'CASOS DE DESTAQUE',
      (dados.casos_destaque || []).slice(0, 5).map((c) => `• ${c.tipo} · ${c.cidade || '-'} · ${c.motivo_selecao}${conteudo.aprendizados?.[c.chave] ? ` · Aprendizado: ${conteudo.aprendizados[c.chave]}` : ''}`).join('\n') || '• Nenhum caso selecionado.',
      '',
      'PLANO DE AÇÃO',
      plano.length ? plano.map((a) => `• ${a.acao} · ${a.responsavel || 'responsável a definir'} · prazo ${a.prazo ? br(a.prazo) : 'a definir'} · ${a.status}`).join('\n') : '• A definir.',
      conteudo.decisoes?.trim() ? `\nDECISÕES SOLICITADAS\n${conteudo.decisoes.trim()}` : '',
      '',
      dados.amostra_pequena ? 'Observação: amostra abaixo de 30 tratativas; resultados indicativos.' : '',
      'Nota: concluído não significa resolvido; churn de clientes tratados é indício, não prova de efeito do piloto.',
    ].filter((x, i, arr) => !(x === '' && arr[i - 1] === '')).join('\n')
  }, [dados, conteudo, mensagensAuto])

  const copiar = async () => { await navigator.clipboard.writeText(textoEmail); onAvisar?.('✓ Resumo copiado para e-mail') }

  const exportarCsv = () => {
    if (!dados) return
    const linhas = [['SECAO', 'ITEM', 'SEMANA', 'ANTERIOR', 'ACUMULADO']]
    PAINEL.forEach(([g, itens]) => itens.forEach(([k, r]) => linhas.push([g, r, m[k], ma[k], mc[k]])))
    linhas.push([]); linhas.push(['CAUSA', 'CATEGORIA', 'QTD', 'ANTERIOR', 'VAR'])
    ;(d.causas || []).forEach((c) => linhas.push([c.nome, c.categoria || '', c.qtd, c.anterior, c.var]))
    linhas.push([]); linhas.push(['CAUSA', 'ACAO', 'QTD', 'CONTATO %', 'DELTA SENTIMENTO'])
    ;(d.causa_acao || []).forEach((c) => linhas.push([c.causa, c.acao, c.qtd, c.contato_pct, c.delta_sentimento]))
    linhas.push([]); linhas.push(['CASO', 'TIPO', 'CIDADE', 'MOTIVO', 'APRENDIZADO'])
    ;(dados.casos_destaque || []).forEach((c) => linhas.push([c.chave_mascarada, c.tipo, c.cidade, c.motivo_selecao, conteudo.aprendizados?.[c.chave] || '']))
    const csv = '\uFEFF' + linhas.map((l) => l.map(csvCelula).join(';')).join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    a.download = `relatorio_semanal_${dados.periodo.inicio}.csv`; a.click(); URL.revokeObjectURL(a.href)
  }

  const maxTend = (k) => Math.max(1, ...(dados?.tendencia || []).map((x) => Number(x[k]) || 0))
  const funilMax = Math.max(1, ...(dados?.funil || []).map((x) => x.qtd))
  const statusAtual = STATUS_PILOTO.find((s) => s.id === conteudo.status)

  return <section className="rs">
    {/* ------------------------------------------------ cabeçalho */}
    <div className="card rs-header">
      <div className="rs-header-tit">
        <span>RELATÓRIO SEMANAL · PILOTO BERÇÁRIO ANTICHURN</span>
        <h2>Desempenho, dores e insights da semana</h2>
        <p>{rotuloSemana ? `Semana ${dados?.periodo?.semana_iso} · ${rotuloSemana}` : 'Carregando…'}{territorio ? ` · ${territorio}` : ''}{responsavel ? ` · ${responsavel}` : ''}</p>
      </div>
      <div className="rs-controles no-print">
        <div className="rs-semana">
          <button type="button" className="btn" onClick={() => setSemana(somaDias(semana, -7))} aria-label="Semana anterior">◀</button>
          <input type="date" value={semana} onChange={(e) => e.target.value && setSemana(segunda(e.target.value))} aria-label="Semana de referência" />
          <button type="button" className="btn" onClick={() => setSemana(somaDias(semana, 7))} aria-label="Próxima semana">▶</button>
          <button type="button" className="btn" onClick={() => setSemana(segunda(iso(new Date())))}>ATUAL</button>
        </div>
        <select className="in" value={responsavel} onChange={(e) => setResponsavel(e.target.value)} aria-label="Filtrar responsável">
          <option value="">TODA A EQUIPE</option>{RESPONSAVEIS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <div className="rs-botoes">
          <button type="button" className="btn" onClick={carregar}>↻ ATUALIZAR</button>
          <button type="button" className="btn" onClick={exportarCsv} disabled={!dados}>⤓ CSV</button>
          <button type="button" className="btn" onClick={() => window.print()} disabled={!dados}>⎙ PDF</button>
          <button type="button" className="btn red" onClick={copiar} disabled={!dados}>✉ COPIAR E-MAIL</button>
        </div>
      </div>
    </div>

    {loading && <div className="card estado">Gerando relatório da semana…</div>}
    {erro && <div className="card estado erro">{erro}<button className="btn" onClick={carregar}>TENTAR NOVAMENTE</button></div>}

    {!loading && !erro && dados && <>
      <div className="rs-faixa">
        <span>Base de clientes: <b>{dados.base?.disponivel ? (dados.base.carregado_em || 'carregada') : 'indisponível'}</b>{dados.base?.data_d0_max ? ` · D0 até ${dados.base.data_d0_max}` : ''}</span>
        <span>Gerado em <b>{brHora(dados.periodo.gerado_em)}</b></span>
        {dados.analise?.atualizado_em && <span>Análise salva por <b>{dados.analise.atualizado_por || '–'}</b> em {brHora(dados.analise.atualizado_em)}</span>}
        {dados.amostra_pequena && <span className="rs-alerta-mini">AMOSTRA &lt; 30 · RESULTADOS INDICATIVOS</span>}
      </div>

      {/* ------------------------------------------------ 01 resumo executivo */}
      <Secao n={1} titulo="Resumo executivo" sub="Comece pela conclusão. Os pontos automáticos servem de base; o texto final é seu.">
        <div className="rs-resumo-grid">
          <div>
            <span className="rs-mini-tit">STATUS GERAL DO PILOTO</span>
            <div className="rs-status">{STATUS_PILOTO.map((s) => <button type="button" key={s.id} className={`rs-status-btn ${s.id} ${conteudo.status === s.id ? 'on' : ''}`} onClick={() => editar('status', s.id)}>{s.rotulo}</button>)}</div>
            <span className="rs-mini-tit">PONTOS AUTOMÁTICOS DA SEMANA</span>
            <ul className="rs-lista">{mensagensAuto.map((x) => <li key={x}>{x}</li>)}</ul>
            <button type="button" className="btn no-print" onClick={() => editar('resumo', mensagensAuto.map((x) => `• ${x}`).join('\n'))}>USAR COMO BASE DO TEXTO</button>
          </div>
          <div className="rs-campos">
            <label><span className="rs-mini-tit">MENSAGEM EXECUTIVA (o quê + número + comparação + implicação)</span>
              <textarea className="in" rows={7} value={conteudo.resumo} onChange={(e) => editar('resumo', e.target.value)} placeholder="Ex.: O contato efetivo subiu 8 p.p. após a 3ª tentativa passar a ser feita à noite. Isso permite…" /></label>
            <label><span className="rs-mini-tit">DECISÕES OU APOIOS SOLICITADOS À GESTÃO</span>
              <textarea className="in" rows={3} value={conteudo.decisoes} onChange={(e) => editar('decisoes', e.target.value)} placeholder="Decisão objetiva, responsável sugerido e prazo. Se não houver, deixe em branco." /></label>
          </div>
        </div>
        <div className="rs-kpis">
          {[['TRATATIVAS', num(m.tratativas), variacaoTexto(m.tratativas, ma.tratativas, 'n'), null],
            ['CONTATO EFETIVO', pct(m.contato_efetivo_pct), variacaoTexto(m.contato_efetivo_pct, ma.contato_efetivo_pct, 'p'), 'alto'],
            ['CONCLUÍDAS C/ CONTATO', pct(m.concluidas_com_contato_pct), variacaoTexto(m.concluidas_com_contato_pct, ma.concluidas_com_contato_pct, 'p'), 'alto'],
            ['Δ SENTIMENTO', sinal(m.sentimento_delta, 2), variacaoTexto(m.sentimento_delta, ma.sentimento_delta, 's'), 'alto'],
            ['REABERTURAS', num(m.reaberturas), variacaoTexto(m.reaberturas, ma.reaberturas, 'n'), 'baixo'],
            ['CHURN APÓS ATENDIMENTO', num(m.churn_apos_tratativa), variacaoTexto(m.churn_apos_tratativa, ma.churn_apos_tratativa, 'n'), 'baixo'],
          ].map(([t, v, va, melhor]) => <div className="rs-kpi" key={t}><span>{t}</span><b>{v}</b><em className={classeVar(va.delta, melhor)}>{va.txt} vs. sem. anterior</em></div>)}
        </div>
      </Secao>

      {/* ------------------------------------------------ 02 painel */}
      <Secao n={2} titulo="Painel de indicadores" sub={`Semana ${rotuloSemana} · anterior ${br(dados.periodo.anterior_inicio)} a ${br(dados.periodo.anterior_fim)} · acumulado até ${br(dados.periodo.fim)}`}>
        <div className="rs-painel">
          {PAINEL.map(([grupo, itens]) => <div key={grupo} className="rs-painel-grupo">
            <span className="rs-mini-tit">{grupo}</span>
            <table className="rs-tabela"><thead><tr><th>Indicador</th><th className="n">Semana</th><th className="n">Anterior</th><th className="n">Variação</th><th className="n">Acumulado</th></tr></thead>
              <tbody>{itens.map(([k, rotulo, tipo, melhor, formula]) => { const va = variacaoTexto(m[k], ma[k], tipo); return <tr key={k}>
                <td><span className="rs-ind" title={formula}>{rotulo}<small>{formula}</small></span></td>
                <td className="n"><b>{fmt(m[k], tipo)}</b></td><td className="n">{fmt(ma[k], tipo)}</td>
                <td className={`n rs-var ${classeVar(va.delta, melhor)}`}>{va.txt}</td><td className="n">{fmt(mc[k], tipo)}</td></tr> })}</tbody></table>
          </div>)}
        </div>
        <div className="rs-nota">Concluído não é resolvido. Churn de clientes tratados é indício, não prova de efeito do piloto, porque a fila prioriza clientes de maior risco.</div>
      </Secao>

      {/* ------------------------------------------------ 03 tendência */}
      <Secao n={3} titulo="Tendência das últimas 8 semanas" sub="Leitura de direção: uma semana isolada não forma tendência.">
        <div className="rs-tendencias">
          {[['tratativas', 'Tratativas', (v) => num(v)], ['contato_efetivo_pct', 'Contato efetivo', pct], ['concluidas_sem_contato_pct', 'Concluídas sem contato', pct], ['sentimento_delta', 'Δ sentimento', (v) => sinal(v, 2)], ['reaberturas', 'Reaberturas', (v) => num(v)]].map(([k, t, f]) => {
            const mx = maxTend(k)
            return <div className="rs-tend" key={k}><span className="rs-mini-tit">{t}</span>
              <div className="rs-tend-barras">{dados.tendencia.map((x, i) => <div key={x.semana} className={`rs-tend-col ${i === dados.tendencia.length - 1 ? 'atual' : ''}`} title={`${x.rotulo}: ${f(x[k])}`}>
                <small>{x[k] === null || x[k] === undefined ? '' : f(x[k])}</small><i style={{ height: `${x[k] ? Math.max(4, (Math.abs(Number(x[k])) / mx) * 100) : 2}%` }} /><em>{x.rotulo}</em></div>)}</div>
            </div>
          })}
        </div>
      </Secao>

      {/* ------------------------------------------------ 04 funil */}
      <Secao n={4} titulo="Funil operacional da semana" sub="Cada etapa é parte da anterior. A maior queda é o principal ponto de melhoria.">
        <div className="rs-funil">{dados.funil.map((f, i) => <div className="rs-funil-linha" key={f.etapa}>
          <span>{i + 1}. {f.etapa}</span><Barra valor={f.qtd} max={funilMax} tom="funil" /><b>{num(f.qtd)}</b>
          <small>{f.pct_anterior === null ? '100%' : `${pct(f.pct_anterior)} da etapa anterior`}</small></div>)}</div>
        <div className="rs-funil-lado">
          <div><b>{num(dados.funil_paralelo?.concluidos_sem_contato)}</b><span>concluídos sem contato efetivo</span></div>
          <div><b>{num(dados.funil_paralelo?.em_acompanhamento)}</b><span>em acompanhamento (retorno agendado)</span></div>
          <div><b>{num(dados.funil_paralelo?.so_tentativa)}</b><span>apenas tentativas, sem tratativa</span></div>
        </div>
      </Secao>

      {/* ------------------------------------------------ 05 diagnóstico */}
      <Secao n={5} titulo="Diagnóstico das dores" sub="Onde está a dor, o que fizemos e o que funcionou.">
        <div className="rs-grid-3">
          <Ranking titulo="CATEGORIA DA DOR" itens={d.categorias || []} />
          <Ranking titulo="AÇÕES TOMADAS" itens={d.acoes || []} />
          <Ranking titulo="RESULTADO DO CONTATO" itens={d.resultados || []} />
        </div>
        <span className="rs-mini-tit">RANKING DE CAUSAS RAIZ · VARIAÇÃO VS. SEMANA ANTERIOR</span>
        <Tabela colunas={[
          { k: 'pos', t: '#', f: (x) => (d.causas || []).indexOf(x) + 1 },
          { k: 'nome', t: 'Causa raiz' }, { k: 'categoria', t: 'Categoria', f: (x) => x.categoria || 'Não classificada' },
          { k: 'qtd', t: 'Casos', num: true }, { k: 'pct', t: '% semana', num: true, f: (x) => pct(x.pct) },
          { k: 'anterior', t: 'Sem. ant.', num: true }, { k: 'var', t: 'Tendência', num: true, f: (x) => <span className={x.var > 0 ? 'rs-up' : x.var < 0 ? 'rs-down' : ''}>{x.var > 0 ? `↑ +${x.var}` : x.var < 0 ? `↓ ${x.var}` : '→ 0'}</span> },
        ]} linhas={d.causas || []} />
        <span className="rs-mini-tit">CAUSA × AÇÃO × RESULTADO</span>
        <p className="rs-ajuda">Qual ação funciona melhor para cada dor. Combinações com menos de 3 casos aparecem esmaecidas e não geram insight automático.</p>
        <Tabela colunas={[
          { k: 'causa', t: 'Causa raiz' }, { k: 'acao', t: 'Ação tomada' }, { k: 'qtd', t: 'Casos', num: true },
          { k: 'contato_pct', t: 'Contato efetivo', num: true, f: (x) => pct(x.contato_pct) },
          { k: 'conc_com_contato_pct', t: 'Concl. c/ contato', num: true, f: (x) => pct(x.conc_com_contato_pct) },
          { k: 'delta_sentimento', t: 'Δ sentimento', num: true, f: (x) => <span className={x.delta_sentimento > 0 ? 'rs-up' : x.delta_sentimento < 0 ? 'rs-down' : ''}>{sinal(x.delta_sentimento, 2)}{x.avaliadas ? ` (${x.avaliadas})` : ''}</span> },
        ]} linhas={(d.causa_acao || []).map((x) => ({ ...x, _fraco: x.qtd < 3 }))} />
        <div className="rs-grid-3">
          <Ranking titulo="TERRITÓRIO" itens={d.territorios || []} />
          <Ranking titulo="CIDADES (TOP 12)" itens={d.cidades || []} />
          <Ranking titulo="PRIORIDADE DO CLIENTE" itens={d.prioridades || []} />
        </div>
        <div className="rs-grid-2">
          <Ranking titulo="MOMENTO DO ATENDIMENTO (DIAS DE VIDA)" itens={d.faixas_dia_vida || []} />
          <Ranking titulo="DIA DA SEMANA DO ATENDIMENTO" itens={d.dias_semana || []} />
        </div>
      </Secao>

      {/* ------------------------------------------------ 06 contactabilidade */}
      <Secao n={6} titulo="Tentativas de contato" sub="Resultado de cada etapa. Ajuda a decidir canal e horário das próximas tentativas.">
        <Tabela colunas={[
          { k: 'etapa', t: 'Etapa', f: (x) => `${x.etapa}ª tentativa` }, { k: 'total', t: 'Registros', num: true },
          { k: 'r', t: 'Resultados', f: (x) => Object.entries(x.resultados).map(([r, n]) => `${r}: ${n}`).join(' · ') },
        ]} linhas={dados.tentativas || []} vazio="Nenhuma tentativa registrada no período." />
        <div className="rs-funil-lado">
          <div><b>{num(m.clientes_com_tentativa)}</b><span>clientes com tentativa</span></div>
          <div><b>{num(m.tentativas_por_cliente, 1)}</b><span>tentativas por cliente</span></div>
          <div><b>{num(m.sem_contato_3)}</b><span>sem contato após 3 tentativas ({pct(m.sem_contato_3_pct)})</span></div>
        </div>
      </Secao>

      {/* ------------------------------------------------ 07 reaberturas */}
      <Secao n={7} titulo="Reaberturas e efetividade da solução" sub="Retornos em até 7 dias sugerem solução paliativa ou expectativa não alinhada.">
        <Tabela colunas={[
          { k: 'chave_mascarada', t: 'Cliente' }, { k: 'cidade', t: 'Cidade' },
          { k: 'concluido_em', t: 'Concluído', f: (x) => br(x.concluido_em) }, { k: 'reaberto_em', t: 'Retornou', f: (x) => br(x.reaberto_em) },
          { k: 'dias', t: 'Dias', num: true, f: (x) => <span className={x.dias !== null && x.dias <= 7 ? 'rs-down' : ''}>{num(x.dias)}</span> },
          { k: 'ordem', t: 'Nª', num: true }, { k: 'origem', t: 'Origem' }, { k: 'canal', t: 'Canal' }, { k: 'motivo', t: 'Motivo do retorno' },
          { k: 'causa_original', t: 'Causa original' }, { k: 'acao_original', t: 'Ação original' },
        ]} linhas={dados.reaberturas || []} vazio="Nenhum caso reaberto na semana." />
      </Secao>

      {/* ------------------------------------------------ 08 casos */}
      <Secao n={8} titulo="Casos de destaque" sub="Selecionados automaticamente pelos casos que mais ensinam, no máximo 2 por tipo. Registre o aprendizado de cada um.">
        {(dados.casos_destaque || []).length ? <div className="rs-casos">{dados.casos_destaque.map((c) => <article className={`rs-caso t-${c.tipo.split(' ')[0].toLowerCase()}`} key={c.chave}>
          <div className="rs-caso-topo"><span className="rs-tag">{c.tipo.toUpperCase()}</span><b>{c.chave_mascarada}</b><small>{[c.cidade, c.territorio, c.prioridade, c.dia_vida_no_contato !== null ? `D+${c.dia_vida_no_contato}` : null].filter(Boolean).join(' · ')}</small></div>
          <p className="rs-caso-motivo">{c.motivo_selecao}</p>
          <dl>
            <dt>Categoria · causa</dt><dd>{[c.categorias.join(' + '), c.causas.join(', ')].filter(Boolean).join(' · ') || '–'}</dd>
            <dt>Ação tomada</dt><dd>{c.acoes.join(', ') || '–'}</dd>
            <dt>Resultado</dt><dd>{c.resultado || '–'}{c.referencia_em ? ` em ${brHora(c.referencia_em)}` : ''} · situação atual: {c.situacao}</dd>
            <dt>Sentimento</dt><dd>{c.sentimento_inicio || '–'} → {c.sentimento_fim || '–'}</dd>
            <dt>Responsável</dt><dd>{c.responsavel || '–'}</dd>
          </dl>
          {c.observacao && <blockquote>{c.observacao}</blockquote>}
          <button type="button" className="rs-link no-print" onClick={() => setAbertos((a) => ({ ...a, [c.chave]: !a[c.chave] }))}>{abertos[c.chave] ? '▾ ocultar linha do tempo' : `▸ linha do tempo (${c.linha_do_tempo.length})`}</button>
          {(abertos[c.chave]) && <ol className="rs-timeline">{c.linha_do_tempo.map((e, i) => <li key={i} className={e.tipo}><small>{brHora(e.em)}</small>{e.texto}</li>)}</ol>}
          <label><span className="rs-mini-tit">APRENDIZADO E ENCAMINHAMENTO</span>
            <textarea className="in" rows={2} value={conteudo.aprendizados?.[c.chave] || ''} onChange={(e) => editarAprendizado(c.chave, e.target.value)} placeholder="O que este caso ensina e o que fazer com isso" /></label>
        </article>)}</div> : <div className="rs-vazio">Nenhum caso atendeu aos critérios de destaque nesta semana.</div>}
      </Secao>

        {/* ------------------------------------------------ avaliações críticas e inclusão digital */}
        <Secao n="8A" titulo="Avaliações críticas · nota final de 0 a 3" sub="Todas as tratativas com sentimento no fim de 0 a 3 registradas na semana. Sem limite de casos; conclusão operacional não comprova resolução.">
          <div className="rs-funil-lado"><div><b>{num(dados.avaliacoes_criticas?.length || 0)}</b><span>avaliações finais de 0 a 3</span></div></div>
          {(dados.avaliacoes_criticas || []).length ? <div className="rs-casos">{dados.avaliacoes_criticas.map((c) => <article className="rs-caso" key={c.registro_id} style={{ borderLeft: '4px solid #c83232' }}>
            <div className="rs-caso-topo"><span className="rs-tag">NOTA FINAL {c.nota_final}/5</span><b>Contrato {c.contrato}</b><small>{c.cidade || 'Cidade não informada'} · {c.responsavel || 'Responsável não informado'}</small></div>
            <p className="rs-caso-motivo">{c.observacao || 'Sem observação registrada.'}</p>
            <dl><dt>Causa</dt><dd>{c.causas.join(', ') || 'Não informada'}</dd><dt>Ações</dt><dd>{c.acoes.join(', ') || 'Não informadas'}</dd><dt>Resultado</dt><dd>{c.resultado || 'Não informado'}</dd><dt>Situação</dt><dd>{c.situacao}{c.retorno ? ` · retorno ${br(c.retorno)}` : ''}</dd></dl>
            <button type="button" className="rs-link no-print" onClick={() => setAbertos((a) => ({ ...a, [`crit-${c.registro_id}`]: !a[`crit-${c.registro_id}`] }))}>{abertos[`crit-${c.registro_id}`] ? '▾ ocultar histórico' : `▸ histórico (${c.linha_do_tempo.length})`}</button>
            {abertos[`crit-${c.registro_id}`] && <ol className="rs-timeline">{c.linha_do_tempo.map((e, i) => <li key={i} className={e.tipo}><small>{brHora(e.em)}</small>{e.texto}</li>)}</ol>}
          </article>)}</div> : <div className="rs-vazio">Nenhuma avaliação final de 0 a 3 registrada nesta semana.</div>}
        </Secao>
        <Secao n="8B" titulo="Orientação App e acessibilidade digital" sub="Volume de suporte ao uso do aplicativo, dificuldades registradas e oportunidades de atendimento assistido.">
          <div className="rs-funil-lado">
            <div><b>{num(dados.orientacao_app?.tratativas || 0)}</b><span>tratativas com Orientação App</span></div>
            <div><b>{num(dados.orientacao_app?.clientes || 0)}</b><span>clientes únicos orientados</span></div>
            <div><b>{pct(dados.orientacao_app?.participacao_pct)}</b><span>participação nas tratativas</span></div>
            <div><b>{num(dados.orientacao_app?.em_acompanhamento || 0)}</b><span>tratativas em acompanhamento</span></div>
          </div>
          <p className="rs-nota">{dados.orientacao_app?.nota_metodologica || 'Sem dados de faixa etária disponíveis para este relatório.'}</p>
          <p className="rs-ajuda">Leitura qualitativa: dificuldades com instalação, acesso, faturas e suporte digital podem exigir atendimento guiado, especialmente para clientes com menor familiaridade tecnológica. A participação de idosos precisa ser comprovada com dados etários antes de ser quantificada.</p>
          <Tabela colunas={[{k:'nome',t:'Causas registradas'}, {k:'qtd',t:'Ocorrências',num:true}]} linhas={dados.orientacao_app?.causas || []} vazio="Nenhuma causa registrada nas orientações da semana." />
          <Tabela colunas={[{k:'contrato',t:'Contrato'}, {k:'resultado',t:'Contato'}, {k:'causas',t:'Dificuldades',f:(x)=>x.causas.join(', ') || 'Não informadas'}, {k:'situacao',t:'Situação'}, {k:'observacao',t:'Registro'}]} linhas={dados.orientacao_app?.casos || []} vazio="Nenhuma Orientação App registrada na semana." />
        </Secao>
      {/* ------------------------------------------------ 09 insights */}
      <Secao n={9} titulo="Insights automáticos" sub="Observação, evidência, implicação e ação. Confiança: Alta ≥ 30 casos · Média 10–29 · Baixa < 10.">
        <div className="rs-insights">{(dados.insights || []).map((i, k) => <div className={`rs-insight ${i.nivel}`} key={k}>
          <div className="rs-insight-topo"><span>{NIVEL[i.nivel] || 'LEITURA'}</span><em>Confiança: {i.confianca}</em></div>
          <b>{i.titulo}</b>
          <p><strong>Evidência:</strong> {i.evidencia}</p>
          <p><strong>Implicação:</strong> {i.implicacao}</p>
          <p><strong>Ação sugerida:</strong> {i.acao}</p>
          <button type="button" className="rs-link no-print" onClick={() => { editar('plano', [...conteudo.plano, { ...novaAcao(), acao: i.acao, origem: i.titulo }]); onAvisar?.('Ação adicionada ao plano') }}>+ levar para o plano de ação</button>
        </div>)}</div>
      </Secao>

      {/* ------------------------------------------------ 10 equipe */}
      <Secao n={10} titulo="Leitura por responsável" sub="Para apoiar a distribuição da fila, não para ranquear pessoas. Volumes diferentes geram percentuais pouco comparáveis.">
        <Tabela colunas={[
          { k: 'nome', t: 'Responsável' }, { k: 'qtd', t: 'Tratativas', num: true }, { k: 'clientes', t: 'Clientes', num: true },
          { k: 'tentativas', t: 'Tentativas', num: true }, { k: 'contato_pct', t: 'Contato efetivo', num: true, f: (x) => pct(x.contato_pct) },
          { k: 'concluidas', t: 'Concluídas', num: true }, { k: 'delta_sentimento', t: 'Δ sentimento', num: true, f: (x) => sinal(x.delta_sentimento, 2) },
        ]} linhas={dados.equipe || []} />
      </Secao>

      {/* ------------------------------------------------ 11 plano */}
      <Secao n={11} titulo="Plano de ação" sub="Toda ação com responsável, prazo e indicador de sucesso."
        acao={<div className="rs-botoes no-print"><button type="button" className="btn" onClick={importarPendentes}>↧ PENDENTES DA SEMANA ANTERIOR</button><button type="button" className="btn" onClick={() => editar('plano', [...conteudo.plano, novaAcao()])}>+ NOVA AÇÃO</button></div>}>
        {conteudo.plano.length ? <div className="rs-tabela-wrap"><table className="rs-tabela rs-plano"><thead><tr><th>Ação</th><th>Origem</th><th>Responsável</th><th>Prazo</th><th>Indicador de sucesso</th><th>Status</th><th className="no-print" /></tr></thead>
          <tbody>{conteudo.plano.map((a) => <tr key={a.id}>
            <td><textarea className="in" rows={2} value={a.acao} onChange={(e) => editarAcao(a.id, 'acao', e.target.value)} /></td>
            <td><input className="in" value={a.origem} onChange={(e) => editarAcao(a.id, 'origem', e.target.value)} /></td>
            <td><input className="in" value={a.responsavel} onChange={(e) => editarAcao(a.id, 'responsavel', e.target.value)} /></td>
            <td><input className="in" type="date" value={a.prazo} onChange={(e) => editarAcao(a.id, 'prazo', e.target.value)} /></td>
            <td><input className="in" value={a.indicador} onChange={(e) => editarAcao(a.id, 'indicador', e.target.value)} /></td>
            <td><select className={`in rs-st ${a.status === 'Concluída' ? 'ok' : a.status === 'Em andamento' ? 'and' : ''}`} value={a.status} onChange={(e) => editarAcao(a.id, 'status', e.target.value)}>{STATUS_ACAO.map((s) => <option key={s}>{s}</option>)}</select></td>
            <td className="no-print"><button type="button" className="rs-x" title="Remover ação" onClick={() => editar('plano', conteudo.plano.filter((x) => x.id !== a.id))}>✕</button></td>
          </tr>)}</tbody></table></div> : <div className="rs-vazio">Nenhuma ação registrada. Use os insights acima ou adicione manualmente.</div>}
        {(dados.analise_anterior?.conteudo?.plano || []).length > 0 && <>
          <span className="rs-mini-tit">ACOMPANHAMENTO · PLANO DA SEMANA ANTERIOR</span>
          <Tabela colunas={[{ k: 'acao', t: 'Ação' }, { k: 'responsavel', t: 'Responsável' }, { k: 'prazo', t: 'Prazo', f: (x) => br(x.prazo) }, { k: 'status', t: 'Status registrado' }]} linhas={dados.analise_anterior.conteudo.plano} />
        </>}
        <label className="rs-obs"><span className="rs-mini-tit">OBSERVAÇÕES GERAIS DA SEMANA</span>
          <textarea className="in" rows={3} value={conteudo.observacoes} onChange={(e) => editar('observacoes', e.target.value)} placeholder="Contexto que explica os números: feriados, mudança de processo, instabilidade de sistema…" /></label>
      </Secao>

      {/* ------------------------------------------------ 12 qualidade */}
      <Secao n={12} titulo="Qualidade dos dados e limitações" sub="O que pode distorcer a leitura desta semana.">
        <Tabela colunas={[{ k: 'item', t: 'Verificação' }, { k: 'qtd', t: 'Registros', num: true }, { k: 'pct', t: '%', num: true, f: (x) => pct(x.pct) }, { k: 'base', t: 'Sobre' }, { k: 'impacto', t: 'Impacto na análise' }]}
          linhas={dados.qualidade || []} />
        <ul className="rs-lista rs-limites">
          <li><b>Base de clientes:</b> {dados.base?.disponivel ? `carregada em ${dados.base.carregado_em || '–'}; churn recente pode ainda não constar.` : `indisponível (${dados.base?.erro || 'sem detalhes'}); território, cidade e churn não foram cruzados.`}</li>
          <li><b>Viés de seleção:</b> clientes tratados são priorizados por risco; comparações com a base não são causais.</li>
          <li><b>Categorias:</b> tratativas antigas sem categoria têm a categoria inferida pela causa raiz.</li>
          <li><b>Amostra:</b> {num(m.tratativas)} tratativa(s) na semana{dados.amostra_pequena ? ', abaixo do mínimo de 30; leia os percentuais como indicativos.' : '.'}</li>
        </ul>
      </Secao>

      {/* ------------------------------------------------ rodapé de salvamento */}
      <div className="card rs-salvar no-print">
        <div><b>{alterado ? 'Há alterações não salvas' : 'Análise sincronizada'}</b><small>Resumo, status, aprendizados e plano de ação ficam salvos no MySQL por semana{territorio || responsavel ? ' e por filtro' : ''}.</small></div>
        <select className="in" value={autor} onChange={(e) => setAutor(e.target.value)} aria-label="Quem está salvando"><option value="">QUEM ESTÁ SALVANDO?</option>{RESPONSAVEIS.map((r) => <option key={r}>{r}</option>)}</select>
        <button type="button" className="btn red" disabled={salvando || !alterado} onClick={salvar}>{salvando ? 'SALVANDO…' : '✓ SALVAR ANÁLISE'}</button>
      </div>

      <details className="card rs-email no-print"><summary>PRÉVIA DO RESUMO PARA E-MAIL</summary><textarea readOnly rows={16} value={textoEmail} /></details>
      {statusAtual && <div className="print-only rs-print-status">Status do piloto: {statusAtual.rotulo}</div>}
    </>}
  </section>
}

// ============================================================ aba principal
// Central única de relatórios:
// FECHAMENTO DETALHADO (padrão) · caso a caso, padrão de prestação de contas.
// RESUMO DO DIA · KPIs do dia (ou todo o período), insights e texto para e-mail.
// ANÁLISE SEMANAL · indicadores, tendências, insights e plano de ação.
const MODOS = [
  { id: 'fechamento', rotulo: '◎ FECHAMENTO DETALHADO' },
  { id: 'resumo', rotulo: '◷ RESUMO DO DIA' },
  { id: 'analise', rotulo: '▤ ANÁLISE SEMANAL' },
]
export default function RelatorioSemanal({ territorio = '', versao = 0, onAvisar }) {
  const [modo, setModo] = useState(() => {
    try { return MODOS.some((m) => m.id === localStorage.getItem('relatorio:modo')) ? localStorage.getItem('relatorio:modo') : 'fechamento' } catch { return 'fechamento' }
  })
  const trocar = (id) => { setModo(id); try { localStorage.setItem('relatorio:modo', id) } catch { /* sem armazenamento */ } }
  return <>
    <div className="fx-modos no-print" role="tablist" aria-label="Tipo de relatório">
      {MODOS.map((m) => <button key={m.id} type="button" role="tab" aria-selected={modo === m.id} className={modo === m.id ? 'on' : ''} onClick={() => trocar(m.id)}>{m.rotulo}</button>)}
    </div>
    {modo === 'fechamento' && <FechamentoResponsavel territorio={territorio} onAvisar={onAvisar} />}
    {modo === 'resumo' && <ResumoDia versao={versao} onAvisar={onAvisar} />}
    {modo === 'analise' && <AnaliseSemanal territorio={territorio} onAvisar={onAvisar} />}
  </>
}
