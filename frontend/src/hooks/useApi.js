import { useCallback, useEffect, useRef, useState } from 'react'

// Executa uma chamada da API controlando loading/erro e descartando respostas antigas.
export function useApi(fn, deps = []) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const seq = useRef(0)

  const executar = useCallback(() => {
    const id = ++seq.current
    setLoading(true); setError(null)
    return fn()
      .then((d) => { if (id === seq.current) setData(d) })
      .catch((e) => { if (id === seq.current) setError(e) })
      .finally(() => { if (id === seq.current) setLoading(false) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  useEffect(() => { executar() }, [executar])
  return { data, loading, error, recarregar: executar }
}
