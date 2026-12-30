Cartridge Exchange - static HTML version
========================================

Upload the CONTENTS of this folder (including the hidden .htaccess file) to the web root of
cartridgeexchangemn.com, or to any subfolder for a staging preview. All links are relative.

URLs are unchanged. The .htaccess file maps each clean URL to its .html file:
  /                                        -> index.html
  /about-us                                -> about-us.html
  /contact                                 -> contact.html
  /content/customer-reviews                -> content/customer-reviews.html
  /faq                                     -> faq.html
  /our-products                            -> our-products.html
  /quote-sheet                             -> quote-sheet.html
  /what-are-oem-and-compatible-cartridges  -> what-are-oem-and-compatible-cartridges.html
This needs an Apache or LiteSpeed server with .htaccess (mod_rewrite) enabled.

Forms
-----
The site is static HTML on Cloudflare Workers (GitHub Actions deploys main). It cannot run PHP.
The contact form (home page and /contact) and the quote sheet (/quote-sheet) post to this site's own
Worker at /api/contact (worker/index.js). /api/quote accepts the quote sheet too.
- The Worker checks the Origin, the hidden honeypot field website_url and the Cloudflare Turnstile
  token (Worker secret TURNSTILE_SECRET), then emails the lead with Cloudflare Email Sending.
- Leads are sent from "CartridgeExchangeMN Website <leads@cartridgeexchangemn.com>" to LEAD_TO
  (wrangler.jsonc: Karla@CartridgeExchangeMN.com). Reply-to is the visitor's email address.
- Subjects: "New contact form message from cartridgeexchangemn.com - <name> - <subject>" and
  "New quote sheet request from cartridgeexchangemn.com - <contact> (<company>)".
- Every field of both forms is listed in the email under its page label. The extra hidden copies the
  page script adds (email/message on the contact form, name/message on the quote sheet) are skipped.
- A normal form post is sent back to the page with ?sent=1 (success) or ?sent=0 (error), as before.
- Leads are sent by email only; they are no longer saved in the node2 leads database.
- Tests: node --test tests/contact.test.mjs

Notes
-----
- The "Current Promotion" link on the home page already returns "Page not found" on the live
  site, so it does the same here.
- Drupal and Cloudflare-only scripts were removed; the email address is written out as text.

Noindex (staging)
-----------------
Every page has <meta name="robots" content="noindex, nofollow" /> and .htaccess sends an
X-Robots-Tag: noindex, nofollow header, so search engines will not index this copy.
BEFORE GOING LIVE on the real domain: remove that meta line from each page and delete the
"BEGIN noindex ... END noindex" block from .htaccess, or the site will drop out of Google.
