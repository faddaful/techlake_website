<?php
/**
 * Site configuration served as JavaScript.
 *
 * Reads values from .env on the server and prints them as JavaScript constants,
 * so nothing is hardcoded in HTML or committed to git.
 *
 * Loaded in HTML as: <script src="js/config.php"></script>
 */

header('Content-Type: application/javascript; charset=utf-8');
header('Cache-Control: no-store, must-revalidate');
header('X-Robots-Tag: noindex');
header('X-Content-Type-Options: nosniff');

// Load .env from the project root (one level up from this js/ directory)
$env_loader = __DIR__ . '/../env-loader.php';
if (file_exists($env_loader)) {
    require_once $env_loader;
    load_env();
}

// Values come only from .env. A missing one prints as an empty string, and the
// front end treats empty as "not configured" (the form shows its failure message).
$names = ['TECHLAKE_FORM_KEY', 'CRIBFIN_FORM_KEY', 'CRIBFIN_WHATSAPP', 'CONTACT_EMAIL', 'CRIBFIN_EMAIL'];
$config = [];
foreach ($names as $name) {
    $value = getenv($name);
    $config[$name] = $value === false ? '' : $value;
}

// not a secret: tells contact.ts whether Web3Forms Pro checks the Turnstile token.
// anything other than "true" in .env (missing, empty, typo) keeps the free-plan behaviour
$via = getenv('TURNSTILE_VIA_WEB3FORMS');
printf("const TURNSTILE_VIA_WEB3FORMS = %s;\n", strtolower(trim((string) $via)) === 'true' ? 'true' : 'false');

// Output each value as a top-level const.
// json_encode escapes quotes and slashes so a value cannot break out of the string;
// the flag stops bad UTF-8 in .env turning into `const X = ;` and killing the file
foreach ($config as $name => $value) {
    printf("const %s = %s;\n", $name, json_encode((string) $value, JSON_INVALID_UTF8_SUBSTITUTE));
}
?>
