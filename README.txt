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
The contact form (home page and /contact) and the quote sheet (/quote-sheet) post to the ProWeb365
lead handler at https://forms.cartridgeexchangemn.com/send.php (Enhance server node2).
- Leads are saved and emailed by the handler; report: /leads (redirects to forms.cartridgeexchangemn.com/leads/).
- Spam protection: Cloudflare Turnstile (site key in each form) + hidden honeypot field website_url.
- The page script (id="ce-form-js") copies the existing fields into the ones the handler reads:
  contact form: mail -> email, subject + message -> message; quote sheet: contact -> name,
  every filled field -> message as "Label: value". Visible fields are unchanged.
- Recipient address and SMTP settings live only in private/config.php on the server.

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
