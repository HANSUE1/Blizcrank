<<<<<<< HEAD
import { useEffect, useState } from "react";
=======
import { useCallback, useEffect, useState } from "react";
>>>>>>> b73acc90fad9e07a125af019d35de64e950b7238
import { request, SIGNED_OUT } from "./api.js";
import { Mark, Icon } from "./ui.jsx";
import Login from "./Login.jsx";
import Products from "./Products.jsx";
import Orders from "./Orders.jsx";
import Users from "./Users.jsx";

const flatten = (list, prefix = "") =>
  list.flatMap((c) => [{ slug: c.slug, label: prefix + c.name }, ...flatten(c.children, `${prefix}${c.name} / `)]);

// Orders first: fulfilling them is the job that comes up most.
const SCREENS = [["orders", "Orders", "box"], ["products", "Products", "tag"], ["users", "Customers and staff", "people"]];

export default function App() {
  const [me, setMe] = useState(undefined); // undefined = checking, null = signed out
  const [screen, setScreen] = useState(() => (SCREENS.some(([id]) => id === location.hash.slice(1)) ? location.hash.slice(1) : "orders"));
  const [catalog, setCatalog] = useState({ brands: [], categories: [], photos: {} });
  const [toFulfil, setToFulfil] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    request("/api/auth/me")
      .then((user) => setMe(user?.role === "admin" ? user : null))
      .catch(() => setMe(null));
    const signedOut = () => setMe(null);
    window.addEventListener(SIGNED_OUT, signedOut);
    return () => window.removeEventListener(SIGNED_OUT, signedOut);
  }, []);

<<<<<<< HEAD
  useEffect(() => {
=======
  // Reloaded after a product changes, so its photo in the list is never stale.
  const loadCatalog = useCallback(() =>
>>>>>>> b73acc90fad9e07a125af019d35de64e950b7238
    request("/api/catalog")
      .then((data) => setCatalog({
        brands: data.brands,
        categories: flatten(data.categories),
        // Product photos live in the storefront catalogue, keyed by slug.
<<<<<<< HEAD
        photos: Object.fromEntries(data.products.map((p) => [p.slug, { url: p.imageUrl && `/${p.imageUrl}`, dark: !!p.images[0]?.dark }])),
      }))
      .catch((err) => setError(`Couldn't load brands and categories: ${err.message}`));
  }, []);
=======
        photos: Object.fromEntries(data.products.map((p) => [p.slug, { url: p.imageUrl && (p.imageUrl.startsWith("/") ? p.imageUrl : `/${p.imageUrl}`), dark: !!p.images[0]?.dark }])),
      }))
      .catch((err) => setError(`Couldn't load brands and categories: ${err.message}`)), []);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);
>>>>>>> b73acc90fad9e07a125af019d35de64e950b7238

  useEffect(() => { history.replaceState(null, "", `#${screen}`); }, [screen]);

  async function signOut() {
    await request("/api/auth/logout", "POST").catch(() => {});
    setMe(null);
  }

  if (me === undefined) return <main className="login"><p className="muted">Checking your session…</p></main>;
  if (!me) return <Login onLogin={setMe} />;

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="mark" href="/admin/" aria-label="Blitzcrank store admin">
          <Mark />
          <span><strong>Blitzcrank</strong><small>Store admin</small></span>
        </a>
        <nav className="nav" aria-label="Admin screens">
          {SCREENS.map(([id, label, icon]) => (
            <button key={id} type="button" aria-current={screen === id ? "page" : undefined} aria-label={label} onClick={() => setScreen(id)}>
              <Icon name={icon} /><span className="label">{label}</span>
              {id === "orders" && toFulfil > 0 && <span className="count" aria-label={`${toFulfil} to fulfil`}>{toFulfil}</span>}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className="who">
            <p>{[me.firstName, me.lastName].filter(Boolean).join(" ") || me.email}</p>
            <p className="faint">{me.email}</p>
          </div>
          <a href="/" aria-label="View store"><Icon name="store" /><span className="label">View store</span></a>
          <button type="button" onClick={signOut} aria-label="Sign out"><Icon name="exit" /><span className="label">Sign out</span></button>
        </div>
      </aside>

      <main className="canvas">
        <p role="alert" className="notice bad">{error}</p>
        {screen === "orders" && <Orders onCount={setToFulfil} />}
<<<<<<< HEAD
        {screen === "products" && <Products catalog={catalog} />}
=======
        {screen === "products" && <Products catalog={catalog} onCatalogChange={loadCatalog} />}
>>>>>>> b73acc90fad9e07a125af019d35de64e950b7238
        {screen === "users" && <Users me={me} />}
      </main>
    </div>
  );
}
