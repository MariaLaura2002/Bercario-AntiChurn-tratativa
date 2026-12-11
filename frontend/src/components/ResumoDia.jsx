import { useEffect, useMemo, useState } from 'react'
import { api } from '../services/api.js'

const RESPONSAVEIS = ['MARIA LAURA DA SILVA DO PRADO', 'ROBERTA VIEIRA RUBIN', 'GABRIELA GARCIA']
const hojeLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10) }
const dataRegistro = (x) => String(x.registrado_em || '').slice(0, 10)
const lista = (v) => Array.isArray(v) ? v : v ? [v] : []
const pct = (n, total) => total ? (n / total) * 100 : 0
const pctTxt = (n, total) => `${pct(n, total).toFixed(1).replace('.', ',')}%`
const formatoData = (iso) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR') : '–'
const diaAnterior = (iso) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10) }
const contagem = (itens, campo) => {
  const mapa = new Map()
  itens.flatMap((x) => lista(x[campo])).filter(Boolean).forEach((v) => mapa.set(v, (mapa.get(v) || 0) + 1))
  return [...mapa].sort((a, b) => b[1] - a[1])
}
const tratado = (x) => {
  const a = lista(x.acoes).map((v) => String(v).toLowerCase())
  return a.length > 0 && a.every((v) => v.includes('orientação') || v.includes('orientacao') || v.includes('só escuta') || v.includes('so escuta') || v.includes('apenas escutar'))
}
const consolidar = (itens) => {
  const total = itens.length
  const efetivos = itens.filter((x) => ['Falou com titular', 'Falou c/ terceiro'].includes(x.resultado)).length
  const semSucesso = itens.filter((x) => ['Não atendeu', 'Nº inválido', 'Número inválido'].includes(x.resultado)).length
  const retornos = itens.filter((x) => x.resultado === 'Pediu retorno' || x.data_retorno).length
  const finalizados = itens.filter((x) => !String(x.data_retorno || '').trim()).length
  const encerradosComContato = itens.filter((x) => !String(x.data_retorno || '').trim() && ['Falou com titular', 'Falou c/ terceiro'].includes(x.resultado)).length
  const encerradosSemContato = itens.filter((x) => !String(x.data_retorno || '').trim() && ['Não atendeu', 'Nº inválido', 'Número inválido'].includes(x.resultado)).length
  const sentimentos = itens.filter((x) => Number(x.sentimento_inicio) && Number(x.sentimento_fim))
  const inicio = sentimentos.length ? sentimentos.reduce((s, x) => s + Number(x.sentimento_inicio), 0) / sentimentos.length : 0
  const fim = sentimentos.length ? sentimentos.reduce((s, x) => s + Number(x.sentimento_fim), 0) / sentimentos.length : 0
  return { total, efetivos, semSucesso, retornos, finalizados, encerradosComContato, encerradosSemContato, pendentes: Math.max(0, total - finalizados), inicio, fim, causas: contagem(itens, 'causas'), acoes: contagem(itens, 'acoes'), resultados: contagem(itens, 'resultado'), responsaveis: contagem(itens, 'responsavel_tratamento') }
}
const variacao = (atual, anterior) => anterior ? ((atual - anterior) / anterior) * 100 : atual ? 100 : 0
const variacaoTxt = (atual, anterior) => `${variacao(atual, anterior) >= 0 ? '+' : ''}${variacao(atual, anterior).toFixed(1).replace('.', ',')}%`

function Kpi({ titulo, valor, detalhe, atual, anterior, tom = 'azul', comparar = true }) {
  const v = variacao(atual, anterior)
  return <div className={`card dash-kpi ${tom}`}><div className="dash-kpi-head"><span>{titulo}</span><i /></div><b>{valor}</b><div className="dash-kpi-foot"><small>{detalhe}</small>{comparar && <em className={v >= 0 ? 'up' : 'down'}>{variacaoTxt(atual, anterior)} vs. dia anterior</em>}</div></div>
}

export default function ResumoDia({ versao = 0, onAvisar }) {
  const [data, setData] = useState(hojeLocal())
  const [todoPeriodo, setTodoPeriodo] = useState(false)
  const [responsavel, setResponsavel] = useState('')
  const [registros, setRegistros] = useState([])
  const [reaberturas, setReaberturas] = useState([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState(false)
  const [calendarioAberto, setCalendarioAberto] = useState(false)
  const [mesCalendario, setMesCalendario] = useState(() => { const d = new Date(`${hojeLocal()}T12:00:00`); return new Date(d.getFullYear(), d.getMonth(), 1) })

  const carregarReaberturas = async () => {
    try {
      const resp = await fetch('/api/reaberturas')
      setReaberturas(resp.ok ? await resp.json() : [])
    } catch { setReaberturas([]) }
  }
  const carregar = async () => { setLoading(true); setErro(''); try { setRegistros(await api.tratativas()); await carregarReaberturas() } catch (e) { setErro(e.message || 'Não foi possível carregar as tratativas.') } finally { setLoading(false) } }
  useEffect(() => { carregar() }, [versao])

  const filtrar = (d) => registros.filter((x) => (d === null || dataRegistro(x) === d) && (!responsavel || x.responsavel_tratamento === responsavel))
  const dia = useMemo(() => filtrar(todoPeriodo ? null : data), [registros, data, responsavel, todoPeriodo])
  const anterior = useMemo(() => todoPeriodo ? [] : filtrar(diaAnterior(data)), [registros, data, responsavel, todoPeriodo])
  const datasRegistros = useMemo(() => registros.filter((x) => !responsavel || x.responsavel_tratamento === responsavel).map(dataRegistro).filter(Boolean).sort(), [registros, responsavel])
  const rotuloPeriodo = todoPeriodo
    ? (datasRegistros.length ? `${formatoData(datasRegistros[0])} a ${formatoData(datasRegistros[datasRegistros.length - 1])}` : 'todo o período')
    : formatoData(data)
  const diasComRegistro = new Set(datasRegistros).size
  const filtrarReab = (d) => reaberturas.filter((x) => (d === null || String(x.reaberto_em || '').slice(0, 10) === d) && (!responsavel || x.responsavel === responsavel))
  const reabDia = useMemo(() => filtrarReab(todoPeriodo ? null : data), [reaberturas, data, responsavel, todoPeriodo])
  const reabAnterior = useMemo(() => todoPeriodo ? [] : filtrarReab(diaAnterior(data)), [reaberturas, data, responsavel, todoPeriodo])
  const diasReab = reabDia.map((x) => Number(x.dias_apos_conclusao)).filter((n) => Number.isFinite(n))
  const mediaDiasReab = diasReab.length ? diasReab.reduce((s, n) => s + n, 0) / diasReab.length : null
  // Taxa de reabertura: clientes que voltaram ÷ clientes que tiveram caso concluído (visão acumulada).
  const clientesConcluidos = new Set(registros.filter((x) => !String(x.data_retorno || '').trim() && (!responsavel || x.responsavel_tratamento === responsavel)).map((x) => String(x.chv_ctr_ibge)))
  const clientesReabertos = new Set(reaberturas.filter((x) => !responsavel || x.responsavel === responsavel).map((x) => String(x.chv_ctr_ibge)))
  const taxaReabertura = pctTxt(clientesReabertos.size, clientesConcluidos.size)
  const detalheReab = todoPeriodo
    ? `${taxaReabertura} dos clientes concluídos${mediaDiasReab !== null ? ` · média ${mediaDiasReab.toFixed(1).replace('.', ',')} dia(s)` : ''}`
    : (mediaDiasReab !== null ? `média ${mediaDiasReab.toFixed(1).replace('.', ',')} dia(s) após conclusão` : 'retornos após conclusão')
  const resumo = useMemo(() => consolidar(dia), [dia])
  const resumoAnterior = useMemo(() => consolidar(anterior), [anterior])
  const top = (arr, limite = 3) => arr.slice(0, limite).map(([nome, qtd]) => `${nome} (${qtd})`).join(', ') || 'sem registros'
  const alertas = [
    resumo.semSucesso > 0 && `${resumo.semSucesso} contato(s) sem sucesso precisam de nova estratégia ou tentativa.`,
    resumo.retornos > 0 && `${resumo.retornos} retorno(s) solicitado(s) ou agendado(s) exigem acompanhamento.`,
    resumo.pendentes > 0 && `${resumo.pendentes} tratativa(s) não foram classificadas como finalizadas.`,
    resumo.efetivos && pct(resumo.efetivos, resumo.total) < 60 && `Contato efetivo em ${pctTxt(resumo.efetivos, resumo.total)}, abaixo do patamar operacional de 60%.`,
  ].filter(Boolean)
  const taxaEncerramento = pct(resumo.finalizados, resumo.total)
  const taxaEncerramentoComContato = pct(resumo.encerradosComContato, resumo.total)
  const taxaRetorno = pct(resumo.retornos, resumo.total)
  const ganhoSentimento = resumo.inicio ? resumo.fim - resumo.inicio : 0
  const responsaveisAtivos = resumo.responsaveis.filter(([, qtd]) => qtd > 0).length
  const mediaPorResponsavel = responsaveisAtivos ? resumo.total / responsaveisAtivos : 0
  const basePequena = resumo.total > 0 && resumo.total < 20
  const diagnosticoPiloto = resumo.total === 0
    ? 'Ainda não há registros no recorte selecionado para avaliar o piloto.'
    : resumo.efetivos / resumo.total >= 0.7
      ? `O piloto alcançou ${pctTxt(resumo.efetivos, resumo.total)} de contato efetivo e já demonstra capacidade de organizar e rastrear a atuação.`
      : `O piloto já gera rastreabilidade, com oportunidade de ampliar o contato efetivo, atualmente em ${pctTxt(resumo.efetivos, resumo.total)}.`
  const evidencias = [
    { titulo: 'ALCANCE DO PILOTO', valor: `${resumo.total}`, texto: `tratativas trabalhadas por ${responsaveisAtivos || 0} responsável(is) ativo(s)` },
    { titulo: 'CONTATO EFETIVO', valor: pctTxt(resumo.efetivos, resumo.total), texto: `${resumo.efetivos} de ${resumo.total} tentativas com contato` },
    { titulo: 'ENCERRAMENTO COM CONTATO', valor: `${taxaEncerramentoComContato.toFixed(1).replace('.', ',')}%`, texto: `${resumo.encerradosComContato} encerrada(s) após contato efetivo` },
    { titulo: 'EXPERIÊNCIA DO CLIENTE', valor: resumo.inicio ? `${ganhoSentimento >= 0 ? '+' : ''}${ganhoSentimento.toFixed(1).replace('.', ',')}` : '–', texto: resumo.inicio ? 'ponto de evolução média do sentimento' : 'sem avaliações suficientes' },
  ]
  const oportunidades = [
    resumo.encerradosSemContato > 0 && `${resumo.encerradosSemContato} tratativa(s) foram encerradas sem contato efetivo. Vale avaliar nova tentativa ou uma regra específica para esses casos.`,
    resumo.retornos > 0 && `${resumo.retornos} tratativa(s) seguem em acompanhamento com data de retorno.`,
    resumo.causas[0] && `${resumo.causas[0][0]} lidera as causas ${todoPeriodo ? 'do período' : 'do dia'}, com ${resumo.causas[0][1]} ocorrência(s), indicando tema prioritário para atuação preventiva.`,
    resumo.acoes[0] && `${resumo.acoes[0][0]} foi a ação mais aplicada, com ${resumo.acoes[0][1]} registro(s).`,
    reabDia.length > 0 && `${reabDia.length} cliente(s) voltaram após o caso ser concluído${mediaDiasReab !== null ? `, em média ${mediaDiasReab.toFixed(1).replace('.', ',')} dia(s) depois` : ''}. Vale revisar se a solução foi efetiva nesses casos.`,
    basePequena && `O recorte possui ${resumo.total} tratativa(s). O resultado é indicativo e ainda não representa uma tendência consolidada.`,
  ].filter(Boolean)

  const assunto = todoPeriodo ? `Consolidado das tratativas | ${rotuloPeriodo}` : `Fechamento diário das tratativas | ${formatoData(data)}`
  const textoEmail = `Piloto Berçário AntiChurn – ${todoPeriodo ? `Consolidado de ${rotuloPeriodo} (${diasComRegistro} dia(s) com registro)` : `Fechamento de ${formatoData(data)}`}

No recorte analisado, o piloto registrou ${resumo.total} tratativas${responsavel ? ` sob responsabilidade de ${responsavel}` : ''}, com ${resumo.efetivos} contatos efetivos (${pctTxt(resumo.efetivos, resumo.total)}). Foram encerradas ${resumo.finalizados} tratativas sem agendamento de retorno (${taxaEncerramento.toFixed(1).replace('.', ',')}%), sendo ${resumo.encerradosComContato} com contato efetivo e ${resumo.encerradosSemContato} sem contato.

${diagnosticoPiloto}

Evidências do piloto:
• ${responsaveisAtivos} responsável(is) ativo(s), com média de ${mediaPorResponsavel.toFixed(1).replace('.', ',')} tratativas por responsável;
• ${resumo.encerradosComContato} encerramento(s) após contato efetivo;
• ${resumo.retornos} caso(s) mantido(s) em acompanhamento com data de retorno;
• ${reabDia.length} caso(s) reaberto(s) após conclusão (taxa acumulada de reabertura: ${taxaReabertura});
• ${resumo.inicio ? `evolução média do sentimento de ${resumo.inicio.toFixed(1).replace('.', ',')} para ${resumo.fim.toFixed(1).replace('.', ',')} (${ganhoSentimento >= 0 ? '+' : ''}${ganhoSentimento.toFixed(1).replace('.', ',')} ponto);` : 'avaliação de sentimento ainda sem volume suficiente;'}
• principais causas: ${top(resumo.causas)};
• principais ações: ${top(resumo.acoes)}.

Oportunidades observadas:
${oportunidades.length ? oportunidades.map((x) => `• ${x}`).join('\n') : '• Nenhum ponto crítico identificado no recorte.'}

O piloto já permite centralizar a atuação, dar visibilidade às pendências, evitar sobreposição de atendimento e transformar as tratativas em indicadores objetivos para decisão. ${todoPeriodo ? 'A visão consolidada permite acompanhar a evolução do piloto desde o início; os resultados devem seguir sendo monitorados' : 'Os resultados devem ser acompanhados ao longo de mais dias'} para consolidar tendência e medir evolução com uma base maior.`
  const copiar = async (texto, msg) => { await navigator.clipboard.writeText(texto); setCopiado(true); onAvisar?.(msg); setTimeout(() => setCopiado(false), 1800) }
  const diasCalendario = useMemo(() => {
    const ano = mesCalendario.getFullYear(), mes = mesCalendario.getMonth()
    const inicio = new Date(ano, mes, 1), fim = new Date(ano, mes + 1, 0)
    const dias = []
    for (let i = 0; i < inicio.getDay(); i++) dias.push(null)
    for (let d = 1; d <= fim.getDate(); d++) dias.push(new Date(ano, mes, d))
    return dias
  }, [mesCalendario])
  const selecionarData = (d) => {
    const local = new Date(d); local.setMinutes(local.getMinutes() - local.getTimezoneOffset())
    setData(local.toISOString().slice(0, 10)); setTodoPeriodo(false); setCalendarioAberto(false)
  }
  const abrirCalendario = () => {
    const atual = new Date(`${data}T12:00:00`)
    setMesCalendario(new Date(atual.getFullYear(), atual.getMonth(), 1)); setCalendarioAberto((v) => !v)
  }

  return <section className="dash-resumo">
    <div className="card dash-header"><div><span>PAINEL OPERACIONAL</span><h2>{todoPeriodo ? 'Consolidado de todo o período' : 'Fechamento diário das tratativas'}</h2><p>Indicadores, tendências e recorte pronto para comunicação.</p></div><div className="dash-filtros"><label className="dash-date-filter"><span>PERÍODO DO FECHAMENTO</span><div className="dash-date-wrap"><button type="button" className={`dash-date-control ${calendarioAberto ? 'open' : ''}`} onClick={abrirCalendario}><span className="dash-calendar" aria-hidden="true">▣</span><b>{todoPeriodo ? 'TODO O PERÍODO' : formatoData(data)}</b><em>⌄</em></button>{calendarioAberto && <div className="mini-calendar"><div className="mini-calendar-head"><button type="button" onClick={() => setMesCalendario(new Date(mesCalendario.getFullYear(), mesCalendario.getMonth() - 1, 1))}>‹</button><b>{mesCalendario.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b><button type="button" onClick={() => setMesCalendario(new Date(mesCalendario.getFullYear(), mesCalendario.getMonth() + 1, 1))}>›</button></div><div className="mini-calendar-week">{['DOM','SEG','TER','QUA','QUI','SEX','SÁB'].map((d) => <span key={d}>{d}</span>)}</div><div className="mini-calendar-days">{diasCalendario.map((d, i) => d ? <button type="button" key={d.toISOString()} className={!todoPeriodo && data === (() => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0,10) })() ? 'selected' : ''} onClick={() => selecionarData(d)}>{d.getDate()}</button> : <i key={`v-${i}`} />)}</div><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}><button type="button" className="mini-calendar-today" onClick={() => selecionarData(new Date())}>HOJE</button><button type="button" className={`mini-calendar-today ${todoPeriodo ? 'selected' : ''}`} onClick={() => { setTodoPeriodo(true); setCalendarioAberto(false) }}>TODO O PERÍODO</button></div></div>}</div></label><label><span>RESPONSÁVEL</span><select value={responsavel} onChange={(e) => setResponsavel(e.target.value)}><option value="">TODOS</option>{RESPONSAVEIS.map((n) => <option key={n}>{n}</option>)}</select></label><button className="btn" onClick={carregar}>ATUALIZAR</button></div></div>
    {loading && <div className="card estado">Carregando dashboard...</div>}
    {erro && <div className="card estado erro">{erro}<button className="btn" onClick={carregar}>TENTAR NOVAMENTE</button></div>}
    {!loading && !erro && <>
      <div className="dash-kpis"><Kpi titulo="TRATATIVAS" valor={resumo.total} detalhe={todoPeriodo ? `${diasComRegistro} dia(s) com registro` : 'registros no dia'} atual={resumo.total} anterior={resumoAnterior.total} comparar={!todoPeriodo}/><Kpi titulo="CONTATO EFETIVO" valor={pctTxt(resumo.efetivos, resumo.total)} detalhe={`${resumo.efetivos} contatos`} atual={resumo.efetivos} anterior={resumoAnterior.efetivos} tom="verde" comparar={!todoPeriodo}/><Kpi titulo="SEM SUCESSO" valor={resumo.semSucesso} detalhe={pctTxt(resumo.semSucesso, resumo.total)} atual={resumo.semSucesso} anterior={resumoAnterior.semSucesso} tom="amarelo" comparar={!todoPeriodo}/><Kpi titulo="ENCERRADOS SEM RETORNO" valor={resumo.finalizados} detalhe={pctTxt(resumo.finalizados, resumo.total)} atual={resumo.finalizados} anterior={resumoAnterior.finalizados} tom="roxo" comparar={!todoPeriodo}/><Kpi titulo="RETORNOS" valor={resumo.retornos} detalhe="solicitados/agendados" atual={resumo.retornos} anterior={resumoAnterior.retornos} tom="ciano" comparar={!todoPeriodo}/><Kpi titulo="SENTIMENTO" valor={resumo.inicio ? `${resumo.inicio.toFixed(1)} → ${resumo.fim.toFixed(1)}` : '–'} detalhe={resumo.inicio ? `${resumo.fim - resumo.inicio >= 0 ? '+' : ''}${(resumo.fim - resumo.inicio).toFixed(1)} ponto` : 'sem avaliação'} atual={resumo.fim} anterior={resumoAnterior.fim} tom="rosa" comparar={!todoPeriodo}/><Kpi titulo="CASOS REABERTOS" valor={reabDia.length} detalhe={detalheReab} atual={reabDia.length} anterior={reabAnterior.length} tom="laranja" comparar={!todoPeriodo}/></div>

      <div className="dash-main dash-main-clean">
        <div className="card dash-performance">
          <div className="dash-title"><div><span>VISÃO DO FECHAMENTO</span><b>{todoPeriodo ? `Leitura consolidada de ${rotuloPeriodo}` : 'Leitura consolidada do dia selecionado'}</b></div></div>
          <div className="dash-performance-grid">
            <div><span>CONTATO EFETIVO</span><b>{pctTxt(resumo.efetivos, resumo.total)}</b><i><em style={{width: pctTxt(resumo.efetivos, resumo.total)}} /></i><small>{resumo.efetivos} de {resumo.total} tratativas</small></div>
            <div><span>ENCERRAMENTO NO CICLO</span><b>{pctTxt(resumo.finalizados, resumo.total)}</b><i><em style={{width: pctTxt(resumo.finalizados, resumo.total)}} /></i><small>{resumo.finalizados} sem retorno agendado, sendo {resumo.encerradosComContato} com contato efetivo</small></div>
            <div><span>EVOLUÇÃO DO SENTIMENTO</span><b>{resumo.inicio ? `${resumo.inicio.toFixed(1)} → ${resumo.fim.toFixed(1)}` : '–'}</b><i><em style={{width: resumo.fim ? `${(resumo.fim / 5) * 100}%` : '0%'}} /></i><small>{resumo.inicio ? `${resumo.fim - resumo.inicio >= 0 ? '+' : ''}${(resumo.fim - resumo.inicio).toFixed(1)} ponto` : 'sem avaliações suficientes'}</small></div>
          </div>
        </div>
        <div className="card dash-donut-wrap"><div className="dash-title"><span>EFETIVIDADE</span></div><div className="dash-donut" style={{'--pct': `${pct(resumo.efetivos, resumo.total)}%`}}><div><b>{pctTxt(resumo.efetivos, resumo.total)}</b><span>contato efetivo</span></div></div><div className="dash-legend"><span><i className="ok"/>Efetivo {resumo.efetivos}</span><span><i/>Outros {resumo.total - resumo.efetivos}</span></div></div>
      </div>

      <div className="dash-insights">
        {[['PRINCIPAIS CAUSAS', resumo.causas, 'causa'], ['AÇÕES TOMADAS', resumo.acoes, 'acao'], ['POR RESPONSÁVEL', resumo.responsaveis, 'resp']].map(([titulo, arr, cls]) => <div className="card dash-ranking" key={titulo}><div className="dash-title"><span>{titulo}</span></div><div>{arr.slice(0, 6).map(([n, q], i) => <div className="rank-row" key={n}><em>{i + 1}</em><span title={n}>{n}</span><b>{q}</b><i className={cls} style={{width: `${(q / Math.max(1, arr[0]?.[1] || 1)) * 100}%`}}/></div>)}{!arr.length && <p>Sem registros no período.</p>}</div></div>)}
      </div>

      <div className="pilot-story">
        <div className="card pilot-headline"><span>LEITURA EXECUTIVA DO PILOTO</span><h3>{diagnosticoPiloto}</h3><p>Encerramento sem retorno não significa, isoladamente, resolução confirmada. A leitura ganha robustez conforme o volume de dias e tratativas aumenta.</p></div>
        <div className="pilot-evidence">{evidencias.map((item) => <div className="card" key={item.titulo}><span>{item.titulo}</span><b>{item.valor}</b><small>{item.texto}</small></div>)}</div>
        <div className="card pilot-opportunities"><div className="dash-title"><span>OPORTUNIDADES PARA EVOLUÇÃO DO PILOTO</span><b>{oportunidades.length} ponto(s)</b></div>{oportunidades.length ? <ul>{oportunidades.map((item) => <li key={item}>{item}</li>)}</ul> : <div className="dash-ok">✓ Nenhum ponto crítico identificado no recorte.</div>}</div>
      </div>

      <div className="dash-bottom">
        <div className="card dash-alertas"><div className="dash-title"><span>INSIGHTS E PONTOS DE ATENÇÃO</span><b>{alertas.length} alerta(s)</b></div>{alertas.length ? <ul>{alertas.map((a) => <li key={a}>{a}</li>)}</ul> : <div className="dash-ok">✓ Sem alertas relevantes para o recorte selecionado.</div>}</div>
        <div className="card dash-email"><div className="dash-title"><div><span>RESUMO PARA E-MAIL</span><b>{assunto}</b></div><button className="btn" onClick={() => copiar(assunto, 'Assunto copiado')}>COPIAR ASSUNTO</button></div><textarea readOnly value={textoEmail} rows="10"/><div><button className="btn red" onClick={() => copiar(textoEmail, 'Resumo copiado')}>{copiado ? '✓ COPIADO' : 'COPIAR RESUMO'}</button></div></div>
      </div>
    </>}
  </section>
}
