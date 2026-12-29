import { useStore, hasData } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api, requireUser, isServerUnavailable, registerLocalAccount, loginLocalAccount, hasLocalAccount } from '../lib/api.js'
import { t } from '../lib/i18n.js'
import { inviteField, inviteMissingMessage, inviteRejectedMessage } from '../lib/onboarding.js'
import { useState, useEffect, useRef } from 'react'
import Icon from '../components/Icon.jsx'
import { Button, PasswordField, FieldError } from '../components/ui.jsx'
import { emailError, nameError, passwordError, confirmError, requiredError } from '../lib/validate.js'

function RegisterSheet({ close, initialEmail = '' }) {
  const { setUser, pushState, pullState } = useStore()
  const [name, setName] = useState('')
  const [email, setEmail] = useState(initialEmail)
  const [recoveryCode, setRecoveryCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [code, setCode] = useState('')
  const [inviteOnly, setInviteOnly] = useState(null) // null = ainda não sabemos se o código é obrigatório
  const [busy, setBusy] = useState(false)
  const [touched, setTouched] = useState({})
  const touch = k => setTouched(t => ({ ...t, [k]: true }))
  const nameRef = useRef(null); const emailRef = useRef(null)
  const passwordRef = useRef(null); const confirmRef = useRef(null); const codeRef = useRef(null)

  useEffect(() => { api('/api/config').then(c => setInviteOnly(!!c.invite_only)).catch(() => {}) }, [])

  const submit = async () => {
    if (busy) return
    // Lê o valor real dos campos: o preenchimento automático do Android
    // (WebView) pode preencher sem disparar o onChange do React, e o estado
    // ficaria vazio mesmo com a tela preenchida.
    const name = (nameRef.current?.value ?? '').trim()
    const email = (emailRef.current?.value ?? '').trim().toLowerCase()
    const password = (passwordRef.current?.value ?? '').normalize('NFC')
    const confirm = (confirmRef.current?.value ?? '').normalize('NFC')
    const code = (codeRef.current?.value ?? '').trim().toUpperCase()
    setTouched({ name: true, email: true, password: true, confirm: true })
    if (nameError(name) || emailError(email) || passwordError(password) || confirmError(password, confirm)) return
    const missingInvite = inviteMissingMessage(inviteOnly, code)
    if (missingInvite) return useUI.getState().toast(missingInvite)
    setBusy(true)
    try {
      // Conta online primeiro; requireUser garante user.name válido.
      const result = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, code })
      })
      const user = requireUser(result)
      setUser(user)
      if (result.recoveryCode) setRecoveryCode(result.recoveryCode)
      if (hasData(useStore.getState().S)) {
        await pushState()
        useUI.getState().toast('Cadastro criado! Seus dados deste dispositivo foram associados à conta.')
      } else {
        await pullState()
        useUI.getState().toast('Bem-vindo(a), ' + user.name + '!')
      }
    } catch (e) {
      if (!isServerUnavailable(e)) {
        if (e.code === 'account_not_found') { useUI.getState().toast(e.message, 'error'); return }
        useUI.getState().toast(inviteRejectedMessage(e) || e.message || 'Não foi possível criar a conta.')
        return
      }
      // Sem servidor: cria a conta local neste aparelho e entra.
      try {
        const user = await registerLocalAccount({ name, email, password })
        setUser(user)
        close()
        useUI.getState().toast('Não conseguimos conectar agora, ' + user.name + ': sua conta foi criada só neste aparelho. Seu treino fica salvo aqui e seu treinador não vê.')
      } catch (localError) {
        useUI.getState().toast(localError.message || 'Não foi possível criar sua conta neste aparelho.')
      }
    } finally { setBusy(false) }
  }

  if (recoveryCode) return <>
    <h3>guarde seu código de recuperação</h3>
    <div className="muted small" style={{ marginBottom: 14, lineHeight: 1.6 }}>
      Conta criada! Este código é a sua chave para trocar a senha se esquecer.
      Ele aparece <strong>só agora</strong>: anote ou tire uma foto e guarde em lugar seguro. Não compartilhe com ninguém.
    </div>
    <div className="input" style={{ textAlign: 'center', fontWeight: 700, letterSpacing: 1, userSelect: 'all' }}>{recoveryCode}</div>
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={close}>Guardei, entrar no JeffGyn</Button>
  </>

  return <>
    <h3>criar sua conta</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>
      Cadastre seu nome, e-mail e uma senha. Você usará esses dados para entrar no JeffGyn.
      Com a conta criada, seu treino fica salvo nela e seu treinador consegue ver. Se a conexão falhar, a conta é criada só neste aparelho e seu treinador não vê seu treino.
    </div>
    <input ref={nameRef} className="input" name="name" placeholder="Nome completo" maxLength={40} autoComplete="name" value={name} onChange={e => setName(e.target.value)} onBlur={() => touch('name')} aria-invalid={touched.name && !!nameError(name)} />
    {touched.name && <FieldError>{nameError(name)}</FieldError>}
    <div style={{ height: 10 }} />
    <input ref={emailRef} className="input" type="email" name="email" placeholder="E-mail" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} onBlur={() => touch('email')} aria-invalid={touched.email && !!emailError(email)} />
    {touched.email && <FieldError>{emailError(email)}</FieldError>}
    <div style={{ height: 10 }} />
    <PasswordField inputRef={passwordRef} name="password" placeholder="Crie uma senha (mín. 8 caracteres)" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} onBlur={() => touch('password')} aria-invalid={touched.password && !!passwordError(password)} />
    {touched.password && <FieldError>{passwordError(password)}</FieldError>}
    <div style={{ height: 10 }} />
    <PasswordField inputRef={confirmRef} name="confirm-password" placeholder="Confirme a senha" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} onBlur={() => touch('confirm')} aria-invalid={touched.confirm && !!confirmError(password, confirm)} showLabel="Mostrar confirmação da senha" hideLabel="Ocultar confirmação da senha" />
    {touched.confirm && <FieldError>{confirmError(password, confirm)}</FieldError>}
    <div style={{ height: 10 }} />
    <input ref={codeRef} className="input" placeholder={inviteField(inviteOnly).placeholder} maxLength={40} autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={code} onChange={e => setCode(e.target.value.toUpperCase())} />
    <div className="dim small" style={{ marginTop: 6, lineHeight: 1.5 }}>{inviteField(inviteOnly).help}</div>
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={submit} busy={busy}>{busy ? 'Criando conta…' : 'Criar minha conta'}</Button>
    <div className="dim small" style={{ marginTop: 12 }}>Use uma senha exclusiva e não compartilhe seus dados de acesso.</div>
  </>
}

function RecoverSheet({ close, initialEmail = '' }) {
  const { setUser, pullState } = useStore()
  const [email, setEmail] = useState(initialEmail)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [newCode, setNewCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [touched, setTouched] = useState({})
  const touch = k => setTouched(t => ({ ...t, [k]: true }))
  const emailRef = useRef(null); const codeRef = useRef(null)
  const passwordRef = useRef(null); const confirmRef = useRef(null)

  const submit = async () => {
    if (busy) return
    const email = (emailRef.current?.value ?? '').trim().toLowerCase()
    const recoveryCode = (codeRef.current?.value ?? '').trim()
    const password = (passwordRef.current?.value ?? '').normalize('NFC')
    const confirm = (confirmRef.current?.value ?? '').normalize('NFC')
    setTouched({ email: true, code: true, password: true, confirm: true })
    if (emailError(email) || requiredError(recoveryCode, 'o código de recuperação') || passwordError(password) || confirmError(password, confirm)) return
    setBusy(true)
    try {
      const result = await api('/api/auth/recover', {
        method: 'POST',
        body: JSON.stringify({ email, recoveryCode, newPassword: password })
      })
      const user = requireUser(result)
      setUser(user)
      await pullState()
      if (result.recoveryCode) setNewCode(result.recoveryCode)
      else close()
    } catch (e) {
      useUI.getState().toast(isServerUnavailable(e)
        ? 'Não conseguimos conectar agora. Confira sua internet e tente de novo.'
        : (e.message || 'Não foi possível redefinir a senha.'))
    } finally { setBusy(false) }
  }

  if (newCode) return <>
    <h3>senha trocada — guarde o código novo</h3>
    <div className="muted small" style={{ marginBottom: 14, lineHeight: 1.6 }}>
      Sua senha foi redefinida e as outras sessões foram encerradas. O código antigo não vale mais;
      este é o novo, e ele aparece <strong>só agora</strong>:
    </div>
    <div className="input" style={{ textAlign: 'center', fontWeight: 700, letterSpacing: 1, userSelect: 'all' }}>{newCode}</div>
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={close}>Guardei, entrar no JeffGyn</Button>
  </>

  return <>
    <h3>esqueci minha senha</h3>
    <div className="muted small" style={{ marginBottom: 14, lineHeight: 1.6 }}>
      Informe seu e-mail, o código de recuperação que você guardou no cadastro e uma senha nova.
      Se não tiver o código, peça ao administrador para redefinir sua senha.
    </div>
    <input ref={emailRef} className="input" type="email" name="email" placeholder="E-mail" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} onBlur={() => touch('email')} aria-invalid={touched.email && !!emailError(email)} />
    {touched.email && <FieldError>{emailError(email)}</FieldError>}
    <div style={{ height: 10 }} />
    <input ref={codeRef} className="input" placeholder="Código de recuperação" maxLength={40} autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={code} onChange={e => setCode(e.target.value.toUpperCase())} onBlur={() => touch('code')} aria-invalid={touched.code && !!requiredError(code, 'o código de recuperação')} />
    {touched.code && <FieldError>{requiredError(code, 'o código de recuperação')}</FieldError>}
    <div style={{ height: 10 }} />
    <PasswordField inputRef={passwordRef} name="new-password" placeholder="Nova senha (mín. 8 caracteres)" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} onBlur={() => touch('password')} aria-invalid={touched.password && !!passwordError(password)} />
    {touched.password && <FieldError>{passwordError(password)}</FieldError>}
    <div style={{ height: 10 }} />
    <PasswordField inputRef={confirmRef} name="confirm-new-password" placeholder="Confirme a nova senha" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} onBlur={() => touch('confirm')} aria-invalid={touched.confirm && !!confirmError(password, confirm)} showLabel="Mostrar confirmação da senha" hideLabel="Ocultar confirmação da senha" />
    {touched.confirm && <FieldError>{confirmError(password, confirm)}</FieldError>}
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={submit} busy={busy}>{busy ? 'Redefinindo…' : 'Redefinir minha senha'}</Button>
  </>
}

export default function Login() {
  const { setUser, pullState } = useStore()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [touched, setTouched] = useState({})
  const touch = k => setTouched(t => ({ ...t, [k]: true }))
  const emailRef = useRef(null); const passwordRef = useRef(null)

  const enterLocal = async (email, password) => {
    const user = await loginLocalAccount({ email, password })
    setUser(user)
    useUI.getState().toast('Bem-vindo(a) de volta, ' + user.name + '! Seu treino está salvo só neste aparelho e seu treinador não vê.')
  }

  const signIn = async () => {
    if (busy) return
    // Valor real dos campos (autofill do Android pode não atualizar o estado).
    const email = (emailRef.current?.value ?? '').trim().toLowerCase()
    const password = (passwordRef.current?.value ?? '').normalize('NFC')
    setTouched({ email: true, password: true })
    if (emailError(email) || !password) return
    setBusy(true)
    try {
      const result = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      })
      const user = requireUser(result)
      setUser(user)
      await pullState()
      useUI.getState().toast('Bem-vindo(a) de volta, ' + user.name + '!')
    } catch (e) {
      // Conta online inexistente (ex.: servidor reiniciou e apagou, ou e-mail
      // trocado): oferece criar a conta já com o e-mail preenchido, em vez
      // de dizer que a senha está errada.
      if (e.code === 'account_not_found' && !hasLocalAccount(email)) {
        useUI.getState().toast(e.message, 'error')
        useUI.getState().openSheet(close => <RegisterSheet close={close} initialEmail={email} />)
        return
      }
      // Sem servidor (ou conta online inexistente) com conta local neste
      // aparelho: entra local em vez de mostrar erro técnico.
      if (isServerUnavailable(e) || (e.code === 'account_not_found' && hasLocalAccount(email))) {
        try {
          await enterLocal(email, password)
          return
        } catch (localError) {
          // Distingue: servidor fora do ar + conta local recusando NÃO é
          // "senha online incorreta" — dizer isso evita trocar a senha à toa.
          useUI.getState().toast(isServerUnavailable(e)
            ? 'Não conseguimos conectar e a senha não conferiu com a conta salva neste aparelho. Confira sua internet e tente de novo.'
            : (e.message || 'Não foi possível entrar.'))
          return
        }
      }
      useUI.getState().toast(e.message || 'Não foi possível entrar.', 'error')
    } finally { setBusy(false) }
  }

  const head = <>
    <div style={{ fontSize: 54, display: 'flex', justifyContent: 'center', color: 'var(--acc)' }}><Icon name="dumbbell" /></div>
    <h1 style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-.028em', margin: '10px 0 4px' }}>Meu JeffGyn</h1>
  </>
  const wrap = { display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: '78vh', textAlign: 'center' }

  return (
    <div className="narrow" style={wrap}>
      {head}
      <div className="muted" style={{ marginBottom: 24 }}>Seus treinos. Seus pesos. Seu perfil.</div>
      <input ref={emailRef} className="input" type="email" name="email" placeholder="Seu e-mail" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} onBlur={() => touch('email')} aria-invalid={touched.email && !!emailError(email)} onKeyDown={e => e.key === 'Enter' && signIn()} />
      {touched.email && <FieldError>{emailError(email)}</FieldError>}
      <div style={{ height: 10 }} />
      <PasswordField inputRef={passwordRef} name="password" placeholder="Sua senha" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} onBlur={() => touch('password')} aria-invalid={touched.password && !password} onKeyDown={e => e.key === 'Enter' && signIn()} />
      {touched.password && !password && <FieldError>Informe a senha.</FieldError>}
      <div style={{ height: 14 }} />
      <Button variant="primary" icon="person" onClick={signIn} busy={busy}>{busy ? 'Entrando…' : 'Entrar com e-mail e senha'}</Button>
      <div style={{ height: 10 }} />
      <Button icon="sparkles" onClick={() => useUI.getState().openSheet(close => <RegisterSheet close={close} initialEmail={(emailRef.current?.value ?? '').trim().toLowerCase()} />)}>Criar conta de aluno</Button>
      <div style={{ height: 6 }} />
      <button className="btn ghost" onClick={() => useUI.getState().openSheet(close => <RecoverSheet close={close} initialEmail={(emailRef.current?.value ?? '').trim().toLowerCase()} />)}>Esqueci minha senha</button>
      <div style={{ height: 10 }} />
      <div className="dim small" style={{ marginTop: 22, lineHeight: 1.5 }}>
        Acesse com seu e-mail e senha. Cada aluno tem seus próprios treinos.
        Na sua conta, seu treino fica salvo e seu treinador consegue ver. Sem internet, você entra com a conta salva neste aparelho — nesse caso, seu treinador não vê seu treino.
      </div>
    </div>
  )
}
