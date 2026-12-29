// Pure toast queue logic (tested): stack up to 3, newest last; a repeated
// message refreshes instead of stacking duplicates.
export const MAX_TOASTS = 3
export function toastDuration(msg, type) {
  const base = type === 'error' ? 4200 : 2400
  return Math.min(7000, base + Math.max(0, String(msg || '').length - 40) * 28)
}
export function enqueueToast(list, toast) {
  const rest = list.filter(x => x.msg !== toast.msg)
  return [...rest, toast].slice(-MAX_TOASTS)
}
export function dismissToast(list, id) {
  return list.filter(x => x.id !== id)
}
