import { useEffect, useState } from 'react'
import Header from './components/Header.jsx'
import KpiCards from './components/KpiCards.jsx'
import Fila from './components/Fila.jsx'
import Cliente360 from './components/Cliente360.jsx'
import RegistroTratativa from './components/RegistroTratativa.jsx'
import HistoricoTratativas from './components/HistoricoTratativas.jsx'
import Casos from './components/Casos.jsx'
import Toast from './components/Toast.jsx'
import { api } from './services/api.js'
import { useApi } from './hooks/useApi.js'
export default function App(){
 const [tema,setTema]=useState('dark'),[territorio,setTerritorio]=useState(''),[chave,setChave]=useState(null),[versao,setVersao]=useState(0),[toast,setToast]=useState(''),[proximo,setProximo]=useState(null),[tela,setTela]=useState('operacao')
 useEffect(()=>{document.documentElement.dataset.theme=tema},[tema])
 const health=useApi(()=>api.health(),[versao]), filtros=useApi(()=>api.filtros(),[])
 const avisar=m=>{setToast(m);setTimeout(()=>setToast(''),3000)}
 const aposRegistrar=ir=>{setVersao(v=>v+1);if(ir&&proximo)setChave(proximo(chave));avisar(ir?'✓ tratativa registrada · próximo cliente carregado':'◷ retorno agendado e tratativa registrada')}
 return <><Header tema={tema} onTema={()=>setTema(tema==='dark'?'light':'dark')} health={health} territorios={filtros.data?.territorios||[]} territorio={territorio} onTerritorio={t=>{setTerritorio(t);setChave(null)}}/><main className="wrap"><KpiCards filtros={{territorio}} versao={versao}/><nav className="telas"><button className={`btn ${tela==='operacao'?'red':''}`} onClick={()=>setTela('operacao')}>CENTRAL</button><button className={`btn ${tela==='casos'?'red':''}`} onClick={()=>setTela('casos')}>CASOS</button><button className={`btn ${tela==='historico'?'red':''}`} onClick={()=>setTela('historico')}>HISTÓRICO DE CONTATOS</button></nav>{tela==='operacao'?<section className="grid"><Fila territorio={territorio} selecionada={chave} onSelecionar={setChave} versao={versao} registrarNavegacao={setProximo}/><Cliente360 chave={chave} versao={versao}/><RegistroTratativa chave={chave} onRegistrado={aposRegistrar} onErro={avisar}/></section>:tela==='casos'?<Casos chaveSelecionada={chave} onAvisar={avisar}/>:<HistoricoTratativas versao={versao} onSelecionarCliente={c=>{setChave(c);setTela('operacao')}}/>}<div className="foot">BERÇÁRIO ANTICHURN · CENTRAL DE TRATATIVAS · Planejamento e Performance Comercial · M.I.S · São Paulo Interior</div></main><Toast msg={toast}/></>
}
