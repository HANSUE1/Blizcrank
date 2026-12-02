import { useEffect, useRef, useState } from "react";
import { request, money, dateOf } from "./api.js";

const STATUSES = ["pending", "paid", "processing", "shipped", "delivered", "cancelled", "refunded"];
const PAYMENT_STATUSES = ["unpaid", "paid", "partially_paid", "refunded"];
const SHIPMENT_STATUSES = ["pending", "shipped", "in_transit", "out_for_delivery", "delivered", "failed", "returned"];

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
    if (!window.confirm(`Delete order ${order.orderNumber}? This cannot be undone.`)) return;
    try {
      await request(`/api/orders/${order._id}`, "DELETE");
      onDeleted(`${order.orderNumber} was deleted.`);
    } catch (err) {
      setError(err.message);
    }
  }

  const address = order.shippingAddress;
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="order-title">
      <form onSubmit={save}>
        <div className="row space">
          <h2 id="order-title">Order {order.orderNumber}</h2>
          <p className="muted">{dateOf(order.placedAt)} · {order.email}</p>
        </div>

        <ul className="order-lines">
          {order.items.map((i) => (
            <li key={String(i.variantId)}>{i.quantity} × {i.productName} <span className="muted">{i.variantName !== "Standard" ? `(${i.variantName})` : ""}</span> <span className="num">{money(i.lineTotalCents)}</span></li>
          ))}
        </ul>
        <p className="muted">
          Ship to {address.recipientName}, {address.line1}{address.barangay ? `, ${address.barangay}` : ""}, {address.city}, {address.province} {address.postalCode} ({address.region}) · {address.phone}
        </p>
        <p>Subtotal {money(order.subtotalCents)} · Shipping {money(order.shippingCents)} · <strong>Total {money(order.totalCents)}</strong> ({order.paymentStatus})</p>

        <fieldset>
          <legend>Fulfilment</legend>
          <div className="row">
            <label><span>Order status</span>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label><span>Payment status</span>
              <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
                {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>
          <div className="row">
            <label><span>Carrier</span><input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="e.g. J&T Express" /></label>
            <label><span>Tracking number</span><input value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} /></label>
            <label><span>Shipment status</span>
              <select value={shipmentStatus} onChange={(e) => setShipmentStatus(e.target.value)}>
                {SHIPMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>
          <label><span>Notes</span><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        </fieldset>

        <p role="alert" className="bad">{error}</p>
        <div className="row">
          <button type="submit" className="primary" disabled={busy}>Save changes</button>
          <button type="button" className="danger" onClick={remove}>Delete order</button>
          <button type="button" onClick={onClose}>Close</button>
        </div>
      </form>
    </dialog>
  );
}

export default function Orders() {
  const [orders, setOrders] = useState(null);
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load(filter = status) {
    setOrders(await request(`/api/orders${filter ? `?status=${filter}` : ""}`));
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  function done(text) {
    setSelected(null);
    setMessage("");
    setError("");
    load().then(() => setMessage(text)).catch((err) => setError(err.message));
  }

  return (
    <>
      <div className="toolbar">
        <label>
          <span>Filter by status</span>
          <select value={status} onChange={(e) => { setStatus(e.target.value); load(e.target.value).catch((err) => setError(err.message)); }}>
            <option value="">All orders</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </div>

      <p role="status" className="ok">{message}</p>
      <p role="alert" className="bad">{error}</p>

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Order</th><th>Placed</th><th>Customer</th><th className="num">Items</th><th className="num">Total</th><th>Payment</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {(orders ?? []).map((o) => (
              <tr key={o._id}>
                <td data-label="Order" className="name">{o.orderNumber}</td>
                <td data-label="Placed">{dateOf(o.placedAt)}</td>
                <td data-label="Customer">{o.email}</td>
                <td data-label="Items" className="num">{o.itemCount}</td>
                <td data-label="Total" className="num">{money(o.totalCents)}</td>
                <td data-label="Payment">{o.paymentStatus}</td>
                <td data-label="Status"><span className={"st " + o.status}>{o.status}</span></td>
                <td className="actions"><button type="button" onClick={() => setSelected(o)}>Manage</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {orders && !orders.length && <p className="empty">No orders here yet.</p>}
      </div>

      {selected && (
        <OrderDetail
          order={selected}
          onClose={() => setSelected(null)}
          onSaved={done}
          onDeleted={done}
        />
      )}
    </>
  );
}
