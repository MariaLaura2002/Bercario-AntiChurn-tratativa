// Componentes padrão de loading / erro / vazio
export const Carregando = ({ texto = 'carregando…' }) => <div className="estado">{texto}</div>
export const Erro = ({ erro, onTentar }) => (
  <div className="estado erro">
    ⚠ {erro?.message || 'Erro inesperado'}
    {onTentar && <button type="button" className="btn" onClick={onTentar}>tentar de novo</button>}
  </div>
)
export const Vazio = ({ texto }) => <div className="estado">{texto}</div>
