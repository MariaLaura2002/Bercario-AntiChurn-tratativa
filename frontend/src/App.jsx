import { useEffect, useState } from 'react'
import Header from './components/Header.jsx'
import KpiCards from './components/KpiCards.jsx'
import Fila from './components/Fila.jsx'
import Cliente360 from './components/Cliente360.jsx'
import RegistroTratativa from './components/RegistroTratativa.jsx'
import HistoricoTratativas from './components/HistoricoTratativas.jsx'
import Casos from './components/Casos.jsx'
import ResumoDia from './components/ResumoDia.jsx'
import DashboardBercario from './components/DashboardBercario.jsx'
import Toast from './components/Toast.jsx'
import { api } from './services/api.js'
import { useApi } from './hooks/useApi.js'

export default function App() {
  const [tema, setTema] = useState('dark')
  const [territorio, setTerritorio] = useState('')
  const [chave, setChave] = useState(null)
  const [versao, setVersao] = useState(0)
  const [toast, setToast] = useState('')
  const [proximo, setProximo] = useState(null)
  const [tela, setTela] = useState('operacao')

  useEffect(() => { document.documentElement.dataset.theme = tema }, [tema])

  const health = useApi(() => api.health(), [versao])
  const filtros = useApi(() => api.filtros(), [])
  const avisar = (mensagem) => {
    setToast(mensagem)
    setTimeout(() => setToast(''), 3000)
  }
  const aposRegistrar = (irParaProximo) => {
    setVersao((valor) => valor + 1)
    if (irParaProximo && proximo) setChave(proximo(chave))
    avisar(irParaProximo ? '✓ tratativa registrada · próximo cliente carregado' : '◷ retorno agendado e tratativa registrada')
  }
  const abrirTela = (novaTela) => {
    setTela(novaTela)
    setChave(null)
  }

  return <>
    <Header tema={tema} onTema={() => setTema(tema === 'dark' ? 'light' : 'dark')} health={health}
      territorios={filtros.data?.territorios || []} territorio={territorio}
      onTerritorio={(novo) => { setTerritorio(novo); setChave(null) }} />

    <main className="wrap">
      <KpiCards filtros={{ territorio }} versao={versao} />

      <nav className="telas" aria-label="Navegação principal">
        <button type="button" className={`btn ${tela === 'operacao' ? 'red' : ''}`} onClick={() => abrirTela('operacao')}>CENTRAL</button>
        <button type="button" className={`btn ${tela === 'casos' ? 'red' : ''}`} onClick={() => abrirTela('casos')}>CASOS</button>
        <button type="button" className={`btn ${tela === 'historico' ? 'red' : ''}`} onClick={() => abrirTela('historico')}>HISTÓRICO DE CONTATOS</button>
        <button type="button" className={`btn finalizados-topo ${tela === 'finalizados' ? 'on' : ''}`} onClick={() => abrirTela('finalizados')}>FINALIZADOS</button>
        <button type="button" className={`btn resumo-topo-btn ${tela === 'resumo' ? 'on' : ''}`} onClick={() => abrirTela('resumo')}>RESUMO DO DIA</button>
        <button type="button" className={`btn dashboard-topo-btn ${tela === 'dashboard' ? 'on' : ''}`} onClick={() => abrirTela('dashboard')}>DASHBOARD BERÇÁRIO</button>
      </nav>

      {tela === 'operacao' && <section className="grid">
        <Fila territorio={territorio} selecionada={chave} onSelecionar={setChave} versao={versao} registrarNavegacao={setProximo} modoFinalizados={false} />
        <Cliente360 chave={chave} versao={versao} />
        <RegistroTratativa chave={chave} onRegistrado={aposRegistrar} onErro={avisar} />
      </section>}

      {tela === 'finalizados' && <section className="grid finalizados-grid">
        <Fila territorio={territorio} selecionada={chave} onSelecionar={setChave} versao={versao} registrarNavegacao={setProximo} modoFinalizados />
        <Cliente360 chave={chave} versao={versao} />
      </section>}

      {tela === 'resumo' && <ResumoDia versao={versao} onAvisar={avisar} />}
      {tela === 'dashboard' && <DashboardBercario />}
      {tela === 'casos' && <Casos chaveSelecionada={chave} onAvisar={avisar} />}
      {tela === 'historico' && <HistoricoTratativas versao={versao} onSelecionarCliente={(cliente) => { setChave(cliente); setTela('operacao') }} />}

      <div className="foot">BERÇÁRIO ANTICHURN · CENTRAL DE TRATATIVAS · Planejamento e Performance Comercial · M.I.S · São Paulo Interior</div>
    </main>
    <Toast msg={toast} />
  </>
}
