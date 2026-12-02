import { useEffect, useRef, useState } from "react";
import { request, money, dateOf } from "./api.js";
import { StatusPill, PAYMENT_LABEL } from "./ui.jsx";

const STATUSES = ["pending", "paid", "processing", "shipped", "delivered", "cancelled", "refunded"];
const PAYMENT_STATUSES = ["unpaid", "paid", "partially_paid", "refunded"];
const SHIPMENT_STATUSES = ["pending", "shipped", "in_transit", "out_for_delivery", "delivered", "failed", "returned"];
const words = (s) => s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

// The tabs group the states by what the shop does next.
const VIEWS = [
  ["open", "To fulfil", (o) => ["pending", "paid", "processing"].includes(o.status)],
  ["shipped", "Shipped", (o) => o.status === "shipped"],
  ["delivered", "Delivered", (o) => o.status === "delivered"],
  ["closed", "Cancelled or refunded", (o) => ["cancelled", "refunded"].includes(o.status)],
  ["all", "All", () => true],
];
const LIST_LIMIT = 200; // the API returns the newest 200

function OrderDetail({ order, onClose, onSaved, onDeleted }) {
  const dialog = useRef(null);
  const shipment = order.shipments?.[order.shipments.length - 1] ?? null;
  const [status, setStatus] = useState(order.status);
  const [paymentStatus, setPaymentStatus] = useState(order.paymentStatus);
  const [carrier, setCarrier] = useState(shipment?.carrier ?? "");
  const [trackingNumber, setTrackingNumber] = useState(shipment?.trackingNumber ?? "");
  const [shipmentStatus, setShipmentStatus] = useState(shipment?.status ?? "pending");
  const [notes, setNotes] = useState(order.notes ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => dialog.current.showModal(), []);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request(`/api/orders/${order._id}`, "PATCH", {
        status, paymentStatus, carrier, trackingNumber, shipmentStatus, notes,
      });
      onSaved(`${order.orderNumber} was updated.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function remove() {
    if (busy || !window.confirm(`Delete order ${order.orderNumber}? This cannot be undone.`)) return;
    setBusy(true);
    setError("");
    try {
      await request(`/api/orders/${order._id}`, "DELETE");
      onDeleted(`${order.orderNumber} was deleted.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const a = order.shippingAddress;
  return (
    <dialog ref={dialog} onClose={onClose} onCancel={(e) => busy && e.preventDefault()} aria-labelledby="order-title">
      <form onSubmit={save}>
        <div className="dlg-head">
          <h2 id="order-title">Order <span className="mono">{order.orderNumber}</span></h2>
          <p className="muted">Placed {dateOf(order.placedAt)} by {order.email}</p>
        </div>

        <div>
          <ul className="lines">
            {order.items.map((i) => (
              <li key={String(i.variantId)}>
                <span>{i.quantity} × {i.productName}{i.variantName !== "Standard" && <span className="muted"> ({i.variantName})</span>}</span>
                <span className="num">{money(i.lineTotalCents)}</span>
              </li>
            ))}
          </ul>
          <div className="totals">
            <div><span className="muted">Subtotal</span><span className="num">{money(order.subtotalCents)}</span></div>
            <div><span className="muted">Shipping</span><span className="num">{order.shippingCents ? money(order.shippingCents) : "Free"}</span></div>
            <div className="grand"><span>Total, {PAYMENT_LABEL[order.paymentStatus]?.toLowerCase() ?? order.paymentStatus}</span><span className="num">{money(order.totalCents)}</span></div>
          </div>
        </div>

        <p className="address">
          Ship to {a.recipientName}, {a.line1}{a.barangay ? `, ${a.barangay}` : ""}, {a.city}, {a.province} {a.postalCode} ({a.region}) · {a.phone}
        </p>

        <fieldset>
          <legend>Fulfilment</legend>
          <div className="row">
            <label><span>Order status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                {STATUSES.map((s) => <option key={s} value={s}>{words(s)}</option>)}
              </select>
            </label>
            <label><span>Payment</span>
              <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
                {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{PAYMENT_LABEL[s]}</option>)}
              </select>
            </label>
          </div>
          <div className="row">
            <label><span>Carrier</span><input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="J&T Express" /></label>
            <label><span>Tracking number</span><input value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} /></label>
            <label><span>Shipment</span>
              <select value={shipmentStatus} onChange={(e) => setShipmentStatus(e.target.value)}>
                {SHIPMENT_STATUSES.map((s) => <option key={s} value={s}>{words(s)}</option>)}
              </select>
            </label>
          </div>
          <label><span>Notes</span><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        </fieldset>

        <p role="alert" className="notice bad">{error}</p>
        <div className="foot">
          <button type="button" className="btn danger" disabled={busy} onClick={remove}>Delete order</button>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Close</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? "Saving" : "Save changes"}</button>
        </div>
      </form>
    </dialog>
  );
}

export default function Orders({ onCount }) {
  const [orders, setOrders] = useState(null);
  const [view, setView] = useState("open");
  const [selected, setSelected] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const list = await request("/api/orders");
    setOrders(list);
    onCount?.(list.filter(VIEWS[0][2]).length);
  }

  useEffect(() => {
    load().catch((err) => setError(`Couldn't load orders: ${err.message}`));
  }, []);

  function done(text) {
    setSelected(null);
    setMessage("");
    setError("");
    load().then(() => setMessage(text)).catch((err) => setError(err.message));
  }

  const all = orders ?? [];
  const open = all.filter(VIEWS[0][2]);
  const unpaidValue = open.filter((o) => o.paymentStatus !== "paid").reduce((sum, o) => sum + o.totalCents, 0);
  const oldest = open.at(-1); // the list is newest first
  const shown = all.filter(VIEWS.find(([id]) => id === view)[2]);

  return (
    <>
      <header className="title-row">
        <div>
          <h1>Orders</h1>
          <p className="sub">
            {!orders ? "Loading orders…"
              : open.length ? <><strong>{open.length} to fulfil</strong>{oldest && `, the oldest placed ${dateOf(oldest.placedAt)}`}. {money(unpaidValue)} of it is still to be collected.</>
              : "Nothing waiting. Every order has shipped or closed."}
          </p>
        </div>
      </header>

      <div className="tabs" role="tablist" aria-label="Orders by stage">
        {VIEWS.map(([id, label, test]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}>
            {label}<span className="n">{orders ? all.filter(test).length : "–"}</span>
          </button>
        ))}
      </div>

      <p role="status" className="notice ok">{message}</p>
      <p role="alert" className="notice bad">{error}</p>

      <div className="panel">
        <table>
          <thead>
            <tr><th>Order</th><th>Customer</th><th className="num">Items</th><th className="num">Total</th><th>Payment</th><th>Stage</th><th><span className="sr-only">Action</span></th></tr>
          </thead>
          <tbody>
            {!orders && [0, 1, 2].map((i) => <tr key={i} className="loading"><td /><td /><td /><td /><td /><td /><td /></tr>)}
            {shown.map((o) => (
              <tr key={o._id}>
                <td data-label="Order" className="name"><span className="mono">{o.orderNumber}</span><span className="sub">{dateOf(o.placedAt)}</span></td>
                <td data-label="Customer">{o.shippingAddress?.recipientName || "—"}<span className="sub">{o.email}</span></td>
                <td data-label="Items" className="num">{o.itemCount}</td>
                <td data-label="Total" className="num">{money(o.totalCents)}</td>
                <td data-label="Payment" className={o.paymentStatus === "paid" ? "" : "muted"}>{PAYMENT_LABEL[o.paymentStatus] ?? o.paymentStatus}</td>
                <td data-label="Stage"><StatusPill status={o.status} /></td>
                <td className="actions"><button type="button" className="btn" onClick={() => setSelected(o)} aria-label={`Manage order ${o.orderNumber}`}>Manage</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {orders && !shown.length && (
          <p className="empty">{view === "open" ? "No orders waiting to be packed." : "No orders at this stage."}</p>
        )}
      </div>
      {all.length >= LIST_LIMIT && <p className="faint" style={{ marginTop: 12 }}>Showing the newest {LIST_LIMIT} orders.</p>}

      {selected && <OrderDetail order={selected} onClose={() => setSelected(null)} onSaved={done} onDeleted={done} />}
    </>
  );
}
