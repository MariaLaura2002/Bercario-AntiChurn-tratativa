// RelatorioSemanal.jsx · Berçário AntiChurn
// Relatório semanal enxuto + e-mail executivo (somente casos críticos: sentimento final <= 3).
// Rota do backend (main.py, linha 521): GET /api/relatorio/semanal?inicio=AAAA-MM-DD[&responsavel][&territorio]
// Estrutura usada: periodo, base, indicadores.{semana,anterior,acumulado}, tendencia, diagnostico.{causas,causa_acao},
//                  avaliacoes_criticas, orientacao_app, insights, equipe, amostra_pequena.

import { useCallback, useEffect, useMemo, useState } from 'react'

const API = ((import.meta.env && import.meta.env.VITE_API_URL) || '').replace(/\/$/, '')
const ROTA_RELATORIO = '/api/relatorio/semanal'
const AMOSTRA_MINIMA = 30
const ASSINATURA = 'Maria Laura'

// ------------------------------------------------------------------ utilidades
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const segunda = (d) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const somaDias = (d, k) => { const x = new Date(d); x.setDate(x.getDate() + k); return x }
const semanaIso = (d) => {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  x.setUTCDate(x.getUTCDate() + 4 - (x.getUTCDay() || 7))
  return Math.ceil(((x - Date.UTC(x.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7)
}
const br = (v) => { if (!v) return ''; const d = v instanceof Date ? v : new Date(String(v).length === 10 ? `${v}T12:00:00` : v); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('pt-BR') }
const brHora = (v) => { if (!v) return ''; const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }
const n = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
const num = (v) => (n(v) === null ? '–' : n(v).toLocaleString('pt-BR'))
const dec = (v) => (n(v) === null ? '–' : n(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }))
const pct = (v) => (n(v) === null ? '–' : `${dec(v)}%`)
const pct0 = (v) => (n(v) === null ? '–' : `${Math.round(n(v))}%`)
const sinal = (v) => (n(v) === null ? '' : `${v > 0 ? '+' : ''}${dec(v)}`)
const lista = (v) => (Array.isArray(v) ? v.filter(Boolean) : String(v || '').split(/[;|]/).map((s) => s.trim()).filter(Boolean))
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const contrato = (chave) => { const c = String(chave || '').trim(); return c.length > 7 ? c.slice(0, -7) : c }
const limpar = (t) => String(t || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()

// Formatos testados para informar a semana ao backend: [nome do parâmetro, formato]
const PARAMS_SEMANA = [['inicio', 'data'], ['semana', 'data'], ['data_inicio', 'data'], ['data', 'data'], ['dt_inicio', 'data'], ['semana', 'iso']]
let paramCache = null

// ------------------------------------------------------------------ estilos
const CSS = `
.rs2{--ac:#e8a33d;--rd:#e5484d;--gr:#3fb27f;--ln:rgba(140,150,170,.28);--sf:rgba(140,150,170,.07);font-size:13px}
.rs2 *{box-sizing:border-box}
.rs2-cab{position:static!important;top:auto!important;z-index:auto!important;display:flex;flex-wrap:wrap;gap:14px;justify-content:space-between;align-items:flex-start;border:1px solid var(--ac);border-radius:10px;padding:16px 18px;background:linear-gradient(90deg,rgba(232,163,61,.10),transparent 60%)}
.rs2-eyebrow{font-family:ui-monospace,Consolas,monospace;font-size:11px;letter-spacing:1.2px;color:var(--ac);font-weight:700}
.rs2-cab h2{margin:6px 0 4px;font-size:22px}
.rs2-cab small{opacity:.75;font-family:ui-monospace,Consolas,monospace}
.rs2-ctrl{display:flex;flex-direction:column;gap:8px;align-items:flex-end}
.rs2-linha{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}
.rs2 button,.rs2 select,.rs2 input,.rs2 textarea{font:inherit;color:inherit;background:var(--sf);border:1px solid var(--ln);border-radius:6px}
.rs2 button{cursor:pointer;padding:7px 12px;font-family:ui-monospace,Consolas,monospace;font-size:11px;font-weight:700;letter-spacing:.6px}
.rs2 button:hover{border-color:var(--ac)}
.rs2 button.rs2-prim{background:#d92d20;border-color:#d92d20;color:#fff}
.rs2 button:disabled{opacity:.45;cursor:not-allowed}
.rs2 select,.rs2 input{padding:6px 9px}
.rs2 select option{color:#111}
.rs2 :focus-visible{outline:2px solid var(--ac);outline-offset:2px}
.rs2-meta{margin:8px 2px 4px;font-family:ui-monospace,Consolas,monospace;font-size:11px;opacity:.8}
.rs2-meta b.alerta{color:var(--ac)}
.rs2-msg{font-size:12px;min-height:16px;margin:0 2px 10px;color:var(--ac)}
.rs2-secao{border:1px solid var(--ln);border-radius:10px;padding:16px 18px;margin-bottom:12px;background:var(--sf)}
.rs2-sec-topo{display:flex;gap:12px;align-items:flex-start;margin-bottom:12px}
.rs2-n{font-family:ui-monospace,Consolas,monospace;color:var(--ac);border:1px solid var(--ac);border-radius:6px;padding:5px 8px;font-weight:700;font-size:12px}
.rs2-sec-topo h3{margin:0;font-size:16px}
.rs2-sec-topo p{margin:3px 0 0;font-size:12px;opacity:.7}
.rs2-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-bottom:12px}
.rs2-kpi{border:1px solid var(--ln);border-radius:8px;padding:10px 12px}
.rs2-kpi b{display:block;font-size:20px;font-family:ui-monospace,Consolas,monospace}
.rs2-kpi span{font-size:11px;opacity:.75}
.rs2-kpi em{display:block;font-style:normal;font-size:11px;margin-top:3px}
.rs2-kpi em.sobe{color:var(--gr)} .rs2-kpi em.desce{color:var(--rd)}
.rs2-kpi.vermelho b{color:var(--rd)}
.rs2 textarea{width:100%;padding:9px 11px;resize:vertical;min-height:64px}
.rs2-pontos{margin:0 0 10px;padding-left:18px}
.rs2-pontos li{margin:3px 0}
.rs2-pontos li.atencao{color:var(--ac)}
.rs2-casos{display:grid;gap:8px}
.rs2-caso{border:1px solid var(--ln);border-left:4px solid var(--rd);border-radius:8px;padding:10px 12px}
.rs2-caso-topo{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rs2-nota{background:var(--rd);color:#fff;border-radius:4px;padding:2px 7px;font-size:11px;font-weight:700;font-family:ui-monospace,Consolas,monospace}
.rs2-caso-topo small{opacity:.7}
.rs2-caso dl{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;margin:8px 0 0}
.rs2-caso dt{opacity:.65;font-size:12px}
.rs2-caso dd{margin:0}
.rs2-link{background:none!important;border:none!important;color:var(--ac)!important;padding:4px 0!important;margin-top:4px}
.rs2-tl{margin:6px 0 0;padding-left:18px;font-size:12px}
.rs2-tl small{opacity:.65;margin-right:6px}
.rs2-tab{width:100%;border-collapse:collapse;font-size:12px}
.rs2-tab th,.rs2-tab td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--ln);vertical-align:top}
.rs2-tab th{font-family:ui-monospace,Consolas,monospace;font-size:10px;letter-spacing:.8px;opacity:.7}
.rs2-tab td.num,.rs2-tab th.num{text-align:right}
.rs2-scroll{overflow-x:auto}
.rs2-vazio{padding:12px;border:1px dashed var(--ln);border-radius:8px;opacity:.85}
.rs2-aviso{padding:12px;border:1px solid var(--rd);border-radius:8px;margin-bottom:12px}
.rs2-nota-met{font-size:12px;opacity:.75;margin:8px 0}
.rs2-ins{border-left:3px solid var(--ac);padding:6px 10px;margin:6px 0}
.rs2-ins.alerta{border-left-color:var(--rd)} .rs2-ins.positivo{border-left-color:var(--gr)}
.rs2-ins small{opacity:.7}
.rs2-preview{background:#fff;border-radius:8px;padding:16px;overflow-x:auto}
@media (max-width:640px){.rs2-ctrl{align-items:stretch}.rs2-linha{justify-content:flex-start}}
@media print{.rs2 .no-print{display:none!important}.rs2-secao{break-inside:avoid}}
`

// ------------------------------------------------------------------ componentes base
function Secao({ n: numero, titulo, sub, children }) {
  return (
    <section className="rs2-secao">
      <div className="rs2-sec-topo">
        <span className="rs2-n">{String(numero).padStart(2, '0')}</span>
        <div><h3>{titulo}</h3>{sub && <p>{sub}</p>}</div>
      </div>
      {children}
    </section>
  )
}

function Tabela({ colunas, linhas, vazio, limite = 5 }) {
  const [todas, setTodas] = useState(false)
  if (!linhas?.length) return <div className="rs2-vazio">{vazio}</div>
  const visiveis = todas ? linhas : linhas.slice(0, limite)
  return (
    <>
      <div className="rs2-scroll">
        <table className="rs2-tab">
          <thead><tr>{colunas.map((c) => <th key={c.k} className={c.num ? 'num' : ''}>{c.t}</th>)}</tr></thead>
          <tbody>
            {visiveis.map((l, i) => (
              <tr key={i}>{colunas.map((c) => <td key={c.k} className={c.num ? 'num' : ''}>{c.f ? c.f(l) : (l[c.k] ?? '–')}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      {linhas.length > limite && (
        <button type="button" className="rs2-link no-print" onClick={() => setTodas((t) => !t)}>
          {todas ? '▾ mostrar menos' : `▸ ver todos (${linhas.length})`}
        </button>
      )}
    </>
  )
}

function Variacao({ v, sufixo = ' p.p.', texto = 'vs semana anterior' }) {
  if (n(v) === null || v === 0) return null
  return <em className={v > 0 ? 'sobe' : 'desce'}>{v > 0 ? '▲' : '▼'} {sinal(v)}{sufixo} {texto}</em>
}

// ------------------------------------------------------------------ relatório
export default function RelatorioSemanal({ territorio = '' }) {
  // O report é sempre da última semana fechada.
  const [inicio, setInicio] = useState(() => somaDias(segunda(new Date()), -7))
  const [responsavel, setResponsavel] = useState('')
  const [dados, setDados] = useState(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [msg, setMsg] = useState('')
  const [abertos, setAbertos] = useState({})
  const [conclusao, setConclusao] = useState('')
  const [preview, setPreview] = useState(false)
  const [equipe, setEquipe] = useState([])

  const fim = somaDias(inicio, 6)
  const inicioIso = isoLocal(inicio)
  const semana = semanaIso(inicio)
  const chaveConclusao = `rs2-conclusao-${inicioIso}-${responsavel || 'equipe'}`

  const carregar = useCallback(async () => {
    setCarregando(true); setErro(''); setMsg('')
    try {
      // O backend pode nomear o parâmetro da semana de formas diferentes.
      // Tenta cada formato e só aceita a resposta cujo periodo.inicio bate com a semana escolhida.
      const tentativas = paramCache ? [paramCache] : PARAMS_SEMANA
      let corpo = null; let ultimoErro = ''
      for (const [nome, formato] of tentativas) {
        const q = new URLSearchParams({ [nome]: formato === 'iso' ? semanaIso(inicio) : inicioIso })
        if (responsavel) q.set('responsavel', responsavel)
        if (territorio) q.set('territorio', territorio)
        const r = await fetch(`${API}${ROTA_RELATORIO}?${q}`)
        const c = await r.json().catch(() => ({}))
        if (!r.ok) { ultimoErro = Array.isArray(c.detail) ? `parâmetro ${nome} recusado` : (c.detail || `Erro ${r.status}`); continue }
        if (c?.periodo?.inicio === inicioIso) { paramCache = [nome, formato]; corpo = c; break }
        ultimoErro = `o backend devolveu a semana ${br(c?.periodo?.inicio)} em vez de ${br(inicioIso)}`
      }
      if (!corpo) throw new Error(`${ultimoErro}. O backend não aceitou a semana escolhida. Envie as linhas 521 a 541 do main.py.`)
      setDados(corpo)
      const nomes = (Array.isArray(corpo.equipe) ? corpo.equipe : [])
        .map((x) => (typeof x === 'string' ? x : x?.nome || x?.responsavel)).filter(Boolean)
      if (nomes.length) setEquipe((e) => [...new Set([...e, ...nomes])].sort())
    } catch (e) {
      setDados(null)
      setErro(`Não foi possível carregar o relatório: ${e.message}`)
    } finally {
      setCarregando(false)
    }
  }, [inicioIso, responsavel, territorio])

  useEffect(() => { carregar() }, [carregar])
  useEffect(() => { setConclusao(window.localStorage.getItem(chaveConclusao) || '') }, [chaveConclusao])
  useEffect(() => { try { window.localStorage.setItem(chaveConclusao, conclusao) } catch { /* sem armazenamento */ } }, [chaveConclusao, conclusao])

  // ----------------------------------------------------------- dados do backend
  const S = dados?.indicadores?.semana || {}
  const A = dados?.indicadores?.anterior || {}
  const temTratativas = n(S.tratativas) > 0
  const dp = (a, b) => (n(a) !== null && n(b) !== null ? n(a) - n(b) : null)
  const varEfetivo = dp(S.contato_efetivo_pct, A.contato_efetivo_pct)
  const varDelta = dp(S.sentimento_delta, A.sentimento_delta)
  const amostraPequena = dados?.amostra_pequena ?? (n(S.tratativas) !== null && n(S.tratativas) < AMOSTRA_MINIMA)

  const criticos = useMemo(() => (Array.isArray(dados?.avaliacoes_criticas) ? dados.avaliacoes_criticas : null), [dados])
  const semCriticos = criticos === null

  const causas = useMemo(() => {
    const lst = Array.isArray(dados?.diagnostico?.causas) ? dados.diagnostico.causas : []
    const ca = Array.isArray(dados?.diagnostico?.causa_acao) ? dados.diagnostico.causa_acao : []
    const topAcao = (nome) => ca.filter((x) => (x.causa ?? x.nome) === nome).sort((a, b) => (n(b.qtd) || 0) - (n(a.qtd) || 0))[0]?.acao || null
    return lst.filter((c) => n(c.qtd) > 0).sort((a, b) => b.qtd - a.qtd).map((c) => ({ ...c, acao: topAcao(c.nome) }))
  }, [dados])
  const app = dados?.orientacao_app || null
  const insights = Array.isArray(dados?.insights) ? dados.insights : []

  // Evolução do contato efetivo nas semanas com tratativa, até a semana selecionada.
  const evolucao = useMemo(() => (Array.isArray(dados?.tendencia) ? dados.tendencia : [])
    .filter((t) => n(t.tratativas) > 0 && t.semana <= inicioIso && n(t.contato_efetivo_pct) !== null).slice(-4), [dados, inicioIso])

  // Destaques: até 3 frases positivas/neutras + 1 ponto de atenção. Somente com dado existente.
  const { destaques, atencao } = useMemo(() => {
    const d = []
    if (n(S.contato_efetivo_pct) !== null) d.push(`Contato efetivo de ${pct(S.contato_efetivo_pct)}${n(varEfetivo) ? ` (${sinal(varEfetivo)} p.p. vs semana anterior)` : ''}.`)
    if (n(S.sentimento_delta) > 0) d.push(`Sentimento médio subiu de ${dec(S.sentimento_inicio)} para ${dec(S.sentimento_fim)} após a tratativa${n(S.sentimento_melhora_pct) !== null ? `: ${pct0(S.sentimento_melhora_pct)} dos clientes avaliados melhoraram${n(S.sentimento_piora_pct) === 0 ? ' e nenhum piorou' : ''}` : ''}.`)
    if (causas[0]) d.push(`Principal dor: ${causas[0].nome} (${num(causas[0].qtd)} caso(s)${causas[0].categoria ? ` · ${causas[0].categoria}` : ''}).`)
    if (app && n(app.tratativas) > 0) d.push(`${num(app.tratativas)} cliente(s) precisaram de Orientação App, reforçando o valor do atendimento guiado.`)
    let a = null
    if (criticos?.length) a = `${num(criticos.length)} cliente(s) finalizaram com nota ≤ 3 e seguem como prioridade.`
    else if (n(S.sem_contato_3_pct) >= 30) a = `${pct0(S.sem_contato_3_pct)} dos clientes com tentativa seguiram sem contato após 3 tentativas.`
    else if (n(S.sentimento_delta) !== null && S.sentimento_delta <= 0) a = `Sentimento médio não evoluiu na tratativa (${dec(S.sentimento_inicio)} → ${dec(S.sentimento_fim)}).`
    return { destaques: d.slice(0, 3), atencao: a }
  }, [S, varEfetivo, causas, app, criticos])

  // ----------------------------------------------------------- e-mail executivo
  const assunto = `Berçário AntiChurn | Report Semanal – Semana ${semana} (${br(inicio)} a ${br(fim)})`
  const relato = (c) => limpar(c.observacao) || lista(c.causas).join(', ') || 'Não informado'
  const acao = (c) => lista(c.acoes).join(', ') || 'Não informada'

  const cards = [
    ['TRATATIVAS', num(S.tratativas), n(S.concluidas_pct) !== null ? `${pct0(S.concluidas_pct)} concluídas` : ''],
    ['CONTATO EFETIVO', pct(S.contato_efetivo_pct), n(varEfetivo) ? `${sinal(varEfetivo)} p.p. vs sem. anterior` : `${num(S.contato_efetivo)} clientes`],
    ['SENTIMENTO', n(S.sentimento_fim) !== null ? `${dec(S.sentimento_inicio)} → ${dec(S.sentimento_fim)}` : '–', n(S.sentimento_melhora_pct) !== null ? `${pct0(S.sentimento_melhora_pct)} melhoraram` : ''],
    ['CASOS CRÍTICOS', semCriticos ? '–' : num(criticos.length), 'nota final ≤ 3'],
  ]
  const textoEvolucao = evolucao.length > 1 ? `Evolução do contato efetivo: ${evolucao.map((t) => `${t.rotulo} ${pct(t.contato_efetivo_pct)}`).join(' → ')}` : ''

  const emailTexto = () => {
    const l = ['Olá, pessoal!', '', `Segue o report semanal do piloto Berçário AntiChurn (Semana ${semana} · ${br(inicio)} a ${br(fim)}).`, '', 'NÚMEROS DA SEMANA']
    cards.forEach(([k, v, s2]) => l.push(`• ${k}: ${v}${s2 ? ` (${s2})` : ''}`))
    if (textoEvolucao) l.push(textoEvolucao)
    if (destaques.length) { l.push('', 'DESTAQUES'); destaques.forEach((d) => l.push(`✓ ${d}`)) }
    if (atencao) l.push('', `PONTO DE ATENÇÃO: ${atencao}`)
    l.push('', `CASOS CRÍTICOS · NOTA FINAL ≤ 3 (${criticos.length})`)
    if (!criticos.length) l.push('Nenhum cliente finalizou a tratativa com nota ≤ 3 nesta semana.')
    criticos.forEach((c, i) => l.push(`${i + 1}. Contrato ${c.contrato || contrato(c.chave)} · ${c.cidade || '-'} · Nota ${c.nota_final}`, `   Dor: ${relato(c)}`, `   Ação: ${acao(c)} | Situação: ${c.situacao || 'Em acompanhamento'}`))
    if (conclusao.trim()) l.push('', 'LEITURA DA SEMANA', conclusao.trim())
    if (amostraPequena) l.push('', `Amostra abaixo de ${AMOSTRA_MINIMA} tratativas: resultados indicativos.`)
    l.push('', 'Detalhamento completo na Central de Tratativas › Relatório Semanal.', '', 'Atenciosamente,', ASSINATURA)
    return l.join('\n')
  }

  // HTML em tabelas com estilo inline: formato que o Outlook mantém ao colar.
  const emailHtml = () => {
    const F = 'font-family:Segoe UI,Arial,sans-serif;'
    const tit = (t, cor = '#1f2a37') => `<tr><td style="${F}padding:18px 0 6px;font-size:12px;font-weight:700;letter-spacing:1px;color:${cor};border-bottom:2px solid ${cor}">${t}</td></tr>`
    let h = `<table role="presentation" cellpadding="0" cellspacing="0" width="660" style="${F}width:660px;max-width:100%;color:#1f2a37;font-size:14px;border-collapse:collapse">`
    h += `<tr><td style="background:#1f2a37;padding:16px 20px;border-left:6px solid #e8a33d">
      <div style="${F}font-size:11px;letter-spacing:1.5px;color:#e8a33d;font-weight:700">BERÇÁRIO ANTICHURN · REPORT SEMANAL</div>
      <div style="${F}font-size:20px;color:#ffffff;font-weight:700;margin-top:4px">Semana ${semana} · ${br(inicio)} a ${br(fim)}</div></td></tr>`
    h += `<tr><td style="padding:16px 0 6px">Olá, pessoal! Segue o report da semana, com os resultados do piloto e os casos que exigem atenção.</td></tr>`
    h += `<tr><td style="padding:8px 0 4px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:separate;border-spacing:5px 0"><tr>`
    cards.forEach(([k, v, s2], i) => {
      const critico = i === 3
      const subCor = i === 1 && n(varEfetivo) > 0 ? '#1e8a5a' : i === 1 && n(varEfetivo) < 0 ? '#c41e1e' : '#6b7684'
      h += `<td width="25%" style="${F}background:#f5f7fa;border-top:3px solid ${critico ? '#c41e1e' : '#e8a33d'};padding:10px 10px;vertical-align:top">
        <div style="font-size:10px;letter-spacing:1px;color:#6b7684;font-weight:700">${k}</div>
        <div style="font-size:20px;font-weight:700;color:${critico && criticos.length ? '#c41e1e' : '#1f2a37'};margin:2px 0">${esc(v)}</div>
        <div style="font-size:11px;color:${subCor}">${esc(s2)}</div></td>`
    })
    h += `</tr></table></td></tr>`
    if (textoEvolucao) h += `<tr><td style="padding:6px 5px 0;font-size:12px;color:#6b7684">${esc(textoEvolucao)}</td></tr>`
    if (destaques.length || atencao) {
      h += tit('DESTAQUES DA SEMANA')
      h += `<tr><td style="padding:8px 0"><table role="presentation" cellpadding="0" cellspacing="0" width="100%">`
      destaques.forEach((d) => { h += `<tr><td width="22" style="${F}color:#1e8a5a;font-weight:700;vertical-align:top;padding:3px 0">✓</td><td style="${F}padding:3px 0">${esc(d)}</td></tr>` })
      if (atencao) h += `<tr><td width="22" style="${F}color:#b26a00;font-weight:700;vertical-align:top;padding:3px 0">!</td><td style="${F}padding:3px 0"><b>Ponto de atenção:</b> ${esc(atencao)}</td></tr>`
      h += `</table></td></tr>`
    }
    h += tit(`CASOS CRÍTICOS · NOTA FINAL ≤ 3 (${criticos.length})`, '#c41e1e')
    if (!criticos.length) h += `<tr><td style="padding:8px 0">Nenhum cliente finalizou a tratativa com nota ≤ 3 nesta semana.</td></tr>`
    else {
      h += `<tr><td style="padding:8px 0"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;font-size:13px">
        <tr style="background:#f5f7fa">${['CLIENTE', 'NOTA', 'DOR RELATADA', 'AÇÃO · SITUAÇÃO'].map((t) => `<td style="${F}padding:7px 8px;font-size:10px;letter-spacing:.8px;font-weight:700;color:#6b7684">${t}</td>`).join('')}</tr>`
      criticos.forEach((c) => {
        const pend = /acompanh|aguard|retorno|pend/i.test(c.situacao || 'Em acompanhamento')
        h += `<tr style="border-bottom:1px solid #e3e7ed">
          <td style="${F}padding:8px;vertical-align:top;white-space:nowrap;border-bottom:1px solid #e3e7ed"><b>${esc(c.contrato || contrato(c.chave))}</b><br><span style="color:#6b7684;font-size:12px">${esc(c.cidade || '-')}</span></td>
          <td style="${F}padding:8px;vertical-align:top;border-bottom:1px solid #e3e7ed"><span style="background:#c41e1e;color:#fff;font-weight:700;padding:2px 7px;font-size:12px">${esc(c.nota_final)}</span></td>
          <td style="${F}padding:8px;vertical-align:top;border-bottom:1px solid #e3e7ed">${esc(relato(c))}</td>
          <td style="${F}padding:8px;vertical-align:top;border-bottom:1px solid #e3e7ed">${esc(acao(c))}<br><span style="background:${pend ? '#fff4e0' : '#eef1f5'};color:${pend ? '#9a5b00' : '#44505f'};font-size:11px;font-weight:700;padding:1px 6px">${esc(c.situacao || 'Em acompanhamento')}</span></td></tr>`
      })
      h += `</table></td></tr>`
    }
    if (conclusao.trim()) {
      h += tit('LEITURA DA SEMANA')
      h += `<tr><td style="padding:8px 0">${esc(conclusao.trim()).replace(/\n/g, '<br>')}</td></tr>`
    }
    h += `<tr><td style="padding:16px 0 4px;font-size:12px;color:#6b7684">${amostraPequena ? `Amostra abaixo de ${AMOSTRA_MINIMA} tratativas: resultados indicativos. ` : ''}Detalhamento completo na Central de Tratativas › Relatório Semanal.</td></tr>`
    h += `<tr><td style="padding:12px 0 0">Atenciosamente,<br><b>${esc(ASSINATURA)}</b><br><span style="font-size:12px;color:#6b7684">Piloto Berçário AntiChurn · Suporte Comercial RSI</span></td></tr></table>`
    return h
  }

  const podeEnviar = dados && !semCriticos && temTratativas
  const motivoBloqueio = !dados ? 'Relatório não carregado.' : semCriticos ? 'O backend não enviou os casos críticos.' : !temTratativas ? 'Semana sem tratativas registradas. Volte para a última semana fechada (◀).' : ''

  // Cópia compatível com site aberto por IP/http na rede interna (sem "contexto seguro"):
  // a API moderna só funciona em https ou localhost; o método clássico funciona em ambos.
  const copiarClassico = (conteudo, html) => {
    const el = document.createElement(html ? 'div' : 'textarea')
    el.setAttribute('aria-hidden', 'true')
    el.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none;background:#fff;color:#1f2a37'
    if (html) { el.contentEditable = 'true'; el.innerHTML = conteudo } else { el.value = conteudo }
    document.body.appendChild(el)
    let ok = false
    try {
      if (html) {
        const sel = window.getSelection(); const r = document.createRange()
        r.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(r)
        ok = document.execCommand('copy'); sel.removeAllRanges()
      } else {
        el.focus(); el.select(); ok = document.execCommand('copy')
      }
    } catch { ok = false }
    document.body.removeChild(el)
    return ok
  }

  const copiarEmail = async () => {
    if (!podeEnviar) { setMsg(`Cópia bloqueada: ${motivoBloqueio}`); return }
    const html = emailHtml(); const texto = emailTexto()
    let ok = false
    if (window.isSecureContext && window.ClipboardItem && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([new window.ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([texto], { type: 'text/plain' }),
        })])
        ok = true
      } catch { ok = false }
    }
    if (!ok) ok = copiarClassico(html, true)
    if (!ok) ok = copiarClassico(texto, false)
    if (ok) setMsg('E-mail copiado. Cole no corpo do Outlook (Ctrl+V). Use COPIAR ASSUNTO para o assunto.')
    else { setPreview(true); setMsg('O navegador bloqueou a cópia. Abri a pré-visualização: selecione o e-mail (Ctrl+A dentro dele) e copie com Ctrl+C.') }
  }

  const copiarAssunto = async () => {
    let ok = false
    if (window.isSecureContext && navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(assunto); ok = true } catch { ok = false }
    }
    if (!ok) ok = copiarClassico(assunto, false)
    setMsg(ok ? 'Assunto copiado.' : `Copie o assunto manualmente: ${assunto}`)
  }

  const exportarCsv = () => {
    if (!dados) return
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const linhas = [['Contrato', 'Cidade', 'Responsável', 'Nota final', 'Relato', 'Ação', 'Situação', 'Registrado em']]
    ;(criticos || []).forEach((c) => linhas.push([c.contrato || contrato(c.chave), c.cidade, c.responsavel, c.nota_final, relato(c), acao(c), c.situacao, brHora(c.registrado_em)]))
    linhas.push([], ['Causa raiz', 'Categoria', 'Casos', '% semana', 'Semana anterior', 'Ação mais usada'])
    causas.forEach((c) => linhas.push([c.nome, c.categoria, c.qtd, c.pct, c.anterior, c.acao]))
    const blob = new Blob(['\ufeff' + linhas.map((l) => l.map(q).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `relatorio_semanal_${inicioIso}.csv`; a.click()
    URL.revokeObjectURL(a.href)
  }

  const alternar = (k) => setAbertos((a) => ({ ...a, [k]: !a[k] }))

  // ----------------------------------------------------------- tela
  return (
    <div className="rs2">
      <style>{CSS}</style>

      <div className="rs2-cab">
        <div>
          <div className="rs2-eyebrow">RELATÓRIO SEMANAL · PILOTO BERÇÁRIO ANTICHURN</div>
          <h2>Desempenho, dores e casos críticos</h2>
          <small>Semana {semana} · {br(inicio)} a {br(fim)}</small>
        </div>
        <div className="rs2-ctrl no-print">
          <div className="rs2-linha">
            <button type="button" aria-label="Semana anterior" onClick={() => setInicio((d) => somaDias(d, -7))}>◀</button>
            <input type="date" aria-label="Semana" value={inicioIso}
              onChange={(e) => e.target.value && setInicio(segunda(new Date(`${e.target.value}T12:00:00`)))} />
            <button type="button" aria-label="Próxima semana" onClick={() => setInicio((d) => somaDias(d, 7))}>▶</button>
            <button type="button" title="Última semana fechada" onClick={() => setInicio(somaDias(segunda(new Date()), -7))}>ÚLTIMA FECHADA</button>
          </div>
          <select aria-label="Responsável" value={responsavel} onChange={(e) => setResponsavel(e.target.value)}>
            <option value="">TODA A EQUIPE</option>
            {equipe.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <div className="rs2-linha">
            <button type="button" onClick={carregar} disabled={carregando}>{carregando ? 'CARREGANDO…' : '↻ ATUALIZAR'}</button>
            <button type="button" onClick={exportarCsv} disabled={!dados}>⤓ CSV</button>
            <button type="button" onClick={() => window.print()} disabled={!dados}>⎙ PDF</button>
            <button type="button" onClick={() => setPreview((v) => !v)} disabled={!podeEnviar} aria-expanded={preview}>👁 VER E-MAIL</button>
            <button type="button" onClick={copiarAssunto} disabled={!podeEnviar}>COPIAR ASSUNTO</button>
            <button type="button" className="rs2-prim" onClick={copiarEmail} disabled={!dados}>✉ COPIAR E-MAIL</button>
          </div>
        </div>
      </div>

      <div className="rs2-meta">
        {dados?.periodo?.gerado_em && <>Gerado em <b>{brHora(dados.periodo.gerado_em)}</b></>}
        {dados?.base?.data_d0_max && <> · base D0 até <b>{dados.base.data_d0_max}</b></>}
        {amostraPequena && temTratativas && <> · <b className="alerta">AMOSTRA &lt; {AMOSTRA_MINIMA} · RESULTADOS INDICATIVOS</b></>}
      </div>
      <div className="rs2-msg" aria-live="polite">{msg}</div>

      {erro && <div className="rs2-aviso" role="alert">{erro}<br /><small>Rota usada: <code>{ROTA_RELATORIO}</code></small></div>}

      {dados && !temTratativas && (
        <div className="rs2-aviso" role="status">
          <b>Semana {semana} sem tratativas registradas.</b> O report deve ser da semana fechada.{' '}
          <button type="button" onClick={() => setInicio(somaDias(segunda(new Date()), -7))}>IR PARA A ÚLTIMA FECHADA</button>
        </div>
      )}

      {preview && podeEnviar && (
        <div className="rs2-secao no-print">
          <div className="rs2-sec-topo"><span className="rs2-n">✉</span><div><h3>Pré-visualização do e-mail</h3><p>Assunto: {assunto}</p></div></div>
          <div className="rs2-preview" dangerouslySetInnerHTML={{ __html: emailHtml() }} />
        </div>
      )}

      {dados && temTratativas && (
        <>
          {/* 01 · Resumo executivo */}
          <Secao n={1} titulo="Resumo executivo" sub="Números da semana comparados à semana anterior. A leitura escrita abaixo também vai para o e-mail.">
            <div className="rs2-kpis">
              <div className="rs2-kpi"><b>{num(S.tratativas)}</b><span>tratativas · {pct0(S.concluidas_pct)} concluídas</span><Variacao v={dp(S.tratativas, A.tratativas)} sufixo="" /></div>
              <div className="rs2-kpi"><b>{pct(S.contato_efetivo_pct)}</b><span>contato efetivo · {num(S.contato_efetivo)} clientes</span><Variacao v={varEfetivo} /></div>
              <div className="rs2-kpi"><b>{dec(S.sentimento_inicio)} → {dec(S.sentimento_fim)}</b><span>sentimento · {num(S.sentimento_avaliadas)} avaliados</span><Variacao v={varDelta} sufixo=" no ganho" /></div>
              <div className={`rs2-kpi${criticos?.length ? ' vermelho' : ''}`}><b>{semCriticos ? '–' : num(criticos.length)}</b><span>casos com nota final ≤ 3</span></div>
              <div className="rs2-kpi"><b>{num(S.em_acompanhamento)}</b><span>em acompanhamento</span></div>
            </div>
            <ul className="rs2-pontos">
              {destaques.map((p) => <li key={p}>{p}</li>)}
              {atencao && <li className="atencao">Ponto de atenção: {atencao}</li>}
              {textoEvolucao && <li>{textoEvolucao}</li>}
            </ul>
            <label htmlFor="rs2-conclusao" style={{ fontSize: 12, opacity: 0.8 }}>Leitura da semana (opcional · até 2 frases · vai para o e-mail)</label>
            <textarea id="rs2-conclusao" value={conclusao} onChange={(e) => setConclusao(e.target.value)}
              placeholder="Ex.: A abordagem proativa elevou o contato efetivo; os casos críticos seguem com a área técnica e retorno agendado." />
          </Secao>

          {/* 02 · Casos críticos */}
          <Secao n={2} titulo="Casos críticos · sentimento final ≤ 3" sub="Todas as tratativas com nota final de 0 a 3. Somente estes casos vão para o e-mail. Conclusão operacional não comprova resolução.">
            {semCriticos ? (
              <div className="rs2-aviso" role="alert">O backend não enviou os casos críticos. Não é possível afirmar que a semana não teve casos críticos.</div>
            ) : criticos.length ? (
              <div className="rs2-casos">
                {criticos.map((c, i) => {
                  const k = `c-${c.registro_id || c.chave || i}`
                  const tl = Array.isArray(c.linha_do_tempo) ? c.linha_do_tempo : []
                  return (
                    <article className="rs2-caso" key={k}>
                      <div className="rs2-caso-topo">
                        <span className="rs2-nota">NOTA {c.nota_final}/5</span>
                        <b>Contrato {c.contrato || contrato(c.chave)}</b>
                        <small>{[c.cidade, c.responsavel, brHora(c.registrado_em)].filter(Boolean).join(' · ')}</small>
                      </div>
                      <dl>
                        <dt>Relato</dt><dd>{relato(c)}</dd>
                        <dt>Ação</dt><dd>{acao(c)}</dd>
                        <dt>Situação</dt><dd>{c.situacao || 'Em acompanhamento'}{c.retorno ? ` · retorno ${br(c.retorno)}` : ''}</dd>
                      </dl>
                      {tl.length > 0 && (
                        <>
                          <button type="button" className="rs2-link no-print" onClick={() => alternar(k)}>{abertos[k] ? '▾ ocultar histórico' : `▸ histórico (${tl.length})`}</button>
                          {abertos[k] && <ol className="rs2-tl">{tl.map((e, j) => <li key={j}><small>{brHora(e.em)}</small>{e.texto}</li>)}</ol>}
                        </>
                      )}
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="rs2-vazio">Nenhum cliente finalizou a tratativa com nota ≤ 3 nesta semana.</div>
            )}
          </Secao>

          {/* 03 · Dores e ações */}
          <Secao n={3} titulo="Principais dores e ações" sub="Causas raiz da semana, comparadas à semana anterior.">
            <Tabela vazio="Nenhuma causa registrada na semana." linhas={causas} colunas={[
              { k: 'nome', t: 'CAUSA RAIZ' }, { k: 'categoria', t: 'CATEGORIA', f: (x) => x.categoria || '–' },
              { k: 'qtd', t: 'CASOS', num: true, f: (x) => num(x.qtd) }, { k: 'pct', t: '% SEMANA', num: true, f: (x) => pct(x.pct) },
              { k: 'anterior', t: 'SEM. ANT.', num: true, f: (x) => num(x.anterior) }, { k: 'acao', t: 'AÇÃO MAIS USADA', f: (x) => x.acao || '–' },
            ]} />
          </Secao>

          {/* 04 · Orientação App */}
          <Secao n={4} titulo="Orientação App e acessibilidade digital" sub="Clientes que precisaram de apoio para usar o aplicativo e os canais digitais.">
            {app ? (
              <>
                <div className="rs2-kpis">
                  <div className="rs2-kpi"><b>{num(app.tratativas)}</b><span>tratativas com Orientação App</span></div>
                  <div className="rs2-kpi"><b>{num(app.clientes)}</b><span>clientes orientados</span></div>
                  <div className="rs2-kpi"><b>{pct(app.participacao_pct)}</b><span>das tratativas da semana</span></div>
                  <div className="rs2-kpi"><b>{num(app.em_acompanhamento)}</b><span>em acompanhamento</span></div>
                </div>
                <p className="rs2-nota-met">Clientes com menor familiaridade com tecnologia, como parte do público idoso, tendem a precisar de orientação guiada. {app.nota_metodologica}</p>
                {app.casos?.length > 0 && (
                  <>
                    <button type="button" className="rs2-link no-print" onClick={() => alternar('app')}>{abertos.app ? '▾ ocultar casos' : `▸ ver casos orientados (${app.casos.length})`}</button>
                    {abertos.app && (
                      <Tabela limite={50} vazio="" linhas={app.casos} colunas={[
                        { k: 'contrato', t: 'CONTRATO' }, { k: 'causas', t: 'DIFICULDADE', f: (x) => lista(x.causas).join(', ') || '–' },
                        { k: 'situacao', t: 'SITUAÇÃO' }, { k: 'observacao', t: 'REGISTRO', f: (x) => x.observacao || '–' },
                      ]} />
                    )}
                  </>
                )}
              </>
            ) : <div className="rs2-vazio">O backend não enviou os dados de Orientação App.</div>}
          </Secao>

          {/* 05 · Insights */}
          <Secao n={5} titulo="Insights da semana" sub={`Observação, evidência e ação. Confiança: Alta ≥ ${AMOSTRA_MINIMA} casos · Média 10–29 · Baixa < 10.`}>
            {insights.length ? insights.map((x, i) => (
              <div className={`rs2-ins ${x.nivel || ''}`} key={i}>
                {typeof x === 'string' ? x : (
                  <>
                    <b>{x.titulo}</b>
                    {x.evidencia && <div>{x.evidencia}</div>}
                    {x.implicacao && <div><small>Implicação:</small> {x.implicacao}</div>}
                    {x.acao && <div><small>Ação:</small> {x.acao}</div>}
                    {x.confianca && x.confianca !== '—' && <small>Confiança: {x.confianca}</small>}
                  </>
                )}
              </div>
            )) : <div className="rs2-vazio">Nenhum insight automático para esta semana.</div>}
          </Secao>
        </>
      )}
    </div>
  )
}
