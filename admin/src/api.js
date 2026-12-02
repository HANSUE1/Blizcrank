// Fired when the session ends mid-use (expired, signed out elsewhere, or demoted); App shows the login screen.
export const SIGNED_OUT = "admin:signed-out";

export async function request(url, method = "GET", body) {
  const res = await fetch(url, {
    method,
    headers: body && { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.endsWith("/auth/login")) window.dispatchEvent(new Event(SIGNED_OUT));
    throw new Error(data.error ?? `Request failed (${res.status}).`);
  }
  return data;
}

export const money = (cents) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format((cents ?? 0) / 100);

export const dateOf = (iso) => new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
