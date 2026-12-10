import { useState } from "react";
import { request } from "./api.js";
import { Mark } from "./ui.jsx";

export default function Login({ onLogin }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const user = await request("/api/auth/login", "POST", { email, password });
      if (user.role !== "admin") {
        await request("/api/auth/logout", "POST").catch(() => {}); // the login started a session; do not leave a customer signed in
        throw new Error("That account is not an admin.");
      }
      onLogin(user);
    } catch (err) {
      setError(err.message);
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form onSubmit={submit}>
        <span className="mark"><Mark /><span><strong>Blitzcrank</strong><small>Store admin</small></span></span>
        <h1>Sign in</h1>
        <p className="muted">Use an admin account to manage orders, products and access.</p>
        <label><span>Email</span>
          <input type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} autoFocus autoComplete="username" />
        </label>
        <label><span>Password</span>
          <input type="password" required maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        <p role="alert" className="notice bad">{error}</p>
        <button type="submit" className="btn primary" disabled={busy}>{busy ? "Signing in" : "Sign in"}</button>
        <p className="muted"><a href="/shop">Back to the store</a></p>
      </form>
    </main>
  );
}
