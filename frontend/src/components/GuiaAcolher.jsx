import { useEffect, useState } from 'react'
import { ACOLHER } from '../constants/acolher.js'

export default function GuiaAcolher({ chave }) {
  const [step, setStep] = useState(0)
  useEffect(() => setStep(0), [chave])
  return (
    <>
      <div className="ch" style={{ borderTop: '1px solid var(--line)' }}><span className="t"><em>[03]</em>GUIA DE ABORDAGEM · A.C.O.L.H.E.R</span><span className="x">clique nas etapas</span></div>
      <div className="ac" style={{ paddingTop: 12 }}>
        <div className="steps">
          {ACOLHER.map((a, i) => (
            <div key={a[0]} className={`st ${i === step ? 'on' : i < step ? 'done' : ''}`} onClick={() => setStep(i)}>
              <div className="L">{a[0]}</div><div className="n">{a[1]}</div><div className="d">{a[2]}</div>
            </div>
          ))}
        </div>
        <div className="say"><b>{ACOLHER[step][1].toUpperCase()} · COMO FAZER</b>{ACOLHER[step][3]}</div>
      </div>
    </>
  )
}
