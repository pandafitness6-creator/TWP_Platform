<?php
// Fills the handbook's local website with demo content: an admin, prices, products, an article, a result, messages and
// settings. Called by site-fill.mjs with the temporary settings; it stops for any other database.
[, $site, $art, $login] = $argv;
chdir($site);
require $site.'/vendor/autoload.php';
$app = require $site.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
use App\Models as M;
use App\Services\Images\ImageProcessor;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

if (config('database.default') !== 'sqlite' || ! str_contains(DB::connection()->getDatabaseName(), 'twp-handbook-site')) {
    fwrite(STDERR, 'Not the handbook database.');
    exit(1);
}
$login = json_decode($login, true);
$images = app(ImageProcessor::class);
$file = fn (string $path) => new Illuminate\Http\UploadedFile($path, basename($path), null, null, true);
activity()->disableLogging();

M\Admin::query()->updateOrCreate(['email' => $login['email']], ['name' => $login['name'], 'password' => $login['password']]);

foreach ([
    'coach_notification_email' => $login['email'], 'contact_phone' => '+971 50 000 0000', 'contact_whatsapp' => '+971 50 000 0000',
    'contact_email' => 'hello@example.com', 'contact_address' => 'Dubai, United Arab Emirates', 'contact_opening_hours' => 'Mon to Sat: 9 am to 7 pm',
    'social_instagram' => 'https://www.instagram.com/yourname', 'announcement_bar' => "**1-ON-1 COACHING** with Coach Panda\n**STARTER, PRO AND ELITE** for 1, 3, 6 or 12 months",
    'portal_login_url' => 'https://portal.trainwithpanda.com', 'meeting_hours' => 'Mon–Sat, 9:00 AM – 7:00 PM Dubai time',
    'portal_password_reset_enabled' => '1', 'portal_summary_enabled' => '1', 'portal_summary_timezone' => 'Asia/Dubai', 'portal_summary_time' => '08:00',
    'portal_renewals_enabled' => '1', 'portal_refunds_enabled' => '1', 'portal_expiry_emails_enabled' => '1', 'portal_start_rule_enabled' => '1',
    'stat_2_number' => '', 'stat_3_number' => '',
] as $key => $value) {
    M\Setting::setValue($key, $value);
}

$prices = ['starter' => [49900, 134900, 249900, 449900], 'pro' => [79900, 215900, 399900, 719900], 'elite' => [129900, 350900, 649900, 1169900]];
$rate = ['AED' => 1, 'USD' => 0.2725, 'LKR' => 82];
foreach (config('packages.portal_slugs') as $tier => $slugs) {
    foreach (array_values($slugs) as $i => $slug) {
        $package = M\Package::query()->where('slug', $slug)->firstOrFail();
        foreach ($rate as $code => $r) {
            $amount = $code === 'AED' ? $prices[$tier][$i] : (int) (round($prices[$tier][$i] * $r / 100 / ($code === 'LKR' ? 100 : 1)) * 100 * ($code === 'LKR' ? 100 : 1));
            $package->prices()->updateOrCreate(['currency_code' => $code], ['amount' => $amount]);
        }
        $package->update(['is_published' => true]);
    }
}
M\CoachingTier::query()->update(['is_published' => true]);
foreach ([M\CoachingTier::class => 'tiers', M\Package::class => 'packages'] as $model => $dir) {
    foreach ($model::query()->whereNull('image')->get() as $row) {
        $row->forceFill(['image' => $images->store($file("$art/tier.jpg"), $dir, config("images.$dir.image")), 'image_card' => $images->store($file("$art/tier.jpg"), $dir, config("images.$dir.card"))])->save();
    }
}

foreach ([['Grocery guide', 'grocery-guide', 4900, 'product'], ['Home workouts', 'home-workouts', 7900, 'product2']] as $i => [$name, $slug, $aed, $pic]) {
    $path = $slug.'.pdf';
    Storage::disk(M\Product::FILE_DISK)->put($path, file_get_contents("$art/$slug.pdf"));
    $p = M\Product::query()->updateOrCreate(['slug' => $slug], ['name' => $name, 'type' => 'digital', 'short_description' => 'A short PDF to keep on your phone.', 'description' => 'A demo product for the handbook.', 'is_published' => true, 'is_featured' => $i === 0, 'sort_order' => $i + 1, 'file_path' => $path, 'file_name' => $path, 'file_size' => filesize("$art/$slug.pdf")]);
    foreach ($rate as $code => $r) {
        $p->prices()->updateOrCreate(['currency_code' => $code], ['amount' => (int) (round($aed * $r / 100) * 100)]);
    }
    if ($p->images()->count() === 0) {
        $c = config('images.products');
        $row = [];
        foreach (Schema::getColumnListing('product_images') as $col) {
            if ($col === 'path' || $col === 'image') { $row[$col] = $images->store($file("$art/$pic.jpg"), 'products', $c['image']); }
            if (str_contains($col, 'thumb')) { $row[$col] = $images->store($file("$art/$pic.jpg"), 'products', $c['thumb']); }
            if (str_contains($col, 'small')) { $row[$col] = $images->store($file("$art/$pic.jpg"), 'products', $c['small']); }
        }
        $p->images()->forceCreate($row + ['product_id' => $p->id]);
    }
}

$cat = M\BlogCategory::query()->firstOrCreate(['slug' => 'nutrition'], ['name' => 'Nutrition', 'sort_order' => 1]);
M\BlogCategory::query()->firstOrCreate(['slug' => 'training'], ['name' => 'Training', 'sort_order' => 2]);
$b = config('images.blog');
if (! M\BlogPost::query()->where('slug', 'protein-made-simple')->exists()) {
    $cover = $b['cover'] ?? ['fit', 1600, 900];
    M\BlogPost::query()->create(['blog_category_id' => $cat->id, 'title' => 'Protein made simple', 'slug' => 'protein-made-simple', 'excerpt' => 'How much you need and where to find it.', 'body' => '<p>Protein helps you keep muscle. Put a portion in every meal.</p>', 'tags' => ['protein'], 'is_published' => true, 'published_at' => now()->subDays(6),
        'cover_image' => $images->store($file("$art/blog.jpg"), 'blog', ['fit', 1600, 900]), 'cover_thumb' => $images->store($file("$art/blog.jpg"), 'blog', ['cover', 800, 500]), 'cover_small' => $images->store($file("$art/blog.jpg"), 'blog', ['cover', 160, 160])]);
}
if (M\Enquiry::query()->count() === 0) {
    foreach ([['Adam Cole', 'adam.cole@example.com', 'Which package is right for me?', 'I train at home with dumbbells. Is Starter enough, or should I take Pro?', 3, 'read'], ['Huda Karim', 'huda.karim@example.com', 'Training after a break', 'I have not trained for a year. Can I start with one month?', 1, 'new']] as [$n, $e, $s, $m, $d, $st]) {
        $x = M\Enquiry::query()->create(['name' => $n, 'email' => $e, 'phone' => '+971 50 000 0001', 'subject' => $s, 'message' => $m, 'timezone' => 'Asia/Dubai', 'status' => $st, 'ip_address' => '192.0.2.10', 'user_agent' => 'Demo', 'source_page' => '/contact']);
        $x->forceFill(['created_at' => now()->subDays($d)])->saveQuietly();
    }
}
M\HowItWorksStep::query()->update(['needs_review' => false]);
M\FaqItem::query()->update(['needs_review' => false]);
M\FaqItem::query()->orderBy('id')->first()?->update(['answer' => 'Within a few minutes of your payment. We email you a private link to choose your password.']);
foreach (M\Page::query()->get() as $page) {
    $col = array_key_exists('body', $page->getAttributes()) ? 'body' : 'content';
    $page->forceFill([$col => preg_replace('#<p>(?:<strong>)?\s*Draft:.*?</p>#is', '', (string) $page->{$col})])->saveQuietly();
}
echo 'Demo content is in.';
