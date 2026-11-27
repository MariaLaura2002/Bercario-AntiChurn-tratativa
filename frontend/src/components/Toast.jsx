export default function Toast({ msg }) {
  return <div className={`toast ${msg ? 'on' : ''}`} role="status" aria-live="polite">{msg}</div>
}
