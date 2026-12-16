import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sparkles, Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { getGoogleAuthUrl, isMock } from "@/lib/api";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const { login, loginWithGoogle } = useAuth();
  const oauthHandledRef = useRef(false);

  useEffect(() => {
    if (oauthHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const oauthError = params.get("error");

    if (oauthError) {
      oauthHandledRef.current = true;
      setError(`Google Sign-In cancelled or failed (${oauthError}).`);
      window.history.replaceState({}, "", "/login");
      return;
    }

    if (code && state) {
      oauthHandledRef.current = true;
      setGoogleLoading(true);
      setError("");
      const redirectUri = `${window.location.origin}/login`;
      loginWithGoogle({ code, state, redirectUri })
        .then(() => {
          window.history.replaceState({}, "", "/login");
          navigate("/", { replace: true });
        })
        .catch((err) => {
          window.history.replaceState({}, "", "/login");
          setError(err.message || "Failed to complete Google Sign-In.");
        })
        .finally(() => {
          setGoogleLoading(false);
        });
    }
  }, [loginWithGoogle, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await login({ email, password });
      navigate("/", { replace: true });
    } catch (err) {
      if (err.status === 429 || err.code === "RATE_LIMITED") {
        const retrySec = err.details?.retryAfterSeconds;
        setError(retrySec ? `${err.message} Please retry in ${retrySec}s.` : err.message);
      } else {
        setError(err.message || "Failed to sign in. Please check your credentials.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError("");
    if (isMock) {
      try {
        await login();
        navigate("/", { replace: true });
      } catch (err) {
        setError(err.message || "Failed to sign in with Google.");
      }
      return;
    }

    setGoogleLoading(true);
    try {
      const redirectUri = `${window.location.origin}/login`;
      const res = await getGoogleAuthUrl(redirectUri);
      if (!res?.authUrl) {
        throw new Error("Google Sign-In URL was not returned by the server.");
      }
      window.location.href = res.authUrl;
    } catch (err) {
      setError(err.message || "Failed to start Google Sign-In.");
      setGoogleLoading(false);
    }
  };

  return (
    <div className="auth-card">
      {/* Logo */}
      <div className="auth-logo">
        <img
          src="/favicon.svg?v=2"
          alt="Rag_Mcp"
          style={{ width: 32, height: 32, borderRadius: 8, objectFit: "cover" }}
        />
        Rag_Mcp
      </div>

      <h1 className="auth-title">Welcome back</h1>
      <p className="auth-subtitle">Sign in to your workspace</p>

      {error && (
        <div style={{ color: "#ef4444", fontSize: "13px", marginBottom: "16px", textAlign: "center" }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="auth-form">
        <div className="form-row auth-form-row">
          <label htmlFor="login-email" className="form-label">Email</label>
          <input
            id="login-email"
            className="input"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
          />
        </div>

        <div className="form-row auth-form-row">
          <div className="auth-form-header">
            <label htmlFor="login-password" className="form-label">Password</label>
            <Link to="/forgot-password" className="auth-link auth-forgot-link">
              Forgot password?
            </Link>
          </div>
          <div className="auth-password-wrapper">
            <input
              id="login-password"
              className="input auth-password-input"
              type={showPass ? "text" : "password"}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="auth-password-toggle"
              onClick={() => setShowPass((v) => !v)}
              aria-label={showPass ? "Hide password" : "Show password"}
            >
              {showPass ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          className="btn btn-primary auth-submit-btn"
          disabled={loading}
        >
          {loading ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <div className="auth-divider">
        <span className="auth-divider-line" />
        <span>or</span>
        <span className="auth-divider-line" />
      </div>

      <button
        type="button"
        className="btn btn-secondary auth-google-btn"
        onClick={handleGoogleSignIn}
        disabled={googleLoading || loading}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
          <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
          <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
          <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
        </svg>
        {googleLoading ? "Connecting to Google..." : "Continue with Google"}
      </button>

      <p className="auth-footer">
        Don't have an account?{" "}
        <Link to="/register" className="auth-link">
          Sign up
        </Link>
      </p>
    </div>
  );
}
