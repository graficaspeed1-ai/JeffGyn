import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import Icon, { ICON_NAMES } from './Icon.jsx'
import { PasswordField } from './ui.jsx'

// Regression: Login referenced eye/eye-off icons that did not exist in the icon
// set, so the show/hide button rendered invisible. These tests pin the icons
// and the field's initial (hidden) accessible state.
describe('eye icons', () => {
  it('exist in the icon set and render an svg', () => {
    expect(ICON_NAMES).toContain('eye')
    expect(ICON_NAMES).toContain('eye-off')
    expect(renderToString(<Icon name="eye" />)).toContain('<svg')
    expect(renderToString(<Icon name="eye-off" />)).toContain('<svg')
  })
})

describe('PasswordField', () => {
  it('starts hidden with an accessible show toggle', () => {
    const html = renderToString(
      <PasswordField placeholder="Sua senha" autoComplete="current-password" value="segredo" onChange={() => {}} />
    )
    expect(html).toContain('type="password"')
    expect(html).toContain('aria-label="Mostrar senha"')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('aria-controls=')
    expect(html).toContain('<svg')
    // Android keyboard must not capitalize/correct the password, especially
    // with the eye open (type=text) — that made the APK reject a password
    // that worked on the web.
    expect(html).toContain('autoCapitalize="none"')
    expect(html).toContain('autoCorrect="off"')
  })

  it('uses custom labels (e.g. confirm password / API key)', () => {
    const html = renderToString(
      <PasswordField value="" onChange={() => {}} showLabel="Mostrar chave da API" hideLabel="Ocultar chave da API" />
    )
    expect(html).toContain('aria-label="Mostrar chave da API"')
  })
})
