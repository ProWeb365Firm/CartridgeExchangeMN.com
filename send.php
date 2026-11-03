<?php
/**
 * Form handler for the static Cartridge Exchange site.
 * Handles the contact form (home page + /contact) and the quote sheet (/quote-sheet).
 * Replaces Drupal's contact/webform modules. Uses PHP mail().
 */

$to       = 'Karla@CartridgeExchangeMN.com';
$fromAddr = 'no-reply@cartridgeexchangemn.com';

// Pages a form may send the visitor back to (relative to this file).
$allowedReturns = ['./', 'contact', 'quote-sheet'];
$return = in_array($_POST['_return'] ?? '', $allowedReturns, true) ? $_POST['_return'] : './';
function back($return, $ok) { header('Location: ' . $return . '?sent=' . ($ok ? '1' : '0')); exit; }

if ($_SERVER['REQUEST_METHOD'] !== 'POST') { header('Location: ./'); exit; }

// Honeypot: real visitors never fill this hidden field.
if (!empty($_POST['website_url'])) back($return, true);

$form = ($_POST['_form'] ?? '') === 'quote' ? 'quote' : 'contact';
function clean_line($v) { return trim(str_replace(["\r", "\n", "%0a", "%0d"], ' ', (string)$v)); }

if ($form === 'contact') {
    $name    = clean_line($_POST['name'] ?? '');
    $email   = clean_line($_POST['mail'] ?? '');
    $subject = clean_line($_POST['subject'] ?? '');
    $message = trim((string)($_POST['message'] ?? ''));
    if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || $message === '') back($return, false);
    $mailSubject = 'Website contact: ' . ($subject !== '' ? $subject : 'New message');
    $body = "Name: {$name}\nEmail: {$email}\nSubject: {$subject}\n\nMessage:\n{$message}\n";
    $replyTo = "{$name} <{$email}>";
} else {
    $contact = clean_line($_POST['contact'] ?? '');
    $phone   = clean_line($_POST['phone'] ?? '');
    $email   = clean_line($_POST['email'] ?? '');
    if ($contact === '' || $phone === '') back($return, false);
    $skip = ['_form', '_return', 'website_url', 'op'];
    $body = "New quote sheet request\n\n";
    foreach ($_POST as $key => $value) {
        if (in_array($key, $skip, true)) continue;
        if (is_array($value)) $value = implode(', ', $value);
        $value = trim((string)$value);
        if ($value === '') continue;
        $body .= ucfirst(str_replace(['_', '-'], ' ', $key)) . ': ' . $value . "\n";
    }
    $mailSubject = 'Quote sheet request from ' . ($_POST['company'] ?? '' ? clean_line($_POST['company']) : $contact);
    $replyTo = filter_var($email, FILTER_VALIDATE_EMAIL) ? "{$contact} <{$email}>" : '';
}

$body .= "\n--\nSent from cartridgeexchangemn.com";
$headers  = "From: Cartridge Exchange Website <{$fromAddr}>\r\n";
if ($replyTo !== '') $headers .= "Reply-To: {$replyTo}\r\n";
$headers .= "Content-Type: text/plain; charset=UTF-8\r\n";

$ok = mail($to, $mailSubject, $body, $headers, '-f' . $fromAddr);
back($return, $ok);
