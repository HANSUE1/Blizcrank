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

<<<<<<< HEAD
=======
// Sends the file as the raw request body; the server stores the bytes in
// MongoDB and answers { id, url, mimeType, size }.
export async function uploadImage(file) {
  const res = await fetch(`/media?filename=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT));
    throw new Error(data.error ?? `Upload failed (${res.status}).`);
  }
  return data;
}

>>>>>>> b73acc90fad9e07a125af019d35de64e950b7238
export const dateOf = (iso) => new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
