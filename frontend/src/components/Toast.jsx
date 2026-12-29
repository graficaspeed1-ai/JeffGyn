import { useUI } from '../store/useUI.js'
// Stacked, tappable toasts (success / error / info). Replaces browser alert():
// nothing blocks the screen, errors stay longer and are marked in red.
export default function Toast() {
  const toasts = useUI(s => s.toasts)
  const dismiss = useUI(s => s.dismissToast)
  if (!toasts.length) return null
  return (
    <div id="toast-stack">
      {toasts.map(x => (
        <button key={x.id} type="button" className={'toast-item show' + (x.type === 'error' ? ' error' : x.type === 'success' ? ' success' : '')}
          role={x.type === 'error' ? 'alert' : 'status'} onClick={() => dismiss(x.id)}>
          {x.msg}
        </button>
      ))}
    </div>
  )
}
