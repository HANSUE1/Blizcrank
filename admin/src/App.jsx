import { useEffect, useState } from "react";
import { request } from "./api.js";
import Login from "./Login.jsx";
import Products from "./Products.jsx";
import Orders from "./Orders.jsx";
import Users from "./Users.jsx";

const flatten = (list, prefix = "") =>
  list.flatMap((c) => [{ slug: c.slug, label: prefix + c.name }, ...flatten(c.children, `${prefix}${c.name} / `)]);

const TABS = [["products", "Products"], ["orders", "Orders"], ["users", "Users"]];

export default function App() {
  const [me, setMe] = useState(undefined); // undefined = checking, null = signed out
  const [tab, setTab] = useState("products");
  const [catalog, setCatalog] = useState({ brands: [], categories: [] });
  const [error, setError] = useState("");

  useEffect(() => {
    request("/api/auth/me")
      .then((user) => setMe(user?.role === "admin" ? user : null))
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    request("/api/catalog")
      .then((data) => setCatalog({ brands: data.brands, categories: flatten(data.categories) }))
      .catch((err) => setError(err.message));
  }, []);

  async function signOut() {
    await request("/api/auth/logout", "POST").catch(() => {});
    setMe(null);
  }

  if (me === undefined) {
    return <main><p className="muted">Checking your session…</p></main>;
  }
  if (!me) return <Login onLogin={setMe} />;

  return (
    <main>
      <header>
        <div>
          <h1>Blitzcrank admin</h1>
          <p className="muted">Signed in as {me.email}</p>
        </div>
        <div className="header-links">
          <a href="/">View store</a>
          <button type="button" onClick={signOut}>Sign out</button>
        </div>
      </header>

      <nav className="tabs" aria-label="Admin sections">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? "tab is-active" : "tab"} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>

      <p role="alert" className="bad">{error}</p>

      {tab === "products" && <Products catalog={catalog} />}
      {tab === "orders" && <Orders />}
      {tab === "users" && <Users me={me} />}
    </main>
  );
}
