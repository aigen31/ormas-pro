<?php

/**
 * Functions which enhance the theme by hooking into WordPress
 *
 * @package ormas.pro
 */

/**
 * Adds custom classes to the array of body classes.
 *
 * @param array $classes Classes for the body element.
 * @return array
 */
function ormas_pro_body_classes($classes)
{
	// Adds a class of home to the front page and the posts page.
	if (is_front_page() || is_home()) {
		$classes[] = 'home';
	}

	// Dev-режим форм: капча скрыта, проверки отключены для администраторов.
	if (function_exists('ormas_forms_dev_mode') && ormas_forms_dev_mode()) {
		$classes[] = 'ormas-forms-dev';
	}

	// Adds a class of hfeed to non-singular pages.
	if (! is_singular()) {
		$classes[] = 'hfeed';
	}

	// Adds a class of no-sidebar when there is no sidebar present.
	if (! is_active_sidebar('sidebar-1')) {
		$classes[] = 'no-sidebar';
	}

	return $classes;
}
add_filter('body_class', 'ormas_pro_body_classes');

/**
 * Add a pingback url auto-discovery header for single posts, pages, or attachments.
 */
function ormas_pro_pingback_header()
{
	if (is_singular() && pings_open()) {
		printf('<link rel="pingback" href="%s">', esc_url(get_bloginfo('pingback_url')));
	}
}
add_action('wp_head', 'ormas_pro_pingback_header');

/**
 * Get post by slug
 */
function get_service_page_by_slug($slug)
{
	$posts = get_posts([
		'name'        => $slug,
		'post_type'   => 'service_pages',
		'post_status' => 'publish',
		'numberposts' => 1
	]);

	return $posts ? $posts[0] : null;
}

/**
 * Check if the current post is a 'service_page' with the given slug
 *
 * @param string $target The slug or id to check against.
 * @return bool True if the current post matches, false otherwise.
 */
function is_service_page($target)
{
	if (is_singular('service_pages')) {
		global $post;
		return $post->post_name === $target || $post->ID === $target;
	}

	return false;
}

/**
 * Include array of parts
 * @param array $parts Array of parts to include
 * @param string $path Path to the parts
 */
function require_parts($parts, $path)
{
	foreach ($parts as $part) {
		require get_template_directory() . "/{$path}/{$part}.php";
	}
}

/**
 * Get the title of the current page
 * @return string The title of the current page
 */
function the_page_title()
{
	if (is_category() || is_tag() || is_author() || is_date() || is_archive()) {
		echo get_the_archive_title();
	} elseif (is_home()) {
		$page_for_posts = get_option('page_for_posts');
		echo get_the_title($page_for_posts) ?? '';
	} elseif (is_page() || is_single()) {
		echo get_the_title();
	} else {
		echo 'Заголовок';
	}
}

/**
 * Build a Rutube embed URL from a public Rutube video link.
 *
 * Accepts links like:
 * - https://rutube.ru/video/<id>/
 * - https://rutube.ru/play/embed/<id>/
 * - https://rutube.ru/embed/<id>/
 * - https://rutube.ru/shorts/<id>/
 *
 * @param string $url Rutube page URL.
 * @return string Embed URL or empty string when the link is not a Rutube video.
 */
function ormas_get_rutube_embed_url($url)
{
	$url = trim((string) $url);
	if ($url === '') {
		return '';
	}

	$parts = wp_parse_url($url);
	if (empty($parts['host'])) {
		return '';
	}

	$host = strtolower($parts['host']);
	$allowed_hosts = ['rutube.ru', 'www.rutube.ru', 'm.rutube.ru'];
	if (! in_array($host, $allowed_hosts, true)) {
		return '';
	}

	$path = isset($parts['path']) ? trim($parts['path'], '/') : '';
	$segments = array_values(array_filter(explode('/', $path), 'strlen'));
	if (empty($segments)) {
		return '';
	}

	$id = '';
	if ($segments[0] === 'play' && isset($segments[1], $segments[2]) && $segments[1] === 'embed') {
		$id = $segments[2];
	} elseif ($segments[0] === 'video' && isset($segments[1], $segments[2]) && $segments[1] === 'private') {
		$id = $segments[2];
	} elseif (in_array($segments[0], ['video', 'embed', 'shorts'], true) && isset($segments[1])) {
		$id = $segments[1];
	}

	if (! preg_match('/^[A-Za-z0-9_-]{8,64}$/', $id)) {
		return '';
	}

	$embed = 'https://rutube.ru/play/embed/' . $id;

	// Private Rutube links carry an access token in the "p" query parameter.
	if (! empty($parts['query'])) {
		parse_str($parts['query'], $query);
		if (! empty($query['p']) && is_string($query['p'])) {
			$embed .= '?p=' . rawurlencode($query['p']);
		}
	}

	return $embed;
}
