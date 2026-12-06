import { useEffect, useState } from 'react'
import { isSupabaseConfigured, supabase } from './lib/supabase'

export default function AuthGate({ children }) {
  const [session, setSession] = useState(() => isSupabaseConfigured ? undefined : null)
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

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
          options: { data: { display_name: displayName.trim() } },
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
      <form className="auth-card" onSubmit={submit}>
        <span className="brand-mark auth-mark">K</span>
        <div>
          <p className="auth-eyebrow">KLIF BABA MANAGER</p>
          <h1>{mode === 'login' ? 'Entre na sua conta' : 'Crie sua conta'}</h1>
        </div>
        {mode === 'signup' && (
          <label>
            Nome
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} required />
          </label>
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
