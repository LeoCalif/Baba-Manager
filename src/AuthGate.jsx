import { useEffect, useState } from 'react'
import { PLAYER_POSITIONS } from './lib/constants'
import { isSupabaseConfigured, supabase } from './lib/supabase'

export default function AuthGate({ children }) {
  const [session, setSession] = useState(() => isSupabaseConfigured ? undefined : null)
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [position, setPosition] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [height, setHeight] = useState('')
  const [weight, setWeight] = useState('')
  const [neighborhood, setNeighborhood] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [todayIso] = useState(() => new Date().toISOString().slice(0, 10))

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return undefined
    }

    supabase.auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (sessionError) throw sessionError
        setSession(data.session)
      })
      .catch((sessionError) => {
        setError(sessionError.message || 'Não foi possível verificar sua sessão.')
        setSession(null)
      })
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  async function submit(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)

    try {
      if (mode === 'login') {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
        if (signInError) throw signInError
      } else {
        const { error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              display_name: displayName.trim(),
              position: position || null,
              birth_date: birthDate || null,
              height: height ? Number(height) : null,
              weight: weight ? Number(weight) : null,
              neighborhood: neighborhood.trim() || null,
            },
          },
        })
        if (signUpError) throw signUpError
        setMessage('Conta criada. Confira seu e-mail caso a confirmação esteja ativada.')
      }
    } catch (caughtError) {
      setError(caughtError.message || 'Não foi possível concluir a autenticação.')
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) {
      setError(signOutError.message)
      return signOutError
    }
    return null
  }

  if (!isSupabaseConfigured || session) {
    return children({ session, signOut })
  }

  if (session === undefined) {
    return <div className="auth-screen"><div className="auth-card">Carregando...</div></div>
  }

  return (
    <div className="auth-screen">
      <form className={`auth-card ${mode === 'signup' ? 'auth-card-wide' : ''}`} onSubmit={submit}>
        <span className="brand-mark auth-mark">K</span>
        <div>
          <p className="auth-eyebrow">KLIF BABA MANAGER</p>
          <h1>{mode === 'login' ? 'Entre na sua conta' : 'Crie sua conta'}</h1>
        </div>
        {mode === 'signup' && (
          <>
            <label>
              Nome completo
              <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={80} placeholder="Ex.: Lucas Silva" required />
            </label>
            <div className="auth-form-row">
              <label>
                Posição em que joga
                <select value={position} onChange={(event) => setPosition(event.target.value)} required>
                  <option value="">Selecione...</option>
                  {PLAYER_POSITIONS.map((item) => (
                    <option key={item.code} value={item.code}>{item.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Data de nascimento (opcional)
                <input type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} min="1920-01-01" max={todayIso} />
              </label>
            </div>
            <div className="auth-form-row auth-form-row-3">
              <label>
                Altura em cm (opc.)
                <input type="number" min="100" max="250" step="1" placeholder="178" value={height} onChange={(event) => setHeight(event.target.value)} />
              </label>
              <label>
                Peso em kg (opc.)
                <input type="number" min="30" max="250" step="0.5" placeholder="74" value={weight} onChange={(event) => setWeight(event.target.value)} />
              </label>
              <label>
                Bairro (opcional)
                <input type="text" maxLength={80} placeholder="Ex.: Pituba" value={neighborhood} onChange={(event) => setNeighborhood(event.target.value)} />
              </label>
            </div>
          </>
        )}
        <label>
          E-mail
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          Senha
          <input type="password" minLength={6} value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        {error && <p className="auth-error">{error}</p>}
        {message && <p className="auth-message">{message}</p>}
        <button className="auth-submit" type="submit" disabled={busy}>
          {busy ? 'Aguarde...' : mode === 'login' ? 'Entrar' : 'Criar conta'}
        </button>
        <button
          className="auth-switch"
          type="button"
          onClick={() => {
            setMode((current) => current === 'login' ? 'signup' : 'login')
            setError('')
            setMessage('')
          }}
        >
          {mode === 'login' ? 'Ainda não tem conta? Criar conta' : 'Já tem conta? Entrar'}
        </button>
      </form>
    </div>
  )
}
