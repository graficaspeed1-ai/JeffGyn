import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore, DEF, hasData } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { ACCENTS, todayISO, localTZ } from '../lib/format.js'
import { effortOf } from '../lib/history.js'
import { api, IS_ANDROID } from '../lib/api.js'
import { accountWhereText } from '../lib/onboarding.js'
import { pushSupported, enablePush, disablePush, sendTestPush } from '../lib/push.js'
import { wakeLockSupported } from '../lib/wakelock.js'
import { t, LANGS, INSTR_LANGS } from '../lib/i18n.js'
import { DEMO, REPO } from '../lib/demo.js'
import { MOBILE, shareExport, syncReminder } from '../lib/mobile.js'
import { loadStarterPlan, confirmSheet, importFromApp } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { Section, Row, SelectRow, Switch, Segmented, Button, TextField, PasswordField, FieldError } from '../components/ui.jsx'
import { passwordError, confirmError } from '../lib/validate.js'

function ChangePasswordSheet({ close }) {
  const toast = useUI(s => s.toast)
  const [busy, setBusy] = useState(false)
  const [cur, setCur] = useState(''); const [newPw, setNewPw] = useState(''); const [conf, setConf] = useState('')
  const [touched, setTouched] = useState({})
  const touch = k => setTouched(t => ({ ...t, [k]: true }))
  const curRef = useRef(null); const newRef = useRef(null); const confRef = useRef(null)
  const submit = async () => {
    if (busy) return
    const currentPassword = (curRef.current?.value ?? '').normalize('NFC')
    const newPassword = (newRef.current?.value ?? '').normalize('NFC')
    const confirm = (confRef.current?.value ?? '').normalize('NFC')
    setTouched({ cur: true, newPw: true, conf: true })
    if (!currentPassword || passwordError(newPassword) || confirmError(newPassword, confirm)) return
    setBusy(true)
    try {
      await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) })
      close()
      toast('Senha trocada! Use a nova senha no site e no app.')
    } catch (e) {
      toast(e.message || 'Não foi possível trocar a senha.', 'error')
    } finally { setBusy(false) }
  }
  return <>
    <h3>trocar senha</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>Informe a senha atual e a nova. As outras sessões serão encerradas.</div>
    <PasswordField inputRef={curRef} name="current-password" placeholder="Senha atual" autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} onBlur={() => touch('cur')} aria-invalid={touched.cur && !cur} />
    {touched.cur && !cur && <FieldError>Informe a senha atual.</FieldError>}
    <div style={{ height: 10 }} />
    <PasswordField inputRef={newRef} name="new-password" placeholder="Nova senha (mín. 8 caracteres)" autoComplete="new-password" value={newPw} onChange={e => setNewPw(e.target.value)} onBlur={() => touch('newPw')} aria-invalid={touched.newPw && !!passwordError(newPw)} />
    {touched.newPw && <FieldError>{passwordError(newPw)}</FieldError>}
    <div style={{ height: 10 }} />
    <PasswordField inputRef={confRef} name="confirm-new-password" placeholder="Confirme a nova senha" autoComplete="new-password" value={conf} onChange={e => setConf(e.target.value)} onBlur={() => touch('conf')} aria-invalid={touched.conf && !!confirmError(newPw, conf)} showLabel="Mostrar confirmação da senha" hideLabel="Ocultar confirmação da senha" />
    {touched.conf && <FieldError>{confirmError(newPw, conf)}</FieldError>}
    <div style={{ height: 14 }} />
    <Button variant="primary" onClick={submit} busy={busy}>{busy ? 'Trocando…' : 'Trocar senha'}</Button>
  </>
}

export default function Settings() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const { update, replaceState, setUser, pullState, pushState, signOut, signOutAll, resetDemo } = useStore()
  const toast = useUI(s => s.toast)
  const fileRef = useRef(null)
  const importRef = useRef(null)
  const wakeOK = wakeLockSupported()

  const doExport = async () => {
    const json = JSON.stringify(S, null, 2)
    const name = 'opengym-backup-' + todayISO() + '.json'
    // WKWebView can't download blob URLs — the native build hands the file to the share sheet.
    if (MOBILE) {
      try { await shareExport(json, name); toast(t('Backup exported')) } catch (e) { /* share sheet dismissed */ }
      return
    }
    const blob = new Blob([json], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href)
    toast(t('Backup exported'))
  }
  const doImport = ev => {
    const f = ev.target.files[0]; if (!f) return
    const rd = new FileReader()
    rd.onload = () => {
      try {
        const data = JSON.parse(rd.result)
        if (!data.workouts || !data.routines) throw new Error('not an openGym backup')
        confirmSheet({ title: t('Import backup?'), message: t('This replaces all current data with the backup file.'), confirmText: t('Import'), danger: true, onConfirm: () => { replaceState(Object.assign(JSON.parse(JSON.stringify(DEF)), data), true); toast(t('Backup imported')) } })
      } catch (e) { toast(t('Import failed: {0}', e.message)) }
    }
    rd.readAsText(f)
  }
  const signOutEverywhere = () => confirmSheet({
    title: t('Sign out everywhere?'),
    message: 'Você sai da sua conta em todos os aparelhos, incluindo este. Seu treino continua guardado na conta — entre novamente quando quiser.',
    confirmText: t('Sign out everywhere'), danger: true,
    onConfirm: async () => {
      try { await signOutAll(); nav('/home'); toast(t('Signed out on all devices')) }
      catch (e) { toast(t('Could not sign out everywhere — you are still signed in.')) }
    },
  })

  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" onClick={() => nav('/home')} aria-label={t('Home')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginLeft: 10 }}><h1>{t('Settings')}</h1></div>
    </div>

    {/* ---------- account (demo and mobile builds have nothing to sign in to) ---------- */}
    <Section title={MOBILE ? t('Your data') : DEMO ? t('Demo') : t('Account')}>
      {MOBILE ? <>
        {user && !user.local
          ? <Row icon="personCircle" iconTint="var(--grey)" title={user.name} subtitle={(user.email ? user.email + ' · ' : '') + accountWhereText(user)} />
          : <Row icon="lock" iconTint="var(--acc)" title="Seu treino fica só neste aparelho" subtitle={accountWhereText(user)} />}
        {user && !user.local && <Row icon="personCircle" iconTint="var(--teal)" title="Minha mensalidade e anamnese" subtitle="Valor, vencimento, status e suas informações de saúde" accessory="chevron" onClick={() => nav('/minha-conta')} />}
        {user?.admin && !user.local && <Row icon="wrench" iconTint="var(--indigo)" title="Administrar alunos e treinos" subtitle="Editar fichas e plano semanal de cada aluno" accessory="chevron" onClick={() => nav('/admin')} />}
        {user && !user.local && <Row icon="lock" iconTint="var(--grey)" title="Trocar senha" subtitle={user.email || 'Sua conta'} accessory="chevron" onClick={() => useUI.getState().openSheet(close => <ChangePasswordSheet close={close} />)} />}
        <Row icon="lock" iconTint="var(--acc)" title={t('All data stays on this phone')} subtitle={t('Faça backups regularmente usando a opção Exportar abaixo.')} />
        <Row icon="rocket" iconTint="var(--indigo)" title={t('Self-host openGym')} subtitle={t('Acesso seguro e sincronização entre seus dispositivos.')} accessory="chevron"
          onClick={() => window.open(REPO, '_blank', 'noopener')} />
        {(!user || user.local) && <Row icon="rocket" iconTint="var(--indigo)" title="Entrar na sua conta" subtitle="Para seu treino ficar salvo na conta, seu treinador conseguir ver e você entrar de outro aparelho." accessory="chevron"
          onClick={() => confirmSheet({ title: 'Entrar na sua conta?', message: 'Você sai da conta salva neste aparelho e vai para a tela de login. Seu treino NÃO é apagado: continua guardado aqui e passa para a conta que entrar — aí seu treinador consegue ver.', confirmText: 'Ir para o login', onConfirm: async () => { await signOut(); nav('/home') } })} />}
        {user && <Row icon="signOut" iconTint="var(--red)" title="Sair" subtitle={user.local ? 'Sai sem apagar o treino salvo neste aparelho.' : 'Guarda seu treino na sua conta e sai neste aparelho.'} danger
          onClick={() => confirmSheet({ title: 'Sair?', message: user.local ? 'Seu treino continua guardado só neste aparelho e seu treinador não vê. Depois você pode entrar na sua conta.' : 'Seu treino fica guardado na sua conta e é apagado deste aparelho. Entrando de novo, ele volta.', confirmText: 'Sair', danger: true, onConfirm: async () => { await signOut(); nav('/home') } })} />}
      </> : DEMO ? <>
        <Row icon="sparkles" iconTint="var(--acc)" title={t('You’re in the demo')} subtitle={t('Example data, stored only in this browser — change anything you like.')} />
        <Row icon="reset" iconTint="var(--blue)" title={t('Reset demo data')} accessory="chevron"
          onClick={() => confirmSheet({ title: t('Reset demo data?'), message: t('Puts the example plan, workouts and weigh-ins back the way they started.'), confirmText: t('Reset'), onConfirm: () => { resetDemo(); nav('/home'); toast(t('Demo data reset')) } })} />
        <Row icon="rocket" iconTint="var(--indigo)" title={t('Self-host openGym')} subtitle={t('Passkey sign-in, sync across your devices, your own data.')} accessory="chevron"
          onClick={() => window.open(REPO, '_blank', 'noopener')} />
      </> : user ? <>
        <Row icon="personCircle" iconTint="var(--grey)" title={user.name} subtitle={(user.email ? user.email + ' · ' : '') + accountWhereText(user)} />
        {user.admin && <Row icon="wrench" iconTint="var(--indigo)" title={t('Admin dashboard')} accessory="chevron" onClick={() => nav('/admin')} />}
        {!user.local && <Row icon="personCircle" iconTint="var(--teal)" title="Minha mensalidade e anamnese" subtitle="Valor, vencimento, status e suas informações de saúde" accessory="chevron" onClick={() => nav('/minha-conta')} />}
        {!user.local && <Row icon="lock" iconTint="var(--grey)" title="Trocar senha" accessory="chevron" onClick={() => useUI.getState().openSheet(close => <ChangePasswordSheet close={close} />)} />}
        <Row icon="signOut" iconTint="var(--red)" title={t('Sign out')} danger onClick={() => confirmSheet({ title: t('Sign out?'), message: user.local ? 'Seu treino continua guardado só neste aparelho e seu treinador não vê. Depois você pode entrar na sua conta.' : 'Seu treino fica guardado na sua conta e é apagado deste aparelho. Entrando de novo, ele volta.', confirmText: t('Sign out'), danger: true, onConfirm: () => { signOut(); nav('/home') } })} />
        <Row icon="shield" iconTint="var(--red)" title={t('Sign out everywhere')} subtitle={t('Ends this profile’s sessions on all your devices.')} danger onClick={signOutEverywhere} />
      </> : (
        <Row icon="lock" iconTint="var(--grey)" title="Entre com e-mail e senha para acessar sua conta." />
      )}
    </Section>

    <Section title="Dados para personalizar seus treinos" footer="Essas informações são usadas pela IA para adaptar as sugestões. Mantenha os dados atualizados.">
      <div style={{ padding: '10px 14px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <label className="small">Idade (anos)
          <input className="input" type="number" min="13" max="100" placeholder="Ex.: 30" value={S.profile?.age ?? ''} onChange={e => update(s => { s.profile = { ...(s.profile || {}), age: e.target.value === '' ? null : Math.max(13, Math.min(100, Number(e.target.value))) } })} />
        </label>
        <label className="small">Altura (cm)
          <input className="input" type="number" min="100" max="250" placeholder="Ex.: 170" value={S.profile?.heightCm ?? ''} onChange={e => update(s => { s.profile = { ...(s.profile || {}), heightCm: e.target.value === '' ? null : Math.max(100, Math.min(250, Number(e.target.value))) } })} />
        </label>
        <label className="small" style={{ gridColumn: '1 / -1' }}>Peso atual (kg)
          <input className="input" type="number" min="25" max="350" step="0.1" placeholder="Ex.: 70" value={S.profile?.weightKg ?? (S.bodyweight?.length ? Number((S.bodyweight[S.bodyweight.length - 1].w / (S.unit === 'lb' ? 2.20462 : 1)).toFixed(1)) : '')} onChange={e => update(s => { s.profile = { ...(s.profile || {}), weightKg: e.target.value === '' ? null : Math.max(25, Math.min(350, Number(e.target.value))) } })} />
        </label>
      </div>
    </Section>

    {/* ---------- general ---------- */}
    <Section title={t('General')} footer={t('Note: switching units only changes the label — logged numbers are not converted.')}>
      <SelectRow
        icon="globe" iconTint="var(--blue)" title={t('Language')}
        value={S.lang || 'en'} onChange={v => update(s => { s.lang = v })}
        options={Object.entries(LANGS).map(([k, name]) => ({
          value: k, label: name,
          subtitle: INSTR_LANGS.includes(k) ? null : t("Exercise instructions aren't available in this language yet — they stay in English."),
        }))}
      />
      <Row icon="scale" iconTint="var(--teal)" title={t('Weight unit')}>
        <Segmented className="seg-inline"
          options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
          value={S.unit} onChange={v => update(s => { s.unit = v })} />
      </Row>
    </Section>

    {/* ---------- during a workout ---------- */}
    <Section title={t('During a workout')} footer={wakeOK ? t('The screen stays on while a workout is running, so you don’t have to unlock your phone between sets.') : null}>
      <SelectRow icon="timer" iconTint="var(--orange)" title={t('Rest timer')}
        value={S.restSec} onChange={v => update(s => { s.restSec = v })}
        options={[60, 90, 120, 150, 180].map(v => ({ value: v, label: v + 's' }))} />
      {(wakeOK || !MOBILE) && (
        <Row icon="sun" iconTint="var(--yellow)" title={t('Keep screen awake')}
          subtitle={wakeOK ? null : t('Not supported in this browser.')}>
          <Switch checked={wakeOK && S.keepAwake !== false} disabled={!wakeOK}
            onChange={v => update(s => { s.keepAwake = v })} />
        </Row>
      )}
      <Row icon="bell" iconTint="var(--pink)" title={t('Sounds')}>
        <Switch checked={!!S.sound} onChange={v => update(s => { s.sound = v })} />
      </Row>
      {/* Two names for the same judgement, so the column asks in the scale you already think in.
          The (i) sits before the control — you read it on the way to the choice, not after it. */}
      <Row icon="target" iconTint="var(--purple)" title={t('Effort per set')}>
        <button className="helpbtn" aria-label={t('What are RIR and RPE?')} onClick={effortHelpSheet}><Icon name="info" /></button>
        <Segmented className="seg-inline"
          options={[{ value: 'none', label: t('Off') }, { value: 'rir', label: t('RIR') }, { value: 'rpe', label: t('RPE') }]}
          value={effortOf(S)} onChange={v => update(s => { s.effort = v; delete s.showRir })} />
      </Row>
    </Section>

    {(user || MOBILE) && <NotificationsCard S={S} update={update} toast={toast} />}

    {/* ---------- appearance ---------- */}
    <Section title={t('Appearance')} footer={DEMO || MOBILE ? undefined : user && !user.local ? 'Suas escolhas ficam salvas na sua conta.' : 'Suas escolhas ficam salvas neste aparelho.'}>
      <Row icon="moon" iconTint="var(--indigo)" title={t('Theme')}>
        <Segmented
          className="seg-inline"
          options={[{ value: 'dark', icon: 'moon', label: t('Dark') }, { value: 'light', icon: 'sun', label: t('Light') }]}
          value={S.theme === 'light' ? 'light' : 'dark'}
          onChange={v => update(s => { s.theme = v })}
        />
      </Row>
      {/* Purely how the muscle map is drawn — nothing else in the app reads this. */}
      <Row icon="figureStrength" iconTint="var(--teal)" title={t('Body diagram')}>
        <Segmented
          className="seg-inline"
          options={[{ value: 'male', label: t('Male') }, { value: 'female', label: t('Female') }]}
          value={S.body === 'female' ? 'female' : 'male'}
          onChange={v => update(s => { s.body = v })}
        />
      </Row>
      <div className="lrow" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12, paddingTop: 13, paddingBottom: 14 }}>
        <span className="lrow-t">{t('Accent color')}</span>
        <div className="swatches">
          {Object.entries(ACCENTS).map(([k, c]) => (
            <button key={k} className={'swatch' + ((S.accent || 'lime') === k ? ' on' : '')}
              style={{ background: c }} onClick={() => update(s => { s.accent = k })} aria-label={k} />
          ))}
        </div>
      </div>
    </Section>

    {/* ---------- data: fill it, bring things over, back it up, wipe it ---------- */}
    <Section title={t('Data')}>
      <Row icon="sparkles" iconTint="var(--acc)" title={t('Load starter plan (PPL)')} accessory="chevron" onClick={loadStarterPlan} />
      <Row icon="shuffle" iconTint="var(--teal)" title={t('Import from another app')}
        subtitle={t('FitNotes, Strong, Hevy — or body weight from Apple Health')}
        accessory="chevron" onClick={() => importRef.current.click()} />
      <Row icon="upload" iconTint="var(--blue)" title={t('Import backup')} accessory="chevron" onClick={() => fileRef.current.click()} />
      <Row icon="download" iconTint="var(--blue)" title={t('Export backup (JSON)')} accessory="chevron" onClick={doExport} />
      <Row icon="trash" iconTint="var(--red)" title={t('Reset everything')} danger onClick={() => confirmSheet({ title: t('Reset everything?'), message: t('Deletes your plan, workouts and body weight on this device. This cannot be undone.'), confirmText: t('Delete everything'), danger: true, onConfirm: () => { replaceState(JSON.parse(JSON.stringify(DEF)), true); nav('/home'); toast(t('All data reset')) } })} />
    </Section>
    <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={doImport} />
    {/* Reset after reading so picking the same file twice still fires onChange. */}
    <input ref={importRef} type="file" accept=".csv,.xml,text/csv,text/xml" style={{ display: 'none' }}
      onChange={ev => { const f = ev.target.files[0]; if (f) importFromApp(f); ev.target.value = '' }} />

    {/* "Add to Home screen" makes no sense inside the native app */}
    {!MOBILE && <Section title={t('Tip')}>
      <Row icon="lightbulb" iconTint="var(--yellow)"
        title={IS_ANDROID ? t('In Chrome: ⋮ menu → Add to Home screen') : t('In Safari: Share → Add to Home Screen')}
        subtitle={t('to install openGym as a full-screen app.') + ' ' + (user && !user.local ? 'Seu treino fica salvo na sua conta e seu treinador consegue ver — entre em outro aparelho para ver tudo igual.' : 'Seu treino fica só neste aparelho e seu treinador não vê — exporte uma cópia de segurança de vez em quando.')} />
    </Section>}

    <div className="dim small" style={{ textAlign: 'center', marginTop: 4, lineHeight: 1.6 }}>
      openGym · {t('free & open source (AGPL v3)')}<br />
      <a href="https://github.com/DuarteSantos8/openGym" target="_blank" rel="noopener">source code</a> · exercise data: hasaneyldrm/exercises-dataset (CC)
    </div>
  </div>
}

// The whole point is that the two scales are one judgement counted from opposite ends, and a
// paragraph is a bad way to say that — the conversion table shows it in one look. Reading down
// a column is the answer to "what do I put here", so the numbers get their own aligned columns.
const EFFORT_ROWS = [
  ['0', '10', 'Nothing left — went to failure'],
  ['1', '9', 'One more rep in the tank'],
  ['2', '8', 'Two more reps'],
  ['3', '7', 'Three more reps'],
  ['4+', '≤6', 'Easy — warm-up territory'],
]
// RIR 2 / RPE 8: the row a working set usually lands on — the anchor the others are read
// against. Not where the stepper starts; + walks up from the bottom of the scale.
const EFFORT_TYPICAL = 2

function effortHelpSheet() {
  useUI.getState().openSheet(close => <>
    <h3>{t('Effort per set')}</h3>
    <div className="muted small" style={{ lineHeight: 1.5 }}>
      {t('How hard a set was, logged next to weight and reps. Two scales for the same judgement, counted from opposite ends.')}
    </div>
    <div className="efftbl">
      <div className="r hd"><span className="n">{t('RIR')}</span><span className="n">{t('RPE')}</span><span className="f">{t('How it felt')}</span></div>
      {EFFORT_ROWS.map(([rir, rpe, feel], i) => (
        <div key={rir} className={'r' + (i === EFFORT_TYPICAL ? ' on' : '')}>
          <span className="n">{rir}</span><span className="n">{rpe}</span><span className="f">{t(feel)}</span>
        </div>
      ))}
    </div>
    <div className="dim small" style={{ lineHeight: 1.5, display: 'grid', gap: 8 }}>
      <div>{t('RIR counts the reps you left; RPE reads the same effort off a 10-point scale — so RPE ≈ 10 − RIR. Pick the one you already think in.')}</div>
      <div>{t('The highlighted row is where most working sets land. Sets you have already logged keep their own scale, and nothing else reads the value — progression and estimated 1RM are unaffected.')}</div>
    </div>
    <div style={{ height: 8 }} />
  </>)
}

function NotificationsCard({ S, update, toast }) {
  if (MOBILE) return <MobileReminderCard S={S} update={update} toast={toast} />
  return <PushCard S={S} update={update} toast={toast} />
}

// Mobile build: the reminder is a native local notification scheduled on planned weekdays —
// no push server involved. The schedule itself is (re)synced by the store on every persist;
// this card only owns the OS permission prompt when the switch turns on.
function MobileReminderCard({ S, update, toast }) {
  const setReminder = patch => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), ...patch, tz: localTZ() } })
  const toggle = async () => {
    const on = !S.reminder?.on
    if (on) {
      const ok = await syncReminder({ ...S, reminder: { ...(S.reminder || DEF.reminder), on: true } }, true)
      if (!ok) { toast(t('Could not change notification settings')); return }
    }
    setReminder({ on })
  }
  return (
    <Section title={t('Notifications')}
      footer={S.reminder?.on ? t('Reminds you at this time on days that have a routine planned.') : null}>
      <Row icon="calendar" iconTint="var(--orange)" title={t('Workout day reminder')}>
        <Switch checked={!!S.reminder?.on} onChange={toggle} />
      </Row>
      {S.reminder?.on && (
        <Row icon="clock" iconTint="var(--purple)" title={t('Reminder time')}>
          <input type="time" className="timef" value={S.reminder?.time || DEF.reminder.time}
            onChange={e => setReminder({ time: e.target.value })} />
        </Row>
      )}
    </Section>
  )
}

function PushCard({ S, update, toast }) {
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const supported = pushSupported()

  useEffect(() => {
    if (!supported) return
    navigator.serviceWorker.ready.then(reg => reg.pushManager.getSubscription()).then(sub => setOn(!!sub)).catch(() => {})
  }, [supported])

  const toggle = async v => {
    setBusy(true)
    try {
      if (!v) { await disablePush(); setOn(false); toast(t('Notifications off')) }
      else { await enablePush(); setOn(true); toast(t('Notifications on')) }
    } catch (e) { toast(e.message || t('Could not change notification settings'), 'error') }
    setBusy(false)
  }
  const test = async () => {
    try { await sendTestPush(); toast(t('Test sent — should arrive any second')) }
    catch (e) { toast(e.message || t('Test failed'), 'error') }
  }

  if (!supported) return (
    <Section title={t('Notifications')}>
      <Row icon="bellSlash" iconTint="var(--grey)" title={t('Not supported in this browser.')} />
    </Section>
  )

  return <>
    <Section
      title={t('Notifications')}
      footer={on && S.reminder?.on
        ? t("Only sent on days you have a routine planned and haven't logged a workout yet.") +
          (S.reminder?.tz ? ' ' + t('Timezone: {0} (auto-detected, updates if you travel).', S.reminder.tz) : '')
        : null}
    >
      <Row icon="bell" iconTint="var(--red)" title={t('Push notifications')} subtitle={t('Rest-timer alerts, even if openGym is closed.')}>
        <Switch checked={on} disabled={busy} onChange={toggle} />
      </Row>
      {on && (
        <Row icon="calendar" iconTint="var(--orange)" title={t('Workout day reminder')}>
          <Switch checked={!!S.reminder?.on} onChange={() => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), on: !s.reminder?.on, tz: localTZ() } })} />
        </Row>
      )}
      {on && S.reminder?.on && (
        <Row icon="clock" iconTint="var(--purple)" title={t('Reminder time')}>
          <input type="time" className="timef" value={S.reminder?.time || DEF.reminder.time}
            onChange={e => update(s => { s.reminder = { ...(s.reminder || DEF.reminder), time: e.target.value, tz: localTZ() } })} />
        </Row>
      )}
    </Section>
    {on && <div style={{ marginTop: -12, marginBottom: 22 }}><Button size="sm" icon="bell" onClick={test}>{t('Send test notification')}</Button></div>}
  </>
}

// The same registration as the sign-in screen's, reached from Settings instead. It asks for
// the invite code on the same terms: an invite-only instance rejects a registration without
// one, so a form that cannot collect it is a form that cannot succeed.
