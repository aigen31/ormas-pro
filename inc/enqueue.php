<?php
/**
 * Cache-busting version for a theme asset: file mtime, so every deploy that
 * touches the file produces a new URL and nginx/browser caches cannot serve
 * a stale stylesheet/script after a release (fixed _S_VERSION did exactly that).
 */
function ormas_pro_asset_version($relative_path)
{
    $file = get_template_directory() . $relative_path;
    return file_exists($file) ? filemtime($file) : _S_VERSION;
}

function ormas_pro_enqueue_assets()
{
    // Styles
    wp_enqueue_style('ormas-pro-style', get_template_directory_uri() . '/assets/css/main.css', array(), ormas_pro_asset_version('/assets/css/main.css'));

    // Карточки блога — только на шаблоне Blog.
    if (is_page_template('blog.php')) {
        wp_enqueue_style(
            'ormas-pro-blog-cards',
            get_template_directory_uri() . '/assets/css/blog-cards.css',
            array('ormas-pro-style'),
            ormas_pro_asset_version('/assets/css/blog-cards.css')
        );
    }

    // Шапка v8 (геометрия/иконки/лого) — общая для всех шаблонов, цвета не задаёт.
    wp_enqueue_style(
        'ormas-pro-header-v8',
        get_template_directory_uri() . '/assets/css/header-v8.css',
        array('ormas-pro-style'),
        ormas_pro_asset_version('/assets/css/header-v8.css')
    );

    // Палитра и компоненты главной по макету v8 — только на главной странице.
    if (is_front_page() || is_home()) {
        wp_enqueue_style(
            'ormas-pro-home-v8',
            get_template_directory_uri() . '/assets/css/home-v8.css',
            array('ormas-pro-style'),
            ormas_pro_asset_version('/assets/css/home-v8.css')
        );
    }

    // Scripts
    wp_enqueue_script('ormas-pro-script', get_template_directory_uri() . '/assets/js/scripts.js', array('jquery'), ormas_pro_asset_version('/assets/js/scripts.js'), true);
    wp_enqueue_script('ormas-pro-slick', get_template_directory_uri() . '/assets/js/slick.js', array('jquery'), ormas_pro_asset_version('/assets/js/slick.js'), true);
    wp_enqueue_script('ormas-pro-jquery-magnific-popup', get_template_directory_uri() . '/assets/js/jquery.magnific-popup.min.js', array('jquery'), ormas_pro_asset_version('/assets/js/jquery.magnific-popup.min.js'), true);
    wp_enqueue_script('ormas-pro-imask', get_template_directory_uri() . '/assets/js/imask.min.js', array(), ormas_pro_asset_version('/assets/js/imask.min.js'), true);

    // Cookie consent: баннер и активация аналитики/маркетинга только после согласия.
    wp_enqueue_style(
        'ormas-cookie-consent',
        get_template_directory_uri() . '/assets/css/cookie-consent.css',
        array('ormas-pro-style'),
        ormas_pro_asset_version('/assets/css/cookie-consent.css')
    );
    wp_enqueue_script(
        'ormas-cookie-consent',
        get_template_directory_uri() . '/assets/js/cookie-consent.js',
        array(),
        ormas_pro_asset_version('/assets/js/cookie-consent.js'),
        true
    );

    // Видеовизитка на странице специалиста.
    if (is_singular('team')) {
        wp_enqueue_style(
            'ormas-specialist-video',
            get_template_directory_uri() . '/assets/css/specialist-video.css',
            array('ormas-pro-style'),
            ormas_pro_asset_version('/assets/css/specialist-video.css')
        );
        wp_enqueue_script(
            'ormas-specialist-video',
            get_template_directory_uri() . '/assets/js/specialist-video.js',
            array(),
            ormas_pro_asset_version('/assets/js/specialist-video.js'),
            true
        );
    }

    $cookie_policy_url = function_exists('get_privacy_policy_url') ? get_privacy_policy_url() : '';
    if (! $cookie_policy_url) {
        $cookie_policy_url = home_url('/agreement/');
    }
    wp_localize_script('ormas-cookie-consent', 'ormasCookieConsent', [
        'version'     => '1.0',
        'cookieName'  => 'ormas_cookie_consent',
        'expiresDays' => 180,
        'policyUrl'   => $cookie_policy_url,
        'policyLabel' => 'Политика конфиденциальности',
    ]);

    // Dev-режим проверки форм (без капчи для администраторов).
    wp_localize_script('ormas-pro-script', 'ormasFormSettings', [
        'devMode' => function_exists('ormas_forms_dev_mode') ? (bool) ormas_forms_dev_mode() : false,
    ]);
}
add_action('wp_enqueue_scripts', 'ormas_pro_enqueue_assets');
