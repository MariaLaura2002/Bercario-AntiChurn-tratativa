// Única camada que conhece as URLs da API. Componentes só chamam estas funções.
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(msg, status) { super(msg); this.status = status }
}

async function req(caminho, opcoes = {}) {
  let resp
  try {
    resp = await fetch(`${BASE}/api${caminho}`, {
      headers: { 'Content-Type': 'application/json' }, ...opcoes,
    })
  } catch {
    throw new ApiError('API indisponível. Verifique se o backend está rodando (PowerShell 1).', 0)
  }
  if (!resp.ok) {
    let detalhe = resp.statusText
    try { const j = await resp.json(); detalhe = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail) } catch {}
    // 500/502/504 do proxy do Vite = backend fora do ar
    if (resp.status >= 500) detalhe = `Erro ${resp.status} na API. Backend fora do ar ou com erro — veja o PowerShell 1.`
    throw new ApiError(detalhe, resp.status)
  }
  return resp.json()
}

const qs = (p) => {
  const u = new URLSearchParams()
  Object.entries(p || {}).forEach(([k, v]) => { if (v !== '' && v != null) u.append(k, v) })
  const s = u.toString()
  return s ? `?${s}` : ''
}

export const api = {
  health: () => req('/health'),
  recarregar: () => req('/recarregar', { method: 'POST' }),
  filtros: (params = {}) => req(`/filtros${qs(params)}`),
  kpis: (filtros) => req(`/kpis${qs(filtros)}`),
  fila: (params) => req(`/fila${qs(params)}`),
  cliente: (chave) => req(`/clientes/${encodeURIComponent(chave)}`),
  tratativas: (chave) => req(`/tratativas${qs({ chave })}`),
  registrarTratativa: (dados) => req('/tratativas', { method: 'POST', body: JSON.stringify(dados) }),
  demandasAssumidas: () => req('/demandas/assumidas'),
  assumirDemanda: (chave, responsavel) => req(`/demandas/${encodeURIComponent(chave)}/assumir`, { method: 'POST', body: JSON.stringify({ responsavel }) }),
  liberarDemanda: (chave, responsavel) => req(`/demandas/${encodeURIComponent(chave)}/assumir${qs({ responsavel })}`, { method: 'DELETE' }),
}
