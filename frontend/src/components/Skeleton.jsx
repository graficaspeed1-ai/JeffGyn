// Grey shimmering placeholder that mirrors the shape of the content coming in,
// so loading screens show structure instead of blank space or "Carregando…".
export function SkeletonLine({ w = '100%', h = 14, style }) {
  return <div className="skel" style={{ width: w, height: h, ...style }} aria-hidden="true" />
}
export function SkeletonRows({ rows = 4 }) {
  return (
    <div role="status" aria-label="Carregando" style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: '6px 2px' }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="skel" style={{ width: 40, height: 40, borderRadius: 12, flex: 'none' }} aria-hidden="true" />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <SkeletonLine w={i % 2 ? '55%' : '72%'} />
            <SkeletonLine w={i % 2 ? '38%' : '45%'} h={11} />
          </div>
        </div>
      ))}
    </div>
  )
}
export function SkeletonScreen() {
  return (
    <div id="app" role="status" aria-label="Carregando">
      <div style={{ padding: '28px 20px 0', display: 'flex', flexDirection: 'column', gap: 22 }}>
        <SkeletonLine w="46%" h={26} />
        <div className="skel" style={{ height: 150, borderRadius: 24 }} aria-hidden="true" />
        <SkeletonRows rows={4} />
      </div>
    </div>
  )
}
