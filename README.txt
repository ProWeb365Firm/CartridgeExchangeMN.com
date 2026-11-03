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
The contact form (home page and /contact) and the quote sheet now post to send.php (needs PHP).
Both email Karla@CartridgeExchangeMN.com; change $to in send.php to use another address.
The image CAPTCHA only worked inside Drupal, so a hidden honeypot field replaces it.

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
