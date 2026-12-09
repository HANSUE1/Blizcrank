import { useEffect, useRef, useState } from "react";
import { uploadImage } from "./api.js";

const toPesos = (cents) => (cents == null ? "" : String(cents / 100));
const toCents = (pesos) => Math.round(Number(pesos) * 100);

const blankVariant = () => ({ key: crypto.randomUUID(), sku: "", name: "Standard", price: "", oldPrice: "", stock: "0" });
const fromVariant = (v) => ({
  key: v._id, _id: v._id, sku: v.sku, name: v.name,
  price: toPesos(v.priceCents), oldPrice: toPesos(v.compareAtCents), stock: String(v.stock),
});
const fromImage = (i, n) => ({ key: `${i.url}-${n}`, url: i.url, alt: i.alt ?? "", isPrimary: i.isPrimary ?? n === 0, dark: !!i.dark });
const IMAGE_TYPES = "image/jpeg,image/png,image/webp,image/gif,image/avif";

export default function ProductForm({ product, brands, categories, onSave, onClose }) {
  const dialog = useRef(null);
  const [name, setName] = useState(product.name ?? "");
  const [description, setDescription] = useState(product.description ?? "");
  const [brand, setBrand] = useState(brands.find((b) => b.name === product.brandName)?.slug ?? "");
  const [category, setCategory] = useState(product.categorySlug ?? "");
  const [variants, setVariants] = useState(() => product.variants?.map(fromVariant) ?? [blankVariant()]);
  const [images, setImages] = useState(() => (product.images ?? []).map(fromImage));
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => dialog.current.showModal(), []);

  const change = (key, field) => (e) =>
    setVariants((list) => list.map((v) => (v.key === key ? { ...v, [field]: e.target.value } : v)));

  const changeImage = (key, field) => (e) =>
    setImages((list) => list.map((i) => (i.key === key ? { ...i, [field]: e.target.type === "checkbox" || e.target.type === "radio" ? e.target.checked : e.target.value } : i)));

  const removeImage = (key) =>
    setImages((list) => {
      const next = list.filter((i) => i.key !== key);
      if (next.length && !next.some((i) => i.isPrimary)) next[0] = { ...next[0], isPrimary: true }; // keep exactly one main photo; copy, never mutate state
      return next;
    });

  const setPrimary = (key) => setImages((list) => list.map((i) => ({ ...i, isPrimary: i.key === key })));

  async function addFiles(e) {
    const files = [...e.target.files];
    e.target.value = ""; // allow picking the same file again after an error
    if (!files.length) return;
    setUploading(true);
    setError("");
    try {
      const uploaded = await Promise.all(files.map(uploadImage));
      setImages((list) => [
        ...list,
        ...uploaded.map((u, n) => ({ key: u.id, url: u.url, alt: "", isPrimary: list.length + n === 0, dark: false })),
      ]);
    } catch (err) {
      setError(err.message);
    }
    setUploading(false);
  }

  async function submit(e) {
    e.preventDefault();
    if (saving || uploading) return; // Enter in a field while photos upload would drop them
    setSaving(true);
    setError("");
    try {
      await onSave({
        name, description, brand, category,
        images: images.map(({ url, alt, isPrimary, dark }) => ({ url, alt, isPrimary, dark })),
        variants: variants.map((v) => ({
          _id: v._id, sku: v.sku, name: v.name, priceCents: toCents(v.price),
          compareAtCents: v.oldPrice === "" ? null : toCents(v.oldPrice), stock: Number(v.stock),
        })),
      });
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} onClose={onClose} onCancel={(e) => saving && e.preventDefault()} aria-labelledby="form-title">
      <form onSubmit={submit}>
        <h2 id="form-title">{product._id ? "Edit product" : "Add product"}</h2>

        <label><span>Name</span><input required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label><span>Description</span><textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <div className="row">
          <label><span>Brand</span>
            <select required value={brand} onChange={(e) => setBrand(e.target.value)}>
              <option value="">Choose a brand</option>
              {brands.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}
            </select>
          </label>
          <label><span>Category</span>
            <select required value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Choose a category</option>
              {categories.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
            </select>
          </label>
        </div>

        <fieldset>
          <legend>Photos</legend>
          {!images.length && <p className="faint">No photos yet — the product shows line art on the storefront.</p>}
          {images.map((img) => (
            <div className="row photo-row" key={img.key}>
              <span className={`thumb${img.dark ? " dark" : ""}`}><img src={img.url} alt="" /></span>
              <label className="grow"><span>Alt text</span><input maxLength={300} value={img.alt} onChange={changeImage(img.key, "alt")} /></label>
              <label className="check"><input type="radio" name="primary-photo" checked={img.isPrimary} onChange={() => setPrimary(img.key)} /> Main photo</label>
              <label className="check"><input type="checkbox" checked={img.dark} onChange={changeImage(img.key, "dark")} /> Dark background</label>
              <button type="button" className="btn text" onClick={() => removeImage(img.key)}>Remove</button>
            </div>
          ))}
          <label className="btn file-btn">
            <input type="file" accept={IMAGE_TYPES} multiple hidden onChange={addFiles} disabled={uploading || saving} />
            {uploading ? "Uploading…" : "Upload photos"}
          </label>
        </fieldset>

        {variants.map((v, i) => (
          <fieldset key={v.key}>
            <legend>Variant {i + 1}</legend>
            <div className="row">
              <label><span>SKU</span><input required maxLength={100} readOnly={Boolean(v._id)} value={v.sku} onChange={change(v.key, "sku")} /></label>
              <label><span>Variant name</span><input required maxLength={120} value={v.name} onChange={change(v.key, "name")} /></label>
            </div>
            <div className="row">
              <label><span>Price (₱)</span><input required type="number" min="0" step="0.01" value={v.price} onChange={change(v.key, "price")} /></label>
              <label><span>Old price (₱, optional)</span><input type="number" min="0" step="0.01" value={v.oldPrice} onChange={change(v.key, "oldPrice")} /></label>
              <label><span>Stock</span><input required type="number" min="0" step="1" value={v.stock} onChange={change(v.key, "stock")} /></label>
            </div>
            {variants.length > 1 && (
              <button type="button" className="btn text" onClick={() => setVariants((list) => list.filter((x) => x.key !== v.key))}>Remove variant {i + 1}</button>
            )}
          </fieldset>
        ))}
        <button type="button" className="btn" style={{ justifySelf: "start" }} onClick={() => setVariants((list) => [...list, blankVariant()])}>Add variant</button>

        <p role="alert" className="notice bad">{error}</p>
        <div className="foot">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={saving || uploading}>{saving ? "Saving" : uploading ? "Wait for photos" : "Save product"}</button>
        </div>
      </form>
    </dialog>
  );
}
