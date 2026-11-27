const COR = { lig: 'var(--cy)', vt: '#C9A227', churn: 'var(--ch)' }
const LANES = [['lig', 'LIGAÇÕES', 28], ['vt', 'VISITAS', 62], ['desfecho', 'DESFECHO', 96]]
const X = (d) => `calc(84px + (100% - 94px) * ${Math.min(30, Math.max(0, d)) / 30})`

export default function Timeline({ eventos, diaVida }) {
  return (
    <div className="tl">
      <div className="tlh"><span>D0</span><span>D7</span><span>D15</span><span>D22</span><span>D30</span></div>
      <div className="track">
        <div className="win" style={{ left: X(diaVida), right: 10 }} />
        {LANES.map(([id, nome, top]) => (
          <div key={id}><div className="lane" style={{ top }} /><div className="lanel" style={{ top }}>{nome}</div></div>
        ))}
        {eventos.map((e, i) => {
          const top = LANES.find((l) => l[0] === e.lane)[2]
          return <div key={i} className={`ev ${e.tipo !== 'lig' ? 'sq' : ''}`} data-t={e.texto} title={e.texto}
            style={{ left: X(e.dia), top, background: COR[e.tipo] }} />
        })}
        <div className="today" style={{ left: X(diaVida) }}><span>HOJE · D+{diaVida}</span></div>
      </div>
      <div className="leg">
        <span><i style={{ background: 'var(--cy)' }} />1ª ligação</span>
        <span><i style={{ background: '#C9A227', borderRadius: 2 }} />1ª VT</span>
        <span><i style={{ background: 'var(--ch)', borderRadius: 2 }} />churn</span>
        <span>· a base traz só o dia do 1º evento; demais aparecem como contagem</span>
      </div>
    </div>
  )
}
