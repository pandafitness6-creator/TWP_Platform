<?php
// Router of the handbook's local website: uploads come from the temporary storage folder, everything else from the site.
$public = $_SERVER['DOCUMENT_ROOT'];
$path = urldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?? '');
if (str_starts_with($path, '/storage/')) {
    $root = realpath(getenv('LARAVEL_STORAGE_PATH').'/app/public');
    $file = $root ? realpath($root.substr($path, 8)) : false;
    if ($file && str_starts_with($file, $root) && is_file($file)) {
        header('Content-Type: '.(mime_content_type($file) ?: 'application/octet-stream'));
        readfile($file);

        return true;
    }
    http_response_code(404);

    return true;
}
if ($path !== '/' && is_file($public.$path)) {
    return false;
}
$_SERVER['SCRIPT_FILENAME'] = $public.'/index.php';
$_SERVER['SCRIPT_NAME'] = '/index.php';
chdir($public);
require $public.'/index.php';
