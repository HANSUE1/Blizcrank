import { useEffect, useState } from "react";
import { request, dateOf } from "./api.js";
import { Icon } from "./ui.jsx";

const ROLES = [["customer", "Customer"], ["student", "Student"], ["admin", "Admin"]];
const LABEL = Object.fromEntries(ROLES);

export default function Users({ me }) {
  const [users, setUsers] = useState(null);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null); // id of the account being changed

  async function load(q = search.trim()) {
    setUsers(await request(`/api/users${q ? `?q=${encodeURIComponent(q)}` : ""}`));
  }

  useEffect(() => {
    load().catch((err) => setError(`Couldn't load accounts: ${err.message}`));
  }, []);

  async function setRole(user, role) {
    if (role === user.role || busy) return;
    setBusy(user._id);
    setMessage("");
    setError("");
    try {
      await request(`/api/users/${user._id}`, "PATCH", { role });
      setMessage(`${user.email} is now ${role === "admin" ? "an" : "a"} ${role}. They sign in again to get the new access.`);
    } catch (err) {
      setError(err.message);
    }
    await load().catch((err) => setError(`Couldn't reload accounts: ${err.message}`)); // shows the role as saved
    setBusy(null);
  }

  async function remove(user) {
    if (busy || !window.confirm(`Delete the account ${user.email}? Their orders stay in the records.`)) return;
    setBusy(user._id);
    setMessage("");
    setError("");
    try {
      await request(`/api/users/${user._id}`, "DELETE");
      setMessage(`${user.email} was deleted.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  const all = users ?? [];
  const admins = all.filter((u) => u.role === "admin").length;

  return (
    <>
      <header className="title-row">
        <div>
          <h1>Customers and staff</h1>
          <p className="sub">
            {!users ? "Loading accounts…" : `${all.length} account${all.length === 1 ? "" : "s"}${search.trim() ? " found" : ""}, ${admins} with admin access. Admins can change products, orders and customer accounts; only the superadmin grants or revokes admin access.`}
          </p>
        </div>
      </header>

      <form className="toolbar" role="search" onSubmit={(e) => { e.preventDefault(); load().catch((err) => setError(err.message)); }}>
        <label className="sr-only" htmlFor="user-search">Search accounts</label>
        <input id="user-search" type="search" placeholder="Search email or name" value={search}
          onChange={(e) => { setSearch(e.target.value); if (!e.target.value) load("").catch(() => {}); }} />
        <button type="submit" className="btn">Search</button>
      </form>

      <p role="status" className="notice ok">{message}</p>
      <p role="alert" className="notice bad">{error}</p>

      <div className="panel">
        <table>
          <thead>
            <tr><th>Account</th><th>Access</th><th>Joined</th><th><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {!users && [0, 1, 2].map((i) => <tr key={i} className="loading"><td /><td /><td /><td /></tr>)}
            {all.map((u) => {
              const isMe = String(u._id) === String(me.id);
              // Mirrors the server: only the superadmin touches admin accounts or grants admin access.
              const locked = isMe ? "You cannot change your own access." : u.role === "admin" && !me.isSuperAdmin ? "Only the superadmin can change admin accounts." : "";
              return (
                <tr key={u._id}>
                  <td data-label="Account" className="name">
                    {[u.firstName, u.lastName].filter(Boolean).join(" ") || u.email}{isMe && <span className="faint"> (you)</span>}
                    <span className="sub">{u.email}</span>
                  </td>
                  <td data-label="Access">
                    {locked ? (
                      <span className="locked" title={locked}>
                        <Icon name="lock" />{u.isSuperAdmin ? "Superadmin" : LABEL[u.role]}<span className="sr-only"> (locked: {locked})</span>
                      </span>
                    ) : (
                      <select value={u.role} disabled={Boolean(busy)} onChange={(e) => setRole(u, e.target.value)} aria-label={`Access for ${u.email}`}>
                        {/* Student is not picked here; it only shows for accounts that already have it. */}
                        {ROLES.filter(([r]) => (r !== "student" || u.role === "student") && (r !== "admin" || me.isSuperAdmin)).map(([r, label]) => <option key={r} value={r}>{label}</option>)}
                      </select>
                    )}
                  </td>
                  <td data-label="Joined" className="muted">{dateOf(u.createdAt)}</td>
                  <td className="actions">
                    {!locked && <button type="button" className="btn text" aria-label={`Delete ${u.email}`} disabled={Boolean(busy)} onClick={() => remove(u)}>Delete</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {users && !all.length && <p className="empty">No accounts match “{search.trim()}”.</p>}
      </div>
    </>
  );
}
