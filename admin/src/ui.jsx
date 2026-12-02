// The shop's mark and the handful of outline icons the admin uses (16px, 1.5px stroke).

export function Mark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#e0a93f" />
      <path d="M18 4 8 18h6l-2 10 12-15h-7z" fill="#17110a" />
    </svg>
  );
}

const PATHS = {
  box: "M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9",
  tag: "M3 12V4h8l10 10-8 8zM7.5 8.5h.01",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.8-3.4 3.3-5.5 6.5-5.5s5.7 2.1 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.8c1.8.8 3 2.6 3.5 5.2",
  store: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  exit: "M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4",
  plus: "M12 5v14M5 12h14",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
};

export function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

// Order states in the shop's own words. Gold marks what is waiting on the shop; closed orders stay grey.
const STATE = {
  pending: ["New", "gold"],
  paid: ["Paid", "gold"],
  processing: ["Packing", "warn"],
  shipped: ["Shipped", "info"],
  delivered: ["Delivered", "good"],
  cancelled: ["Cancelled", ""],
  refunded: ["Refunded", ""],
};

export function StatusPill({ status }) {
  const [label, tone] = STATE[status] ?? [status, ""];
  return <span className={`pill ${tone}`}>{label}</span>;
}

export const PAYMENT_LABEL = { unpaid: "Unpaid", paid: "Paid", partially_paid: "Part paid", refunded: "Refunded" };
