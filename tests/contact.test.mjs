// Run with: node --test tests/contact.test.mjs
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import worker from "../worker/index.js";

const config = JSON.parse(await fs.readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
const staging = JSON.parse(await fs.readFile(new URL("../wrangler.staging.jsonc", import.meta.url), "utf8"));
const originalFetch = globalThis.fetch;
const originalError = console.error;
let sent, verified, env, tokenValid, verificationHost, emailFails;

beforeEach(() => {
  sent = [];
  verified = [];
  tokenValid = true;
  verificationHost = null;
  emailFails = false;
  env = {
    ...config.vars,
    TURNSTILE_SECRET: "test-only-secret",
    EMAIL: {
      async send(message) {
        if (emailFails) throw Object.assign(new Error("send failed"), { code: "E_TEST" });
        sent.push(message);
        return { messageId: "test-message" };
      },
    },
    ASSETS: {
      async fetch(request) {
        return new Response("asset:" + new URL(request.url).pathname, { status: 404 });
      },
    },
  };
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    assert.equal(options.method, "POST");
    const params = new URLSearchParams(options.body);
    verified.push(Object.fromEntries(params));
    return Response.json({
      success: tokenValid && params.get("response") === "valid-token",
      hostname: verificationHost || "cartridgeexchangemn.com",
    });
  };
  console.error = () => {};
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  console.error = originalError;
});

function contactFields(overrides = {}) {
  return {
    _form: "contact",
    _return: "contact",
    _back: "/contact",
    website_url: "",
    name: "Jane Doe",
    mail: "jane@example.com",
    subject: "Toner question",
    message: "Hello,\nDo you have HP 26A?",
    "cf-turnstile-response": "valid-token",
    op: "Send message",
    // Added by the page script on submit:
    email: "jane@example.com",
    ...overrides,
  };
}

function quoteFields(overrides = {}) {
  return {
    _form: "quote",
    _return: "quote-sheet",
    _back: "/quote-sheet",
    website_url: "",
    contact: "John Smith",
    company: "Smith Co",
    address: "1 Main St",
    city: "Minneapolis",
    state: "MN",
    zip: "55401",
    phone: "612-555-0100",
    fax: "",
    email: "john@example.com",
    supplier: "Staples",
    learnus: "Google",
    print1: "HP",
    model1: "LaserJet Pro",
    cartridge1: "26A",
    option1: "compatible",
    "cf-turnstile-response": "valid-token",
    op: "Submit",
    // Added by the page script on submit:
    name: "John Smith",
    ...overrides,
  };
}

function request(fields, options = {}) {
  const origin = options.site || "https://cartridgeexchangemn.com";
  const headers = { ...(options.json ? { Accept: "application/json" } : { Accept: "text/html" }), ...(options.headers || {}) };
  if (options.origin !== null) headers.Origin = options.origin || origin;
  if (options.referer) headers.Referer = options.referer;
  let body;
  if (options.file) {
    body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    body.append(options.fileField || "upload", options.file, options.file.name);
  } else {
    body = new URLSearchParams();
    for (const [k, v] of Object.entries(fields)) {
      if (Array.isArray(v)) v.forEach((x) => body.append(k, x));
      else body.append(k, v);
    }
  }
  return new Request(origin + (options.path || "/api/contact"), {
    method: options.method || "POST",
    headers,
    body: options.method === "GET" ? undefined : body,
  });
}

async function submit(fields, options = {}) {
  const response = await worker.fetch(request(fields, options), env);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* redirect */ }
  return { response, status: response.status, data, location: response.headers.get("Location") };
}

test("wrangler configs: worker, assets, EMAIL binding, LEAD_TO Gmail for testing, keep_vars", () => {
  for (const c of [config, staging]) {
    assert.equal(c.main, "worker/index.js");
    assert.equal(c.assets.binding, "ASSETS");
    assert.deepEqual(c.assets.run_worker_first, ["/api/contact", "/api/quote"]);
    assert.deepEqual(c.send_email, [{ name: "EMAIL" }]);
    assert.equal(c.keep_vars, true);
  }
  assert.equal(config.name, "cartridgeexchangemn-com");
  assert.equal(config.vars.LEAD_TO, "windel.bangahon.wb@gmail.com");
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
});

test("contact form: sends every field, from leads@, reply-to visitor, to Gmail for testing", async () => {
  const r = await submit(contactFields({ message: ["Hello,\nDo you have HP 26A?", "Subject: Toner question\n\nHello,\nDo you have HP 26A?"] }));
  assert.equal(r.status, 303);
  assert.equal(r.location, "/contact?sent=1");
  assert.equal(verified.length, 1);
  assert.equal(verified[0].secret, "test-only-secret");
  assert.equal(sent.length, 1);
  const m = sent[0];
  assert.deepEqual(m.from, { name: "CartridgeExchangeMN Website", email: "leads@cartridgeexchangemn.com" });
  assert.equal(m.to, "windel.bangahon.wb@gmail.com");
  assert.equal(m.replyTo, "jane@example.com");
  assert.equal(m.subject, "New contact form message from cartridgeexchangemn.com - Jane Doe - Toner question");
  for (const s of ["Your name: Jane Doe", "Your e-mail address: jane@example.com", "Subject: Toner question", "Message: Hello,\nDo you have HP 26A?"]) {
    assert.ok(m.text.includes(s), s);
  }
  assert.ok(!m.text.includes("Subject: Toner question\n\nHello"), "generated combined message not duplicated");
  assert.ok(!/^email:/m.test(m.text));
  assert.ok(m.html.includes("Jane Doe"));
});

test("contact form from the home page returns to /", async () => {
  const r = await submit(contactFields({ _return: "./", _back: "/" }));
  assert.equal(r.status, 303);
  assert.equal(r.location, "/?sent=1");
});

test("quote sheet: sends every field with labels, reply-to the quote email", async () => {
  const r = await submit(quoteFields({ message: "Quote sheet request\n\nContact: John Smith" }));
  assert.equal(r.status, 303);
  assert.equal(r.location, "/quote-sheet?sent=1");
  assert.equal(sent.length, 1);
  const m = sent[0];
  assert.equal(m.to, "windel.bangahon.wb@gmail.com");
  assert.equal(m.replyTo, "john@example.com");
  assert.equal(m.subject, "New quote sheet request from cartridgeexchangemn.com - John Smith (Smith Co)");
  for (const s of ["Contact: John Smith", "Company: Smith Co", "Address: 1 Main St", "City: Minneapolis", "State: MN",
    "Zip: 55401", "Phone: 612-555-0100", "Fax: (not provided)", "Email: john@example.com", "Current Supplier(s): Staples",
    "How did you learn about us: Google", "Item 1 - Print Manufacturer: HP", "Item 1 - Model: LaserJet Pro",
    "Item 1 - Cartridge: 26A", "Item 1 - Type: Compatible", "Item 6 - Type: (not provided)"]) {
    assert.ok(m.text.includes(s), s);
  }
  assert.ok(!m.text.includes("Quote sheet request\n\nContact"), "generated combined message skipped");
  assert.ok(!/^name:/m.test(m.text));
});

test("quote sheet via /api/quote works too", async () => {
  const r = await submit(quoteFields(), { path: "/api/quote" });
  assert.equal(r.status, 303);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /^New quote sheet request/);
});

test("quote sheet without an email sends with no reply-to", async () => {
  const r = await submit(quoteFields({ email: "" }));
  assert.equal(r.status, 303);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].replyTo, undefined);
});

test("quote sheet attaches uploaded files", async () => {
  const file = new File(["cartridge list"], "list.txt", { type: "text/plain" });
  const r = await submit(quoteFields(), { file });
  assert.equal(r.status, 303);
  assert.equal(sent[0].attachments.length, 1);
  assert.equal(sent[0].attachments[0].filename, "list.txt");
});

test("contact form rejects unexpected attachments", async () => {
  const file = new File(["x"], "x.txt", { type: "text/plain" });
  const r = await submit(contactFields(), { file });
  assert.equal(r.status, 303);
  assert.equal(r.location, "/contact?sent=0");
  assert.equal(sent.length, 0);
});

test("missing required fields are rejected on both forms", async () => {
  for (const key of ["name", "mail", "subject", "message"]) {
    const r = await submit(contactFields({ [key]: "" }), { json: true });
    assert.equal(r.status, 400, key);
  }
  for (const key of ["contact", "address", "city", "phone"]) {
    const r = await submit(quoteFields({ [key]: "" }), { json: true });
    assert.equal(r.status, 400, key);
  }
  assert.equal((await submit(contactFields({ mail: "not-an-email" }), { json: true })).status, 400);
  assert.equal((await submit(quoteFields({ email: "bad@" }), { json: true })).status, 400);
  assert.equal(sent.length, 0);
});

test("bad or missing Turnstile token is rejected", async () => {
  let r = await submit(contactFields({ "cf-turnstile-response": "bad" }), { json: true });
  assert.equal(r.status, 400);
  r = await submit(quoteFields({ "cf-turnstile-response": "" }), { json: true });
  assert.equal(r.status, 400);
  verificationHost = "other.example";
  r = await submit(contactFields(), { json: true });
  assert.equal(r.status, 400);
  assert.equal(sent.length, 0);
});

test("honeypot is silently dropped on both forms", async () => {
  let r = await submit(contactFields({ website_url: "http://spam.example" }));
  assert.equal(r.status, 303);
  assert.equal(r.location, "/contact?sent=1");
  r = await submit(quoteFields({ website_url: "spam" }));
  assert.equal(r.location, "/quote-sheet?sent=1");
  assert.equal(sent.length, 0);
  assert.equal(verified.length, 0);
});

test("foreign, null and missing origins are rejected", async () => {
  assert.equal((await submit(contactFields(), { origin: "https://evil.example" })).status, 403);
  assert.equal((await submit(quoteFields(), { origin: "https://evil.example" })).status, 403);
  assert.equal((await submit(contactFields(), { origin: "null" })).status, 403);
  assert.equal((await submit(contactFields(), { origin: null })).status, 403);
  const ok = await submit(contactFields(), { origin: null, referer: "https://cartridgeexchangemn.com/contact" });
  assert.equal(ok.status, 303);
  assert.equal(sent.length, 1);
});

test("errors on a normal form post redirect back with ?sent=0", async () => {
  const r = await submit(quoteFields({ phone: "" }));
  assert.equal(r.status, 303);
  assert.equal(r.location, "/quote-sheet?sent=0");
});

test("GET is not allowed; other paths go to assets", async () => {
  assert.equal((await submit(contactFields(), { method: "GET" })).status, 405);
  const r = await worker.fetch(new Request("https://cartridgeexchangemn.com/about-us"), env);
  assert.equal(await r.text(), "asset:/about-us");
});

test("email failure reports an error", async () => {
  emailFails = true;
  const r = await submit(contactFields(), { json: true });
  assert.equal(r.status, 502);
});

test("pages point both forms at /api/contact and keep every field", async () => {
  const pages = {
    "index.html": ["_form", "_return", "_back", "website_url", "name", "mail", "subject", "message", "op"],
    "contact.html": ["_form", "_return", "_back", "website_url", "name", "mail", "subject", "message", "op"],
    "quote-sheet.html": ["_form", "_return", "_back", "website_url", "contact", "company", "address", "city", "state", "zip",
      "phone", "fax", "email", "supplier", "learnus", "op",
      ...[1, 2, 3, 4, 5, 6].flatMap((i) => ["print" + i, "model" + i, "cartridge" + i, "option" + i])],
  };
  for (const [file, names] of Object.entries(pages)) {
    const html = await fs.readFile(new URL("../" + file, import.meta.url), "utf8");
    assert.ok(html.includes('action="/api/contact"'), file);
    assert.ok(!html.includes("forms.cartridgeexchangemn.com/send.php"), file);
    assert.ok(html.includes('data-sitekey="0x4AAAAAAF3nwn6YnOm37mYa"'), file);
    for (const n of names) assert.ok(html.includes('name="' + n + '"'), file + " " + n);
  }
});
