import { useEffect, useState } from "react";
import ProductForm from "./ProductForm.jsx";
import { request, money } from "./api.js";

// The variants are the source of truth; a stored total can be out of date.
const stockOf = (product) => product.variants.reduce((sum, v) => sum + v.stock, 0);

function StockCell({ stock }) {
  const label = stock === 0 ? "Sold out" : stock <= 3 ? "Low" : "";
  return <>{label && <span className={stock === 0 ? "tag bad" : "tag warn"}>{label}</span>} {stock}</>;
}

const flatten = (list, prefix = "") =>
  list.flatMap((c) => [{ slug: c.slug, label: prefix + c.name }, ...flatten(c.children, `${prefix}${c.name} / `)]);

export default function Products({ catalog }) {
  const [products, setProducts] = useState(null);
  const [editing, setEditing] = useState(null); // null = closed, {} = new product
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    setProducts(await request("/api/products"));
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function save(form) {
    const id = editing._id;
    await request(id ? `/api/products/${id}` : "/api/products", id ? "PUT" : "POST", form);
    setEditing(null);
    setError("");
    setMessage(`${form.name} was ${id ? "updated" : "added"}.`);
    await load().catch((err) => setError(err.message));
  }

  async function remove(product) {
    if (!window.confirm(`Delete "${product.name}" from the database? This cannot be undone.`)) return;
    setMessage("");
    setError("");
    try {
      await request(`/api/products/${product._id}`, "DELETE");
      setMessage(`${product.name} was deleted.`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  const term = search.trim().toLowerCase();
  const shown = (products ?? []).filter((p) => `${p.name} ${p.brandName} ${p.categorySlug}`.toLowerCase().includes(term));

  return (
    <>
      <div className="toolbar">
        <label>
          <span>Search</span>
          <input type="search" placeholder="Name, brand or category" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <button type="button" className="primary" disabled={!products} onClick={() => { setMessage(""); setEditing({}); }}>Add product</button>
      </div>

      <p role="status" className="ok">{message}</p>
      <p role="alert" className="bad">{error}</p>

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Name</th><th>Brand</th><th>Category</th><th className="num">Price</th><th className="num">Stock</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p._id}>
                <td data-label="Name" className="name">{p.name}</td>
                <td data-label="Brand">{p.brandName}</td>
                <td data-label="Category">{catalog.categories.find((c) => c.slug === p.categorySlug)?.label ?? p.categorySlug}</td>
                <td data-label="Price" className="num">{money(p.priceCents)}</td>
                <td data-label="Stock" className="num"><StockCell stock={stockOf(p)} /></td>
                <td className="actions">
                  <button type="button" aria-label={`Edit ${p.name}`} onClick={() => { setMessage(""); setEditing(p); }}>Edit</button>
                  <button type="button" className="danger" aria-label={`Delete ${p.name}`} onClick={() => remove(p)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {products && !shown.length && <p className="empty">No products found.</p>}
      </div>

      {editing && (
        <ProductForm
          product={editing}
          brands={catalog.brands}
          categories={catalog.categories}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
