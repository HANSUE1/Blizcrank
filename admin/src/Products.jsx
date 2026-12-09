import { useEffect, useState } from "react";
import ProductForm from "./ProductForm.jsx";
import { request, money } from "./api.js";
import { Icon } from "./ui.jsx";

// The variants are the source of truth; a stored total can be out of date.
const stockOf = (product) => product.variants.reduce((sum, v) => sum + v.stock, 0);
const LOW = 3;

function Thumb({ photo }) {
  if (!photo?.url) return <span className="thumb none" aria-hidden="true" />;
  return <span className={photo.dark ? "thumb dark" : "thumb"}><img src={photo.url} alt="" loading="lazy" /></span>;
}

function StockCell({ stock }) {
  if (stock === 0) return <span className="pill bad">Out of stock</span>;
  return <>{stock <= LOW && <span className="pill warn" style={{ marginRight: 8 }}>Low</span>}{stock}</>;
}

export default function Products({ catalog, onCatalogChange }) {
  const [products, setProducts] = useState(null);
  const [editing, setEditing] = useState(null); // null = closed, {} = new product
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(null); // id of the product being deleted

  async function load() {
    setProducts(await request("/api/products"));
  }

  useEffect(() => {
    load().catch((err) => setError(`Couldn't load products: ${err.message}`));
  }, []);

  async function save(form) {
    const id = editing._id;
    await request(id ? `/api/products/${id}` : "/api/products", id ? "PUT" : "POST", form);
    setEditing(null);
    setError("");
    setMessage(`${form.name} was ${id ? "updated" : "added"}.`);
    await Promise.all([load(), onCatalogChange?.()]).catch((err) => setError(err.message));
  }

  async function remove(product) {
    if (deleting || !window.confirm(`Delete "${product.name}" from the database? This cannot be undone.`)) return;
    setDeleting(product._id);
    setMessage("");
    setError("");
    try {
      await request(`/api/products/${product._id}`, "DELETE");
      setMessage(`${product.name} was deleted.`);
      await Promise.all([load(), onCatalogChange?.()]).catch((err) => setError(err.message));
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(null);
    }
  }

  const all = products ?? [];
  const soldOut = all.filter((p) => stockOf(p) === 0).length;
  const low = all.filter((p) => stockOf(p) > 0 && stockOf(p) <= LOW).length;
  const term = search.trim().toLowerCase();
  const categoryOf = (p) => catalog.categories.find((c) => c.slug === p.categorySlug)?.label ?? p.categorySlug;
  const shown = all.filter((p) => `${p.name} ${p.brandName} ${categoryOf(p)}`.toLowerCase().includes(term));

  return (
    <>
      <header className="title-row">
        <div>
          <h1>Products</h1>
          <p className="sub">
            {!products ? "Loading products…" : <>{all.length} on the shelf. {soldOut || low
              ? <strong>{[soldOut && `${soldOut} out of stock`, low && `${low} running low`].filter(Boolean).join(", ")}.</strong>
              : "Everything is in stock."}</>}
          </p>
        </div>
        <button type="button" className="btn primary" disabled={!products} onClick={() => { setMessage(""); setEditing({}); }}>
          <Icon name="plus" />Add product
        </button>
      </header>

      <div className="toolbar">
        <label className="sr-only" htmlFor="product-search">Search products</label>
        <input id="product-search" type="search" placeholder="Search name, brand or category" value={search} onChange={(e) => setSearch(e.target.value)} />
        {term && <span className="faint">{shown.length} of {all.length}</span>}
      </div>

      <p role="status" className="notice ok">{message}</p>
      <p role="alert" className="notice bad">{error}</p>

      <div className="panel">
        <table>
          <thead>
            <tr><th>Product</th><th>Category</th><th className="num">Price</th><th className="num">In stock</th><th><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {!products && [0, 1, 2].map((i) => <tr key={i} className="loading"><td /><td /><td /><td /><td /></tr>)}
            {shown.map((p) => (
              <tr key={p._id}>
                <td data-label="Product" className="name">
                  <span className="item"><Thumb photo={catalog.photos[p.slug]} /><span>{p.name}<span className="sub">{p.brandName} · {p.variants.length} variant{p.variants.length === 1 ? "" : "s"}</span></span></span>
                </td>
                <td data-label="Category" className="muted">{categoryOf(p)}</td>
                <td data-label="Price" className="num">{money(p.priceCents)}</td>
                <td data-label="In stock" className="num"><StockCell stock={stockOf(p)} /></td>
                <td className="actions">
                  <button type="button" className="btn" aria-label={`Edit ${p.name}`} onClick={() => { setMessage(""); setEditing(p); }}>Edit</button>
                  <button type="button" className="btn text" aria-label={`Delete ${p.name}`} disabled={Boolean(deleting)} onClick={() => remove(p)}>{deleting === p._id ? "Deleting" : "Delete"}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {products && !shown.length && <p className="empty">{term ? `No products match “${search.trim()}”.` : "No products yet. Add the first one."}</p>}
      </div>

      {editing && (
        <ProductForm product={editing} brands={catalog.brands} categories={catalog.categories} onSave={save} onClose={() => setEditing(null)} />
      )}
    </>
  );
}
