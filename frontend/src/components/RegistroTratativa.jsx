import { useEffect, useState } from 'react'
import { api } from '../services/api.js'
import { ACOES, CAUSAS, RESULTADOS, SENTIMENTOS } from '../constants/acolher.js'

const RESPONSAVEIS = ['MARIA LAURA DA SILVA DO PRADO', 'ROBERTA VIEIRA RUBIN', 'GABRIELA GARCIA']

// Categorias exibidas antes da causa raiz. Cada causa aparece somente quando a
// categoria correspondente estiver marcada.
const CATEGORIAS = ['Qualidade de venda', 'Problema técnico']
const PALAVRAS_CATEGORIA = {
  'Qualidade de venda': ['VENDA', 'EXPECTATIVA', 'COBRANCA', 'FATURA', 'ATENDIMENTO', 'PRECO', 'PLANO', 'CONTRATO'],
  'Problema técnico': ['SINAL', 'LENTIDAO', 'VISITA', 'REINCIDENCIA', 'TECNIC', 'INSTALACAO', 'QUEDA', 'WI-FI', 'WIFI', 'MODEM'],
}
const normalizar = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
const categoriaDaCausa = (causa) => {
  const n = normalizar(causa)
  return CATEGORIAS.find((c) => PALAVRAS_CATEGORIA[c].some((p) => n.includes(p))) || null
}
// Causas que não se encaixam em nenhuma categoria aparecem sempre que houver uma categoria marcada.
const causasVisiveis = (categorias) => CAUSAS.filter((c) => {
  const cat = categoriaDaCausa(c)
  return cat ? categorias.includes(cat) : categorias.length > 0
})

// Novas opções de Ação tomada, sem duplicar caso já existam na lista original.
const ACOES_EXTRAS = ['Orientação app', 'Claro que eu resolvo']
const ACOES_TODAS = [...ACOES, ...ACOES_EXTRAS.filter((a) => !ACOES.some((x) => normalizar(x) === normalizar(a)))]

const RESULTADOS_TENTATIVA = ['Não atendeu', 'Caixa postal', 'Ocupado', 'Nº inválido']
const CANAIS_TENTATIVA = ['WhatsApp', 'Ligação', 'SMS', 'E-mail']
const MAX_TENTATIVAS = 3
// Estilo dos rótulos Canal / Resultado (inline para não exigir alteração no styles.css)
const ROTULO = { display: 'block', margin: '2px 0 -2px', color: 'var(--mut)', font: '800 8.5px var(--mono)', letterSpacing: '.07em', textTransform: 'uppercase' }
const ROTULO_EM = { fontStyle: 'normal', fontWeight: 500, textTransform: 'none', letterSpacing: 0, color: 'var(--dim)' }
const formatarDataHora = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
}

const vazio = { responsavel_tratamento: '', resultado: RESULTADOS[0], sentimento_inicio: null, sentimento_fim: null, categorias: [], causas: [], acoes: [], compromisso: '', data_retorno: '', observacao: '', nome_cliente: '' }

async function lerErro(resp) {
  try { const j = await resp.json(); return j.detail || `Erro ${resp.status}` } catch { return `Erro ${resp.status}` }
}

export default function RegistroTratativa({ chave, onRegistrado, onErro }) {
  const [f, setF] = useState(vazio)
  const [salvando, setSalvando] = useState(false)
  const [arquivo, setArquivo] = useState(null)
  const [tentativas, setTentativas] = useState([])
  // Resultado da tentativa é opcional: começa vazio e pode ser desmarcado (vazio = "Sem retorno").
  const [resultadoTentativa, setResultadoTentativa] = useState('')
  const [canalTentativa, setCanalTentativa] = useState(CANAIS_TENTATIVA[0])
  const [salvandoTentativa, setSalvandoTentativa] = useState(false)

  const carregarTentativas = async (c = chave) => {
    if (!c) { setTentativas([]); return }
    try {
      const resp = await fetch(`/api/tentativas/${encodeURIComponent(c)}`)
      if (!resp.ok) throw new Error(await lerErro(resp))
      const dados = await resp.json()
      setTentativas(dados.itens || [])
    } catch (e) { setTentativas([]); onErro(`⚠ Tentativas de contato: ${e.message}`) }
  }

  useEffect(() => { setF(vazio); setArquivo(null); setResultadoTentativa(''); carregarTentativas(chave) }, [chave])

  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const alternar = (k, v) => setF((o) => ({ ...o, [k]: o[k].includes(v) ? o[k].filter((x) => x !== v) : [...o[k], v] }))

  // Ao desmarcar uma categoria, remove as causas que deixaram de ficar visíveis.
  const alternarCategoria = (cat) => setF((o) => {
    const categorias = o.categorias.includes(cat) ? o.categorias.filter((x) => x !== cat) : [...o.categorias, cat]
    const visiveis = causasVisiveis(categorias)
    return { ...o, categorias, causas: o.causas.filter((c) => visiveis.includes(c)) }
  })

  const registrarTentativa = async () => {
    if (!chave) return
    if (!f.responsavel_tratamento) { onErro('Selecione o responsável pelo tratamento antes de registrar a tentativa.'); return }
    setSalvandoTentativa(true)
    try {
      const resp = await fetch(`/api/tentativas/${encodeURIComponent(chave)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resultado: resultadoTentativa || null, canal: canalTentativa, responsavel: f.responsavel_tratamento }),
      })
      if (!resp.ok) throw new Error(await lerErro(resp))
      setResultadoTentativa('')
      await carregarTentativas()
    } catch (e) { onErro(`⚠ ${e.message}`) } finally { setSalvandoTentativa(false) }
  }

  const desfazerTentativa = async () => {
    if (!chave || !tentativas.length) return
    if (!window.confirm('Desfazer a última tentativa registrada?')) return
    setSalvandoTentativa(true)
    try {
      const resp = await fetch(`/api/tentativas/${encodeURIComponent(chave)}/ultima`, { method: 'DELETE' })
      if (!resp.ok) throw new Error(await lerErro(resp))
      await carregarTentativas()
    } catch (e) { onErro(`⚠ ${e.message}`) } finally { setSalvandoTentativa(false) }
  }

  const enviar = async (proximo) => {
    if (!chave) return
    if (!f.responsavel_tratamento) { onErro('Selecione o responsável pelo tratamento.'); return }
    if (!proximo && !f.data_retorno) { onErro('Informe a data de retorno para agendar.'); return }
    setSalvando(true)
    try {
      const tratativa = await api.registrarTratativa({ ...f, chave, data_retorno: f.data_retorno || null })
      if (arquivo) {
        const conteudo_base64 = await new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = erro; r.readAsDataURL(arquivo) })
        const resp = await fetch(`/api/tratativas/${tratativa.id}/anexos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: arquivo.name, tipo: arquivo.type, conteudo_base64 }) })
        if (!resp.ok) throw new Error(`Tratativa salva, mas o anexo falhou (${resp.status})`)
      }
      setF(vazio); setArquivo(null); onRegistrado(proximo)
    } catch (e) { onErro(`⚠ ${e.message}`) } finally { setSalvando(false) }
  }

  const Faces = ({ campo }) => (
    <div className="faces">{SENTIMENTOS.map((s, i) => (
      <div key={s} className={`face ${f[campo] === i + 1 ? 'on' : ''}`} onClick={() => set(campo, i + 1)}>
        <span className="fn">{i + 1}</span><small>{s}</small></div>))}</div>
  )
  const Opts = ({ lista, campo, multi }) => (
    <div className="opts">{lista.map((o) => (
      <span key={o} className={`op ${(multi ? f[campo].includes(o) : f[campo] === o) ? 'on' : ''}`}
        onClick={() => (multi ? alternar(campo, o) : set(campo, o))}>{o}</span>))}</div>
  )

  const causas = causasVisiveis(f.categorias)
  const semContato = tentativas.length >= MAX_TENTATIVAS
  const proxima = tentativas.length + 1

  return (
    <div className="card">
      <div className="ch"><span className="t"><em>[04]</em>REGISTRO DA TRATATIVA</span><span className="x">→ TBL_TRATATIVA</span></div>
      <fieldset className="fm" disabled={!chave || salvando}>
        <div className="fl">Responsável pelo tratamento</div>
        <select className="in" value={f.responsavel_tratamento} onChange={(e) => set('responsavel_tratamento', e.target.value)} required>
          <option value="">SELECIONE O RESPONSÁVEL</option>
          {RESPONSAVEIS.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
        </select>

        <div className="fl">Tentativas de contato · {Math.min(tentativas.length, MAX_TENTATIVAS)} de {MAX_TENTATIVAS}</div>
        <div className="tent-etapas">
          {Array.from({ length: MAX_TENTATIVAS }, (_, i) => {
            const t = tentativas[i]
            const atual = !t && i === tentativas.length
            return (
              <div key={i} className={`tent-etapa ${t ? 'feita' : ''} ${atual ? 'atual' : ''}`}>
                <span className="tent-num">{i + 1}ª</span>
                {t ? <>
                  <b>{t.canal || 'canal não informado'}</b>
                  <small>{t.resultado || 'Sem retorno'}</small>
                  <small>{formatarDataHora(t.registrado_em)}</small>
                  <small title={t.responsavel || ''}>{(t.responsavel || '').split(' ')[0] || '-'}</small>
                </> : <small>{atual ? 'próxima tentativa' : 'pendente'}</small>}
              </div>
            )
          })}
        </div>
        {semContato
          ? <div className="tent-alerta">SEM CONTATO APÓS {MAX_TENTATIVAS} TENTATIVAS</div>
          : <div className="tent-registro">
              <span style={ROTULO}>Canal</span>
              <div className="opts tent-canais" aria-label="Canal da tentativa">{CANAIS_TENTATIVA.map((c) => (
                <span key={c} className={`op ${canalTentativa === c ? 'on' : ''}`} onClick={() => setCanalTentativa(c)}>{c}</span>))}</div>
              <span style={ROTULO}>Resultado <em style={ROTULO_EM}>(opcional · clique de novo para desmarcar)</em></span>
              <div className="opts" aria-label="Resultado da tentativa">{RESULTADOS_TENTATIVA.map((r) => (
                <span key={r} className={`op ${resultadoTentativa === r ? 'on' : ''}`}
                  onClick={() => setResultadoTentativa((atual) => (atual === r ? '' : r))}>{r}</span>))}</div>
              <button type="button" className="btn" disabled={salvandoTentativa} onClick={registrarTentativa}>
                {salvandoTentativa ? 'SALVANDO…' : `+ REGISTRAR ${proxima}ª TENTATIVA`}
              </button>
            </div>}
        {tentativas.length > 0 && (
          <button type="button" className="tent-desfazer" disabled={salvandoTentativa} onClick={desfazerTentativa}>desfazer última tentativa</button>
        )}

        <div className="fl">Cliente contatado</div>
        <input className="in" placeholder="Nome do cliente com quem falamos" value={f.nome_cliente} onChange={(e) => set('nome_cliente', e.target.value)} />
        <div className="fl">Anexo da tratativa</div>
        <input className="in" type="file" onChange={(e) => setArquivo(e.target.files?.[0] || null)} />
        <div className="central-anexo-note">PDF, imagem, planilha ou documento · máximo 10 MB</div>
        <div className="fl">Resultado do contato</div><Opts lista={RESULTADOS} campo="resultado" />
        <div className="fl">Sentimento no início</div><Faces campo="sentimento_inicio" />

        <div className="fl">Categoria da dor</div>
        <div className="opts">{CATEGORIAS.map((c) => (
          <span key={c} className={`op ${f.categorias.includes(c) ? 'on' : ''}`} onClick={() => alternarCategoria(c)}>
            {f.categorias.includes(c) ? '☑' : '☐'} {c}</span>))}</div>
        {f.categorias.length > 0 && <>
          <div className="fl">Causa raiz da dor</div><Opts lista={causas} campo="causas" multi />
        </>}

        <div className="fl">Ação tomada</div><Opts lista={ACOES_TODAS} campo="acoes" multi />
        <div className="fl">Compromisso com o cliente</div>
        <div className="row2">
          <input className="in" placeholder="ex.: Técnico N2 confirma visita" value={f.compromisso} onChange={(e) => set('compromisso', e.target.value)} />
          <input className="in" type="date" value={f.data_retorno} onChange={(e) => set('data_retorno', e.target.value)} />
        </div>
        <div className="fl">Sentimento no fim</div><Faces campo="sentimento_fim" />
        <div className="fl">Observação</div>
        <textarea className="in" value={f.observacao} onChange={(e) => set('observacao', e.target.value)} />
        <div className="alc">Alçada do agente <b>(a definir com a coordenação)</b>: reagendamento prioritário · escalonamento N2 · ajuste de fatura dentro do limite aprovado. Acima disso → coordenação.</div>
        <div className="act">
          <button type="button" className="btn" onClick={() => enviar(false)}>◷ AGENDAR RETORNO</button>
          <button type="button" className="btn red" onClick={() => enviar(true)}>{salvando ? 'SALVANDO…' : '✓ REGISTRAR E PRÓXIMO'}</button>
        </div>
      </fieldset>
    </div>
  )
}
