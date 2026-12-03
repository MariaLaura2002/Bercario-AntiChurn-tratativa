import { useEffect, useState } from 'react'
import { api } from '../services/api.js'
import { ACOES, CAUSAS, RESULTADOS, SENTIMENTOS } from '../constants/acolher.js'

const RESPONSAVEIS = ['MARIA LAURA DA SILVA DO PRADO', 'ROBERTA VIEIRA RUBIN', 'GABRIELA GARCIA']

const vazio = { responsavel_tratamento: '', resultado: RESULTADOS[0], sentimento_inicio: null, sentimento_fim: null, causas: [], acoes: [], compromisso: '', data_retorno: '', observacao: '', nome_cliente: '' }

export default function RegistroTratativa({ chave, onRegistrado, onErro }) {
  const [f, setF] = useState(vazio)
  const [salvando, setSalvando] = useState(false)
  const [arquivo, setArquivo] = useState(null)
  useEffect(() => { setF(vazio); setArquivo(null) }, [chave])

  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const alternar = (k, v) => setF((o) => ({ ...o, [k]: o[k].includes(v) ? o[k].filter((x) => x !== v) : [...o[k], v] }))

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

  return (
    <div className="card">
      <div className="ch"><span className="t"><em>[04]</em>REGISTRO DA TRATATIVA</span><span className="x">→ TBL_TRATATIVA</span></div>
      <fieldset className="fm" disabled={!chave || salvando}>
        <div className="fl">Responsável pelo tratamento</div>
        <select className="in" value={f.responsavel_tratamento} onChange={(e) => set('responsavel_tratamento', e.target.value)} required>
          <option value="">SELECIONE O RESPONSÁVEL</option>
          {RESPONSAVEIS.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
        </select>
        <div className="fl">Cliente contatado</div>
        <input className="in" placeholder="Nome do cliente com quem falamos" value={f.nome_cliente} onChange={(e) => set('nome_cliente', e.target.value)} />
        <div className="fl">Anexo da tratativa</div>
        <input className="in" type="file" onChange={(e) => setArquivo(e.target.files?.[0] || null)} />
        <div className="central-anexo-note">PDF, imagem, planilha ou documento · máximo 10 MB</div>
        <div className="fl">Resultado do contato</div><Opts lista={RESULTADOS} campo="resultado" />
        <div className="fl">Sentimento no início</div><Faces campo="sentimento_inicio" />
        <div className="fl">Causa raiz da dor</div><Opts lista={CAUSAS} campo="causas" multi />
        <div className="fl">Ação tomada</div><Opts lista={ACOES} campo="acoes" multi />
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
