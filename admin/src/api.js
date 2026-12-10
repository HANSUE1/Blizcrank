// Fired when the session ends mid-use (expired, signed out elsewhere, or demoted); App shows the login screen.
export const SIGNED_OUT = "admin:signed-out";

const OFFLINE = "Can't reach the server. Check your connection and try again.";

export async function request(url, method = "GET", body) {
  const res = await fetch(url, {
    method,
    headers: body && { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  }).catch(() => { throw new Error(OFFLINE); });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.endsWith("/auth/login")) window.dispatchEvent(new Event(SIGNED_OUT));
    throw new Error(data.error ?? `Request failed (${res.status}).`);
  }
  return data;
}

// The storefront's formatter, so admin and store show the same amount the same way.
export { money } from "../../public/js/pricing.js";

// Sends the file as the raw request body; the server stores the bytes in
// MongoDB and answers { id, url, mimeType, size }.
export async function uploadImage(file) {
  const res = await fetch(`/media?filename=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  }).catch(() => { throw new Error(OFFLINE); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT));
    throw new Error(data.error ?? `Upload failed (${res.status}).`);
  }
  return data;
}

export const dateOf = (iso) => new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
