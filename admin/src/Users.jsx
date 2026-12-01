import { useEffect, useState } from "react";
import { request, dateOf } from "./api.js";

const ROLES = ["customer", "admin", "student"];

export default function Users({ me }) {
  const [users, setUsers] = useState(null);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const q = search.trim();
    setUsers(await request(`/api/users${q ? `?q=${encodeURIComponent(q)}` : ""}`));
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function setRole(user, role) {
    if (role === user.role) return;
    setMessage("");
    setError("");
    try {
      await request(`/api/users/${user._id}`, "PATCH", { role });
      setMessage(`${user.email} is now ${role === "admin" ? "an" : "a"} ${role}.`);
      await load();
    } catch (err) {
      setError(err.message);
      await load();
    }
  }

  async function remove(user) {
    if (!window.confirm(`Delete the account ${user.email}? Their orders stay in the records.`)) return;
    setMessage("");
    setError("");
    try {
      await request(`/api/users/${user._id}`, "DELETE");
      setMessage(`${user.email} was deleted.`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <div className="toolbar">
        <label>
          <span>Search</span>
          <form onSubmit={(e) => { e.preventDefault(); load().catch((err) => setError(err.message)); }}>
            <input type="search" placeholder="Email or name" value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => load().catch(() => {})} />
          </form>
        </label>
      </div>

      <p role="status" className="ok">{message}</p>
      <p role="alert" className="bad">{error}</p>

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Email</th><th>Name</th><th>Role</th><th>Joined</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {(users ?? []).map((u) => (
              <tr key={u._id}>
                <td data-label="Email" className="name">{u.email}{String(u._id) === String(me._id) ? " (you)" : ""}</td>
                <td data-label="Name">{[u.firstName, u.lastName].filter(Boolean).join(" ") || "—"}</td>
                <td data-label="Role">
                  <select value={u.role} onChange={(e) => setRole(u, e.target.value)} aria-label={`Role for ${u.email}`}>
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </td>
                <td data-label="Joined">{dateOf(u.createdAt)}</td>
                <td className="actions">
                  <button type="button" className="danger" aria-label={`Delete ${u.email}`} onClick={() => remove(u)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {users && !users.length && <p className="empty">No accounts found.</p>}
      </div>
    </>
  );
}
