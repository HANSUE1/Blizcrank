export class AuthError extends Error {}

export async function request(url, method = "GET", body) {
  const res = await fetch(url, {
    method,
    headers: body && { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new AuthError(data.error ?? "Please sign in.");
    throw new Error(data.error ?? `Request failed (${res.status}).`);
  }
  return data;
}

export const money = (cents) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format((cents ?? 0) / 100);

export const dateOf = (iso) => new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
