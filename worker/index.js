// Same-origin handler for the contact form (/, /contact) and the quote sheet (/quote-sheet).
// Both forms post here as a normal browser form; static assets are served by Cloudflare directly.
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MULTIPART_LIMIT = MAX_FILE_BYTES + 1024 * 1024;
const TEXT_LIMIT = 64 * 1024;
const TURNSTILE_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const ENDPOINTS = new Set(["/api/contact", "/api/quote"]);

const ALLOWED_ORIGINS = new Set([
  "https://cartridgeexchangemn.com",
  "https://www.cartridgeexchangemn.com",
  "https://cartridgeexchangemn-com-staging.sharegiver.workers.dev",
]);

// Fields the page or its script adds that are not visitor input.
const INTERNAL_FIELDS = new Set([
  "_form", "_back", "_return", "_page", "website_url", "op", "cf-turnstile-response",
]);

// Contact form (home page and /contact). The visitor's email field is named "mail".
const CONTACT_FIELDS = [
  ["name", "Your name"],
  ["mail", "Your e-mail address"],
  ["subject", "Subject"],
  ["message", "Message"],
];

// Quote sheet (/quote-sheet), in page order.
const QUOTE_FIELDS = [
  ["contact", "Contact"],
  ["company", "Company"],
  ["address", "Address"],
  ["city", "City"],
  ["state", "State"],
  ["zip", "Zip"],
  ["phone", "Phone"],
  ["fax", "Fax"],
  ["email", "Email"],
  ["supplier", "Current Supplier(s)"],
  ["learnus", "How did you learn about us"],
];
for (let i = 1; i <= 6; i++) {
  QUOTE_FIELDS.push(["print" + i, "Item " + i + " - Print Manufacturer"]);
  QUOTE_FIELDS.push(["model" + i, "Item " + i + " - Model"]);
  QUOTE_FIELDS.push(["cartridge" + i, "Item " + i + " - Cartridge"]);
  QUOTE_FIELDS.push(["option" + i, "Item " + i + " - Type"]);
}
const OPTION_LABELS = { oem: "OEM", compatible: "Compatible", both: "Both" };

const MAX_LINE = 1000;
const MAX_MESSAGE = 10000;
const GENERIC_ERROR = "Sorry, your message could not be sent. Please check the required fields and try again.";
const REQUIRED_ERROR = "Please fill in all required fields (marked *).";

class FormError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

function isFile(value) {
  return value !== null && typeof value === "object" && typeof value.arrayBuffer === "function";
}

function validEmail(value) {
  if (typeof value !== "string" || value.length > 254) return false;
  return /^[^\s@<>(),;:"\[\]\\\u0000-\u001f\u007f]+@[^\s@<>(),;:"\[\]\\\u0000-\u001f\u007f]+\.[^\s@<>(),;:"\[\]\\\u0000-\u001f\u007f]+$/.test(value);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function oneLine(value) {
  return String(value).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();
}

function allowedOrigin(request) {
  const url = new URL(request.url);
  let origin = request.headers.get("Origin");
  if (origin === null) {
    const referer = request.headers.get("Referer");
    if (!referer) return false;
    try { origin = new URL(referer).origin; } catch { return false; }
  }
  if (origin !== url.origin) return false;
  return ALLOWED_ORIGINS.has(origin);
}

function formKind(pathname, form) {
  if (pathname === "/api/quote") return "quote";
  const marker = form ? form.get("_form") : null;
  if (marker === "quote") return "quote";
  if (marker === "contact") return "contact";
  if (form && (form.has("contact") || form.has("address")) && !form.has("mail")) return "quote";
  return "contact";
}

function defaultBack(kind) {
  return kind === "quote" ? "/quote-sheet" : "/contact";
}

function backPath(form, kind) {
  const value = form ? form.get("_back") : null;
  if (typeof value === "string" && /^\/(?!\/)[A-Za-z0-9/_-]*\/?$/.test(value)) return value;
  return defaultBack(kind);
}

function pageUrl(request, form, kind) {
  const origin = new URL(request.url).origin;
  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      const u = new URL(referer);
      if (u.origin === origin) {
        u.hash = "";
        u.search = "";
        return u.href;
      }
    } catch { /* fall through */ }
  }
  return origin + backPath(form, kind);
}

async function readForm(request) {
  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  const multipart = contentType.startsWith("multipart/form-data");
  const urlencoded = contentType.startsWith("application/x-www-form-urlencoded");
  if (!multipart && !urlencoded) {
    throw new FormError(415, "Unsupported form submission format.");
  }
  const limit = multipart ? MULTIPART_LIMIT : TEXT_LIMIT;
  const tooLarge = () => new FormError(413, "Your submission or attachment is too large. Attachments can be up to 25 MB.");
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > limit) throw tooLarge();

  const chunks = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel();
          throw tooLarge();
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  chunks.length = 0;
  try {
    const form = await new Response(body, { headers: { "Content-Type": request.headers.get("Content-Type") } }).formData();
    let count = 0;
    for (const _ of form) {
      if (++count > 150) throw new FormError(400, "Too many form fields.");
    }
    return form;
  } catch (e) {
    if (e instanceof FormError) throw e;
    throw new FormError(400, "The form submission could not be read. Please try again.");
  }
}

// Reads a text field. The page script appends generated copies of some fields after the
// visible ones (contact: "email" and a combined "message"; quote: "name" and "message"),
// so when a field appears more than once the first (visible) value is used.
function field(form, key) {
  const values = form.getAll(key).filter((v) => typeof v === "string");
  if (form.getAll(key).some((v) => typeof v !== "string")) {
    throw new FormError(400, "Invalid form field: " + key + ".");
  }
  return values.length ? values[0].trim() : "";
}

async function verifyTurnstile(request, env, form) {
  const token = form.get("cf-turnstile-response");
  const failure = "The security check failed or expired. Please complete it and press send again.";
  if (typeof token !== "string" || !token || token.length > 2048) {
    throw new FormError(400, failure);
  }
  if (!env.TURNSTILE_SECRET) {
    console.error("Contact form: TURNSTILE_SECRET is not configured.");
    throw new FormError(503, GENERIC_ERROR);
  }
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) body.set("remoteip", ip);
  let result;
  try {
    const response = await fetch(TURNSTILE_URL, { method: "POST", body });
    if (!response.ok) throw new Error("siteverify HTTP " + response.status);
    result = await response.json();
  } catch {
    console.error("Contact form: Turnstile verification service unavailable.");
    throw new FormError(503, GENERIC_ERROR);
  }
  if (!result || result.success !== true) throw new FormError(400, failure);
  const hostname = new URL(request.url).hostname;
  if (result.hostname && String(result.hostname).toLowerCase() !== hostname.toLowerCase()) {
    throw new FormError(400, failure);
  }
}

function safeFilename(name) {
  const cleaned = String(name || "attachment")
    .split(/[\\/]/).pop()
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  return cleaned.slice(0, 200) || "attachment";
}

function checkLength(label, value, max) {
  if (value.length > max) {
    throw new FormError(400, label + " must be " + max + " characters or fewer.");
  }
}

async function handleForm(request, env) {
  const url = new URL(request.url);
  if (!allowedOrigin(request)) {
    return jsonResponse(403, { ok: false, error: "Form submissions are only accepted from this website." });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { ok: false, error: "Method not allowed." }, { Allow: "POST" });
  }

  const wantsJson = (request.headers.get("Accept") || "").includes("application/json");
  let form = null;
  let kind = url.pathname === "/api/quote" ? "quote" : "contact";
  const finish = (ok, status = 200, error = GENERIC_ERROR, headers = {}) => {
    if (!wantsJson) {
      const location = new URL(backPath(form, kind), request.url);
      location.search = ok ? "?sent=1" : "?sent=0";
      return new Response(null, {
        status: 303,
        headers: { Location: location.pathname + location.search, "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
      });
    }
    return ok
      ? jsonResponse(200, { ok: true, redirect: backPath(form, kind) + "?sent=1" })
      : jsonResponse(status, { ok: false, error }, headers);
  };

  try {
    form = await readForm(request);
    kind = formKind(url.pathname, form);

    const trapped = form.getAll("website_url").some((v) => (typeof v === "string" ? v !== "" : isFile(v) && v.size > 0));
    if (trapped) return finish(true);

    const rows = [];
    let replyTo = "";
    let subject = "";
    let heading = "";
    const known = new Set(INTERNAL_FIELDS);

    if (kind === "contact") {
      const values = {};
      for (const [key, label] of CONTACT_FIELDS) {
        values[key] = field(form, key);
        known.add(key);
        checkLength(label, values[key], key === "message" ? MAX_MESSAGE : MAX_LINE);
      }
      known.add("email"); // generated by the page script from "mail"
      for (const [key] of CONTACT_FIELDS) {
        if (!values[key]) throw new FormError(400, REQUIRED_ERROR);
      }
      if (!validEmail(values.mail)) throw new FormError(400, "Please enter a valid email address.");
      replyTo = values.mail;
      for (const [key, label] of CONTACT_FIELDS) rows.push([label, values[key]]);
      heading = "New message from the contact form on cartridgeexchangemn.com";
      subject = "New contact form message from cartridgeexchangemn.com - " + oneLine(values.name) +
        " - " + oneLine(values.subject);
    } else {
      const values = {};
      for (const [key, label] of QUOTE_FIELDS) {
        values[key] = field(form, key);
        known.add(key);
        checkLength(label, values[key], MAX_LINE);
      }
      known.add("name");    // generated by the page script from "contact"
      known.add("message"); // generated by the page script: all fields combined
      for (const key of ["contact", "address", "city", "phone"]) {
        if (!values[key]) throw new FormError(400, REQUIRED_ERROR);
      }
      if (values.email && !validEmail(values.email)) {
        throw new FormError(400, "Please enter a valid email address.");
      }
      replyTo = values.email;
      for (const [key, label] of QUOTE_FIELDS) {
        let v = values[key];
        if (/^option\d$/.test(key) && OPTION_LABELS[v]) v = OPTION_LABELS[v];
        rows.push([label, v || "(not provided)"]);
      }
      heading = "New quote sheet request from cartridgeexchangemn.com";
      subject = "New quote sheet request from cartridgeexchangemn.com - " + oneLine(values.contact) +
        (values.company ? " (" + oneLine(values.company) + ")" : "");
    }

    // Any other text field the page sends is kept, so nothing a visitor typed is dropped.
    for (const [key, value] of form) {
      if (known.has(key) || isFile(value)) continue;
      rows.push([key, value]);
    }

    const files = [];
    let attachmentBytes = 0;
    for (const [key, value] of form) {
      if (!isFile(value)) continue;
      if (value.size === 0 && !value.name) continue; // No file selected.
      if (kind !== "quote") throw new FormError(400, "This form does not accept attachments.");
      files.push({ file: value, filename: safeFilename(value.name) });
      attachmentBytes += value.size;
    }
    if (attachmentBytes > MAX_FILE_BYTES) {
      throw new FormError(413, "Your attachment is too large. Attachments can be up to 25 MB.");
    }

    await verifyTurnstile(request, env, form);

    const recipients = String(env.LEAD_TO || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!env.EMAIL || !recipients.length || recipients.length > 50 || recipients.some((r) => !validEmail(r))) {
      console.error("Contact form: EMAIL binding or LEAD_TO is missing or invalid.");
      throw new FormError(503, GENERIC_ERROR);
    }

    for (const { filename } of files) rows.push(["Attachment", filename]);
    const time = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      weekday: "short", year: "numeric", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short",
    }).format(new Date());
    rows.push(["Page", pageUrl(request, form, kind)]);
    rows.push(["Time (America/Chicago)", time]);

    const text = heading + "\n\n" + rows.map(([label, value]) => label + ": " + value).join("\n");
    const html = "<h2>" + escapeHtml(heading) + '</h2><table cellpadding="6" cellspacing="0" style="border-collapse:collapse">' +
      rows.map(([label, value]) =>
        '<tr><th align="left" valign="top" style="border-bottom:1px solid #ddd">' + escapeHtml(label) +
        '</th><td valign="top" style="border-bottom:1px solid #ddd;white-space:pre-wrap">' +
        escapeHtml(value).replace(/\r\n|\r|\n/g, "<br>") + "</td></tr>"
      ).join("") + "</table>";

    const mail = {
      from: { name: "CartridgeExchangeMN Website", email: "leads@cartridgeexchangemn.com" },
      to: recipients.length === 1 ? recipients[0] : recipients,
      subject: subject.slice(0, 900),
      text,
      html,
    };
    if (replyTo) mail.replyTo = replyTo;
    if (files.length) {
      mail.attachments = [];
      for (const { file, filename } of files) {
        mail.attachments.push({
          content: await file.arrayBuffer(),
          filename,
          type: file.type || "application/octet-stream",
          disposition: "attachment",
        });
      }
    }

    try {
      await env.EMAIL.send(mail);
    } catch (e) {
      console.error("Contact form: email sending failed.", e && e.code ? String(e.code) : "unknown error");
      throw new FormError(502, GENERIC_ERROR);
    }
    return finish(true);
  } catch (e) {
    if (e instanceof FormError) return finish(false, e.status, e.message, e.headers);
    console.error("Contact form: unexpected error.");
    return finish(false, 500);
  }
}

function jsonResponse(status, data, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      ...headers,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (ENDPOINTS.has(url.pathname)) return handleForm(request, env);
    return env.ASSETS.fetch(request);
  },
};
