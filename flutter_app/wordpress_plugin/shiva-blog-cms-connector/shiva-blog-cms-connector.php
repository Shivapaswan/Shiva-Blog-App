<?php
/**
 * Plugin Name: Shiva Blog CMS Connector
 * Plugin URI: https://www.shivapaswan.com.np
 * Description: Secure WordPress REST API connector for the Shiva Blog CMS & Mobile App. Keeps XML-RPC & pingbacks disabled, enforces WordPress & Content Writer Manager (CWM) roles, registers new users as Subscribers, serializes native Block Editor (Gutenberg) blocks with automatic Media Library attachment ID resolution, integrates Rank Math SEO metadata, supports revision conflict detection, validates image & profile avatar uploads, enables profile editing, supports logged-in article comments, enforces optional Email/Authenticator 2FA on website & app logins, syncs active sessions & login history with Content Writer Manager & Profile UI, and dispatches authenticated FCM webhooks.
 * Version: 2.11.0
 * Author: Shiva Paswan Engineering
 * Requires at least: 6.2
 * Requires PHP: 8.0
 * License: GPLv2 or later
 */

if (!defined('ABSPATH')) {
    exit;
}

class Shiva_Blog_CMS_Connector {
    const NAMESPACE_V1 = 'shiva-cms/v1';
    const VERSION = '2.11.0';
    const ALLOWED_FIREBASE_PROJECTS = ['hale-badge-g6t0w', 'studied-module-qlhpf'];
    const ALLOWED_GOOGLE_CLIENT_IDS = [
        '676833676246-96jcd8a1fnvjgmlkhovrp4a23ij5r184.apps.googleusercontent.com',
        '1039363944296-6lhrldj2al0vpn3kpep2ki9ug72ujepv.apps.googleusercontent.com',
    ];

    private static bool $restoring_preserved_role = false;
    private static bool $bypass_wp_login_2fa = false;
    private static ?string $current_sid = null;

    public static function init(): void {
        // 1. Security: Permanently keep XML-RPC disabled & strip X-Pingback header
        add_filter('xmlrpc_enabled', '__return_false');
        add_filter('xmlrpc_methods', static function (): array {
            return [];
        });
        add_filter('wp_headers', static function (array $headers): array {
            unset($headers['X-Pingback']);
            return $headers;
        });

        // 2. Ensure CWM roles (if missing), preserve custom CWM roles, post status & Rank Math / editorial meta
        add_action('init', [__CLASS__, 'register_cwm_roles_if_missing'], 5);
        add_action('init', [__CLASS__, 'register_status_and_meta'], 10);
        add_action('init', [__CLASS__, 'preserve_cwm_roles_on_init'], 99);
        add_action('set_user_role', [__CLASS__, 'track_explicit_role_change'], 10, 3);

        // 3. Stateless HMAC REST bearer auth for normal WordPress username/password & Google logins
        add_filter('determine_current_user', [__CLASS__, 'authenticate_scms_bearer'], 20);

        // 4. Brute-force & REST authentication rate-limiting guard
        add_filter('rest_authentication_errors', [__CLASS__, 'guard_rest_auth_rate_limit']);

        // 5. Custom REST API routes (/wp-json/shiva-cms/v1/*)
        add_action('rest_api_init', [__CLASS__, 'register_routes']);

        // 6. Upload security validation across standard WP & custom endpoints
        add_filter('wp_handle_upload_prefilter', [__CLASS__, 'validate_upload_security']);

        // 7. Lightweight WP Admin status page (Settings -> Shiva Blog CMS)
        add_action('admin_menu', [__CLASS__, 'register_admin_status_page']);

        // 8. Shortcodes ([shiva_writer_apply], [shiva_account_security]) & WP Admin user profile Security/CWM panel
        add_shortcode('shiva_writer_apply', [__CLASS__, 'render_writer_apply_shortcode']);
        add_shortcode('shiva_account_security', [__CLASS__, 'render_account_security_shortcode']);
        add_action('show_user_profile', [__CLASS__, 'render_user_profile_cwm_fields']);
        add_action('edit_user_profile', [__CLASS__, 'render_user_profile_cwm_fields']);
        add_action('wp_ajax_shiva_profile_security', [__CLASS__, 'ajax_profile_security']);

        // 9. Custom uploaded profile avatar URL support sitewide (including comments & REST responses)
        add_filter('get_avatar_url', [__CLASS__, 'filter_custom_avatar_url'], 10, 3);

        // 10. Enhance CWM WP Admin User Details modal with active app & browser sessions + termination controls
        add_action('wp_ajax_cwm_get_user_details', [__CLASS__, 'render_enhanced_cwm_user_details'], 5);
        add_action('wp_ajax_shiva_cwm_session_action', [__CLASS__, 'ajax_cwm_session_action']);

        // 11. Website login/logout tracking + optional Email/Authenticator 2FA enforcement on wp-login.php
        add_action('wp_login', [__CLASS__, 'track_wp_web_login'], 20, 2);
        add_action('wp_logout', [__CLASS__, 'track_wp_web_logout'], 20, 1);
        add_action('login_init', [__CLASS__, 'handle_wp_login_2fa_submission']);
        add_filter('authenticate', [__CLASS__, 'enforce_wp_login_2fa'], 999, 3);
    }

    public static function register_cwm_roles_if_missing(): void {
        if (!get_role('content_writer')) {
            add_role('content_writer', 'Content Writer', [
                'read'         => true,
                'edit_posts'   => true,
                'delete_posts' => true,
                'upload_files' => true,
            ]);
        }
        if (!get_role('content_writer_manager')) {
            add_role('content_writer_manager', 'Content Writer Manager', [
                'read'                    => true,
                'edit_posts'              => true,
                'edit_others_posts'       => true,
                'edit_published_posts'    => true,
                'publish_posts'           => true,
                'publish_others_posts'    => true,
                'delete_posts'            => true,
                'delete_others_posts'     => true,
                'delete_published_posts'  => true,
                'upload_files'            => true,
                'manage_categories'       => true,
                'list_users'              => true,
                'edit_users'              => true,
                'promote_users'           => true,
                'cwm_manage_writers'      => true,
                'manage_content_writers'  => true,
            ]);
        }
    }

    /**
     * Track explicit WP Admin / CWM role updates outside init so CWM v2.9's check_writer_status()
     * cannot silently downgrade content_writer_manager or content_writer back to 'author'.
     */
    public static function track_explicit_role_change(int $user_id, string $role, array $old_roles): void {
        if (self::$restoring_preserved_role || doing_action('init')) {
            return;
        }
        if (in_array($role, ['content_writer_manager', 'content_writer'], true)) {
            update_user_meta($user_id, '_shiva_preserve_cwm_role', $role);
        } else {
            delete_user_meta($user_id, '_shiva_preserve_cwm_role');
            // Prevent CWM v2.9's check_writer_status() from silently re-promoting downgraded Subscribers/Contributors back to 'author'
            if (in_array($role, ['subscriber', 'contributor'], true) && get_user_meta($user_id, 'cwm_writer_status', true) === 'approved') {
                update_user_meta($user_id, 'cwm_writer_status', 'removed');
            }
        }
    }

    public static function preserve_cwm_roles_on_init(): void {
        if (!is_user_logged_in()) {
            return;
        }
        $user_id = get_current_user_id();
        if (self::is_suspended($user_id)) {
            return;
        }
        $user = wp_get_current_user();
        $roles = (array) $user->roles;
        $writer_status = (string) get_user_meta($user_id, 'cwm_writer_status', true);

        // Mirror CWM v2.9 demotion rule if writer status is removed/rejected across custom CWM roles too
        if (($writer_status === 'removed' || $writer_status === 'rejected') && !user_can($user, 'manage_options')) {
            delete_user_meta($user_id, '_shiva_preserve_cwm_role');
            if (in_array('content_writer', $roles, true)) {
                self::$restoring_preserved_role = true;
                $user->set_role('subscriber');
                self::$restoring_preserved_role = false;
            }
            return;
        }

        $preserved = (string) get_user_meta($user_id, '_shiva_preserve_cwm_role', true);
        if (!in_array($preserved, ['content_writer_manager', 'content_writer'], true)) {
            return;
        }
        if (in_array('author', $roles, true) && !in_array($preserved, $roles, true) && get_role($preserved)) {
            self::$restoring_preserved_role = true;
            $user->set_role($preserved);
            self::$restoring_preserved_role = false;
        }
    }

    public static function register_status_and_meta(): void {
        register_post_status('rejected', [
            'label'                     => _x('Rejected', 'post status'),
            'public'                    => false,
            'internal'                  => true,
            'private'                   => false,
            'protected'                 => true,
            'exclude_from_search'       => true,
            'show_in_admin_all_list'    => true,
            'show_in_admin_status_list' => true,
            /* translators: %s: count */
            'label_count'               => _n_noop('Rejected <span class="count">(%s)</span>', 'Rejected <span class="count">(%s)</span>'),
        ]);

        $seo_and_editorial_keys = [
            'rank_math_title',
            'rank_math_description',
            'rank_math_focus_keyword',
            'rank_math_canonical_url',
            'rank_math_facebook_title',
            'rank_math_facebook_description',
            'rank_math_facebook_image',
            '_shiva_rejection_reason',
            '_shiva_cms_rejection_reason',
            '_shiva_editorial_comments',
            '_shiva_submission_history',
            '_shiva_reviewed_by',
            '_shiva_reviewed_at',
            '_shiva_article_revision',
        ];

        foreach ($seo_and_editorial_keys as $meta_key) {
            register_post_meta('post', $meta_key, [
                'type'              => 'string',
                'single'            => true,
                'show_in_rest'      => true,
                'sanitize_callback' => static function ($val): string {
                    return sanitize_textarea_field((string) $val);
                },
                'auth_callback'     => static function ($allowed, $key, $post_id): bool {
                    return current_user_can('edit_post', (int) $post_id);
                },
            ]);
        }
    }

    public static function guard_rest_auth_rate_limit($result) {
        if (is_wp_error($result)) {
            if ($result->get_error_code() === 'cwm_account_suspended') {
                return $result;
            }
            $ip_hash = substr(hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown')), 0, 16);
            $fail_key = 'shiva_cms_auth_fail_' . $ip_hash;
            $fails = (int) get_transient($fail_key);
            if ($fails >= 10) {
                return new WP_Error(
                    'shiva_rate_limited',
                    'Too many failed authentication attempts. Try again in 15 minutes.',
                    ['status' => 429]
                );
            }
            set_transient($fail_key, $fails + 1, 15 * MINUTE_IN_SECONDS);
            return $result;
        }
        if (is_user_logged_in() && self::is_suspended(get_current_user_id())) {
            return new WP_Error(
                'cwm_account_suspended',
                'This account is suspended under Content Writer Manager rules.',
                ['status' => 403]
            );
        }
        return $result;
    }

    private static function get_hmac_secret(): string {
        $secret = (string) get_option('shiva_cms_hmac_secret', '');
        if (strlen($secret) < 32) {
            $secret = wp_generate_password(64, true, true);
            update_option('shiva_cms_hmac_secret', $secret, false);
        }
        return $secret;
    }

    private static function b64url_encode(string $data): string {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private static function b64url_decode(string $data): string|false {
        $pad = strlen($data) % 4;
        if ($pad > 0) {
            $data .= str_repeat('=', 4 - $pad);
        }
        return base64_decode(strtr($data, '-_', '+/'), true);
    }

    private static function parse_device_info(?WP_REST_Request $req = null): array {
        $req_name = $req ? sanitize_text_field((string) $req->get_header('x-device-name')) : '';
        $req_platform = $req ? sanitize_key((string) $req->get_header('x-device-platform')) : '';
        if ($req_name === '' && !empty($_SERVER['HTTP_X_DEVICE_NAME'])) {
            $req_name = sanitize_text_field((string) $_SERVER['HTTP_X_DEVICE_NAME']);
        }
        if ($req_platform === '' && !empty($_SERVER['HTTP_X_DEVICE_PLATFORM'])) {
            $req_platform = sanitize_key((string) $_SERVER['HTTP_X_DEVICE_PLATFORM']);
        }
        $ua = sanitize_text_field((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));

        $platform = in_array($req_platform, ['android', 'ios', 'web', 'desktop'], true) ? $req_platform : '';
        if ($platform === '') {
            if (stripos($ua, 'Android') !== false) {
                $platform = 'android';
            } elseif (stripos($ua, 'iPhone') !== false || stripos($ua, 'iPad') !== false || stripos($ua, 'iOS') !== false) {
                $platform = 'ios';
            } elseif (stripos($ua, 'Mozilla') !== false || stripos($ua, 'Chrome') !== false || stripos($ua, 'Safari') !== false || stripos($ua, 'Firefox') !== false) {
                $platform = 'web';
            } else {
                $platform = 'unknown';
            }
        }

        $device_name = substr(trim($req_name), 0, 80);
        if ($device_name === '') {
            $browser = 'App Client';
            if (stripos($ua, 'Edg/') !== false) $browser = 'Edge';
            elseif (stripos($ua, 'Chrome/') !== false) $browser = 'Chrome';
            elseif (stripos($ua, 'Firefox/') !== false) $browser = 'Firefox';
            elseif (stripos($ua, 'Safari/') !== false && stripos($ua, 'Chrome/') === false) $browser = 'Safari';
            elseif (stripos($ua, 'Dart/') !== false || stripos($ua, 'Flutter') !== false) $browser = 'Mobile App';

            $os = ucfirst($platform);
            if (stripos($ua, 'Android') !== false) $os = 'Android';
            elseif (stripos($ua, 'iPhone') !== false) $os = 'iPhone';
            elseif (stripos($ua, 'iPad') !== false) $os = 'iPad';
            elseif (stripos($ua, 'Windows') !== false) $os = 'Windows';
            elseif (stripos($ua, 'Mac OS') !== false) $os = 'macOS';
            elseif (stripos($ua, 'Linux') !== false) $os = 'Linux';
            $device_name = "{$browser} on {$os}";
        }

        $raw_ip = trim((string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ($_SERVER['REMOTE_ADDR'] ?? '')));
        if (str_contains($raw_ip, ',')) {
            $raw_ip = trim(explode(',', $raw_ip)[0]);
        }
        $ip_masked = 'Unknown';
        if (filter_var($raw_ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            $octets = explode('.', $raw_ip);
            $ip_masked = "{$octets[0]}.{$octets[1]}.{$octets[2]}.*";
        } elseif (filter_var($raw_ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            $ip_masked = substr($raw_ip, 0, 14) . '::*';
        }

        return [
            'deviceName' => $device_name,
            'platform'   => $platform,
            'ipMasked'   => $ip_masked,
        ];
    }

    private static function get_active_sessions_map(int $user_id): array {
        if ($user_id <= 0) {
            return [];
        }
        $raw = get_user_meta($user_id, 'shiva_cms_active_sessions', true);
        if (!is_array($raw)) {
            return [];
        }
        $now = time();
        $clean = [];
        $wp_manager = class_exists('WP_Session_Tokens') ? WP_Session_Tokens::get_instance($user_id) : null;
        $wp_tokens_all = $wp_manager ? $wp_manager->get_all() : [];
        foreach ($raw as $sid => $entry) {
            if (!is_string($sid) || !is_array($entry)) {
                continue;
            }
            $exp = (int) ($entry['expiresAtEpoch'] ?? ($now + 7 * DAY_IN_SECONDS));
            if ($exp < $now) {
                continue;
            }
            // If WP Admin force-logged-out this user via CWM (WP_Session_Tokens::destroy_all), invalidate synced app sessions
            if ($wp_manager && !empty($entry['wpSynced'])) {
                $wp_tok = (string) ($entry['wpSessionToken'] ?? '');
                if ($wp_tok !== '' && !$wp_manager->verify($wp_tok)) {
                    continue;
                }
                if ($wp_tok === '' && empty($wp_tokens_all)) {
                    continue;
                }
            }
            $clean[$sid] = $entry;
        }
        if (count($clean) > 20) {
            uasort($clean, static fn(array $a, array $b): int => ((int) ($b['lastActiveEpoch'] ?? 0)) <=> ((int) ($a['lastActiveEpoch'] ?? 0)));
            $clean = array_slice($clean, 0, 20, true);
        }
        if (count($clean) !== count($raw)) {
            update_user_meta($user_id, 'shiva_cms_active_sessions', $clean);
        }
        return $clean;
    }

    private static function mask_ip_value(string $raw_ip): string {
        $raw_ip = trim($raw_ip);
        if (filter_var($raw_ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            $octets = explode('.', $raw_ip);
            return "{$octets[0]}.{$octets[1]}.{$octets[2]}.*";
        }
        if (filter_var($raw_ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            return substr($raw_ip, 0, 14) . '::*';
        }
        return 'Unknown';
    }

    private static function sync_cwm_login_metadata(
        int $user_id,
        array $device_info,
        bool $is_new_login = false,
        string $source = 'app',
        string $auth_method = 'email_password'
    ): void {
        if ($user_id <= 0) {
            return;
        }
        $now = time();
        $iso = gmdate('c', $now);
        update_user_meta($user_id, 'cwm_last_activity', $now);
        update_user_meta($user_id, '_shiva_last_active_at', $iso);
        delete_user_meta($user_id, '_shiva_logged_out_at');

        if (!$is_new_login) {
            return;
        }

        update_user_meta($user_id, 'cwm_last_login', $now);
        update_user_meta($user_id, '_shiva_last_login_at', $iso);

        $raw_ip = trim((string) ($_SERVER['HTTP_CF_CONNECTING_IP'] ?? ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'))));
        if (str_contains($raw_ip, ',')) {
            $raw_ip = trim(explode(',', $raw_ip)[0]);
        }
        $ip = filter_var($raw_ip, FILTER_VALIDATE_IP) ? $raw_ip : '0.0.0.0';
        $ua = sanitize_text_field((string) ($_SERVER['HTTP_USER_AGENT'] ?? ($device_info['deviceName'] ?? 'Shiva Blog App')));
        $device_label = (string) ($device_info['deviceName'] ?? ($source === 'web' ? 'Web Browser' : 'Shiva Blog App'));
        $platform = (string) ($device_info['platform'] ?? ($source === 'web' ? 'web' : 'app'));
        $device_hash = md5($device_label . '|' . $platform . '|' . $ip);

        $known_devices = get_user_meta($user_id, 'cwm_known_devices', true);
        if (!is_array($known_devices)) {
            $known_devices = [];
        }
        $is_new_device = !isset($known_devices[$device_hash]);
        $known_devices[$device_hash] = [
            'ip'          => $ip,
            'user_agent'  => $ua,
            'device'      => $device_label,
            'platform'    => $platform,
            'source'      => $source === 'web' ? 'web_browser' : 'mobile_app',
            'first_seen'  => $known_devices[$device_hash]['first_seen'] ?? current_time('mysql'),
            'last_seen'   => current_time('mysql'),
            'login_count' => isset($known_devices[$device_hash]['login_count'])
                ? ((int) $known_devices[$device_hash]['login_count']) + 1
                : 1,
        ];
        if (count($known_devices) > 20) {
            uasort($known_devices, static fn($a, $b): int => strtotime((string) ($b['last_seen'] ?? '')) <=> strtotime((string) ($a['last_seen'] ?? '')));
            $known_devices = array_slice($known_devices, 0, 20, true);
        }
        update_user_meta($user_id, 'cwm_known_devices', $known_devices);

        $history = get_user_meta($user_id, 'cwm_login_history', true);
        if (!is_array($history)) {
            $history = [];
        }
        array_unshift($history, [
            'time'        => current_time('mysql'),
            'timestamp'   => $iso,
            'ip'          => $ip,
            'ip_masked'   => self::mask_ip_value($ip),
            'user_agent'  => $ua,
            'device'      => $device_label,
            'platform'    => $platform,
            'new_device'  => $is_new_device,
            'status'      => 'success',
            'source'      => $source === 'web' ? 'web' : 'app',
            'auth_method' => $auth_method,
        ]);
        update_user_meta($user_id, 'cwm_login_history', array_slice($history, 0, 30));
    }

    public static function track_wp_web_login(string $user_login, WP_User $user): void {
        if ($user->ID <= 0 || self::$current_sid !== null) {
            return;
        }
        $info = self::parse_device_info(null);
        if (($info['platform'] ?? 'unknown') === 'unknown') {
            $info['platform'] = 'web';
        }
        self::sync_cwm_login_metadata($user->ID, $info, true, 'web', 'web_browser');
    }

    public static function track_wp_web_logout(int $user_id = 0): void {
        if ($user_id <= 0) {
            return;
        }
        self::finalize_logout_status_if_empty($user_id);
    }

    private static function get_current_wp_session_sid(int $user_id): ?string {
        if ($user_id <= 0 || !function_exists('wp_parse_auth_cookie')) {
            return null;
        }
        $cookie = wp_parse_auth_cookie('', 'logged_in');
        if (!is_array($cookie) || empty($cookie['token'])) {
            $cookie = wp_parse_auth_cookie('');
        }
        if (!is_array($cookie) || empty($cookie['token'])) {
            return null;
        }
        $tok = (string) $cookie['token'];
        $verifier = function_exists('hash') ? hash('sha256', $tok) : sha1($tok);
        return 'wp_' . substr($verifier, 0, 16);
    }

    private static function record_user_session(int $user_id, string $sid, string $auth_method, ?WP_REST_Request $req = null, bool $is_new_login = false): void {
        if ($user_id <= 0 || $sid === '') {
            return;
        }
        $info = self::parse_device_info($req);
        $now = time();
        $iso = gmdate('c', $now);
        $sessions = self::get_active_sessions_map($user_id);
        $existing = $sessions[$sid] ?? null;

        $wp_token = is_array($existing) ? (string) ($existing['wpSessionToken'] ?? '') : '';
        $wp_synced = is_array($existing) && !empty($existing['wpSynced']);
        if (($is_new_login || $wp_token === '') && class_exists('WP_Session_Tokens')) {
            $wp_manager = WP_Session_Tokens::get_instance($user_id);
            $created_tok = $wp_manager->create($now + (7 * DAY_IN_SECONDS));
            if (is_string($created_tok) && $created_tok !== '') {
                $wp_token = $created_tok;
                $wp_synced = true;
            }
        }

        $sessions[$sid] = [
            'sid'             => $sid,
            'deviceName'      => $info['deviceName'],
            'platform'        => $info['platform'],
            'authMethod'      => $auth_method,
            'ipMasked'        => $info['ipMasked'],
            'createdAt'       => is_array($existing) && !empty($existing['createdAt']) ? $existing['createdAt'] : $iso,
            'lastActiveAt'    => $iso,
            'lastActiveEpoch' => $now,
            'expiresAtEpoch'  => $now + (7 * DAY_IN_SECONDS),
            'wpSessionToken'  => $wp_token,
            'wpSynced'        => $wp_synced,
        ];

        if (count($sessions) > 20) {
            uasort($sessions, static fn(array $a, array $b): int => ((int) ($b['lastActiveEpoch'] ?? 0)) <=> ((int) ($a['lastActiveEpoch'] ?? 0)));
            $sessions = array_slice($sessions, 0, 20, true);
        }
        update_user_meta($user_id, 'shiva_cms_active_sessions', $sessions);
        self::sync_cwm_login_metadata($user_id, $info, $is_new_login, 'app', $auth_method);
    }

    private static function is_session_active(int $user_id, string $sid): bool {
        $sessions = self::get_active_sessions_map($user_id);
        return isset($sessions[$sid]);
    }

    private static function touch_session_activity(int $user_id, string $sid): void {
        $sessions = self::get_active_sessions_map($user_id);
        if (!isset($sessions[$sid])) {
            return;
        }
        $now = time();
        $last = (int) ($sessions[$sid]['lastActiveEpoch'] ?? 0);
        if (($now - $last) >= 60) {
            $iso = gmdate('c', $now);
            $sessions[$sid]['lastActiveAt'] = $iso;
            $sessions[$sid]['lastActiveEpoch'] = $now;
            update_user_meta($user_id, 'shiva_cms_active_sessions', $sessions);
            update_user_meta($user_id, 'cwm_last_activity', $now);
            update_user_meta($user_id, '_shiva_last_active_at', $iso);
        }
    }

    private static function finalize_logout_status_if_empty(int $user_id): void {
        $remaining_app = self::get_active_sessions_map($user_id);
        $remaining_wp = class_exists('WP_Session_Tokens') ? WP_Session_Tokens::get_instance($user_id)->get_all() : [];
        if (empty($remaining_app) && empty($remaining_wp)) {
            $now = time();
            update_user_meta($user_id, '_shiva_logged_out_at', $now);
            // Set cwm_last_activity older than CWM's 15-minute online window while preserving _shiva_last_active_at
            $last_act = (int) get_user_meta($user_id, 'cwm_last_activity', true);
            if ($last_act > 0 && ($now - $last_act) < (16 * 60)) {
                update_user_meta($user_id, 'cwm_last_activity', $now - (16 * 60));
            }
        }
    }

    private static function revoke_single_session(int $user_id, string $sid): bool {
        $sessions = self::get_active_sessions_map($user_id);
        if (!isset($sessions[$sid])) {
            return false;
        }
        $entry = $sessions[$sid];
        if (!empty($entry['wpSessionToken']) && class_exists('WP_Session_Tokens')) {
            WP_Session_Tokens::get_instance($user_id)->destroy((string) $entry['wpSessionToken']);
        }
        unset($sessions[$sid]);
        update_user_meta($user_id, 'shiva_cms_active_sessions', $sessions);
        self::finalize_logout_status_if_empty($user_id);
        return true;
    }

    private static function revoke_other_sessions(int $user_id, string $keep_sid): int {
        $sessions = self::get_active_sessions_map($user_id);
        $removed = 0;
        $kept = [];
        $keep_verifier_prefix = '';
        $keep_linked_verifier = '';
        $wp_manager = class_exists('WP_Session_Tokens') ? WP_Session_Tokens::get_instance($user_id) : null;

        if (str_starts_with($keep_sid, 'wp_')) {
            $keep_verifier_prefix = substr($keep_sid, 3);
        }

        foreach ($sessions as $sid => $entry) {
            if ($keep_sid !== '' && !str_starts_with($keep_sid, 'wp_') && hash_equals($keep_sid, (string) $sid)) {
                $kept[$sid] = $entry;
                $wp_tok = (string) ($entry['wpSessionToken'] ?? '');
                if ($wp_tok !== '') {
                    $keep_linked_verifier = function_exists('hash') ? hash('sha256', $wp_tok) : sha1($wp_tok);
                }
            } else {
                if ($wp_manager && !empty($entry['wpSessionToken'])) {
                    $wp_manager->destroy((string) $entry['wpSessionToken']);
                }
                $removed++;
            }
        }
        update_user_meta($user_id, 'shiva_cms_active_sessions', $kept);

        // Also revoke any unlinked WordPress website browser sessions except the kept verifier
        $raw_wp_tokens = get_user_meta($user_id, 'session_tokens', true);
        if (is_array($raw_wp_tokens) && !empty($raw_wp_tokens)) {
            $kept_wp = [];
            foreach ($raw_wp_tokens as $verifier => $meta) {
                $v = (string) $verifier;
                $matches_prefix = ($keep_verifier_prefix !== '' && str_starts_with($v, $keep_verifier_prefix));
                $matches_linked = ($keep_linked_verifier !== '' && hash_equals($keep_linked_verifier, $v));
                if ($matches_prefix || $matches_linked) {
                    $kept_wp[$verifier] = $meta;
                } else {
                    $removed++;
                }
            }
            update_user_meta($user_id, 'session_tokens', $kept_wp);
        }

        if ($keep_sid === '') {
            if ($wp_manager) {
                $wp_manager->destroy_all();
            }
            $ver = max(1, (int) get_user_meta($user_id, 'shiva_cms_token_version', true));
            update_user_meta($user_id, 'shiva_cms_token_version', $ver + 1);
            self::finalize_logout_status_if_empty($user_id);
        } elseif ($keep_verifier_prefix !== '') {
            // Invalidate all app JWTs when retaining only a web browser session
            $ver = max(1, (int) get_user_meta($user_id, 'shiva_cms_token_version', true));
            update_user_meta($user_id, 'shiva_cms_token_version', $ver + 1);
        }
        return $removed;
    }

    private static function revoke_all_sessions(int $user_id): int {
        if ($user_id <= 0) {
            return 0;
        }
        $sessions = self::get_active_sessions_map($user_id);
        $count = count($sessions);
        update_user_meta($user_id, 'shiva_cms_active_sessions', []);
        $ver = max(1, (int) get_user_meta($user_id, 'shiva_cms_token_version', true));
        update_user_meta($user_id, 'shiva_cms_token_version', $ver + 1);
        if (class_exists('WP_Session_Tokens')) {
            $wp_all = WP_Session_Tokens::get_instance($user_id)->get_all();
            $count = max($count, count($wp_all));
            WP_Session_Tokens::get_instance($user_id)->destroy_all();
        }
        self::finalize_logout_status_if_empty($user_id);
        return $count;
    }

    private static function revoke_wp_verifier(int $user_id, string $verifier_prefix): bool {
        if ($user_id <= 0 || $verifier_prefix === '') {
            return false;
        }
        $tokens = get_user_meta($user_id, 'session_tokens', true);
        if (!is_array($tokens) || empty($tokens)) {
            return false;
        }
        $removed = false;
        foreach (array_keys($tokens) as $verifier) {
            if (is_string($verifier) && str_starts_with($verifier, $verifier_prefix)) {
                unset($tokens[$verifier]);
                $removed = true;
            }
        }
        if ($removed) {
            update_user_meta($user_id, 'session_tokens', $tokens);
            self::finalize_logout_status_if_empty($user_id);
        }
        return $removed;
    }

    private static function build_combined_user_sessions(int $user_id): array {
        $app_sessions = self::get_active_sessions_map($user_id);
        $list = [];
        $linked_verifiers = [];

        foreach ($app_sessions as $sid => $entry) {
            $wp_tok = (string) ($entry['wpSessionToken'] ?? '');
            if ($wp_tok !== '') {
                // WP_Session_Tokens::hash_token uses sha256 if available in WP core
                $linked_verifiers[] = function_exists('hash') ? hash('sha256', $wp_tok) : sha1($wp_tok);
            }
            $list[] = [
                'sid'          => (string) $sid,
                'deviceName'   => (string) ($entry['deviceName'] ?? 'Shiva Blog App'),
                'platform'     => (string) ($entry['platform'] ?? 'unknown'),
                'authMethod'   => (string) ($entry['authMethod'] ?? 'email_password'),
                'ipMasked'     => (string) ($entry['ipMasked'] ?? 'Unknown'),
                'createdAt'    => (string) ($entry['createdAt'] ?? ''),
                'lastActiveAt' => (string) ($entry['lastActiveAt'] ?? ''),
                'source'       => 'app',
            ];
        }

        $raw_wp_tokens = get_user_meta($user_id, 'session_tokens', true);
        $now = time();
        if (is_array($raw_wp_tokens)) {
            foreach ($raw_wp_tokens as $verifier => $meta) {
                if (!is_string($verifier) || !is_array($meta)) {
                    continue;
                }
                if (in_array($verifier, $linked_verifiers, true)) {
                    continue;
                }
                if (!empty($meta['expiration']) && (int) $meta['expiration'] < $now) {
                    continue;
                }
                $ua = (string) ($meta['ua'] ?? '');
                $login_ts = (int) ($meta['login'] ?? $now);
                $list[] = [
                    'sid'          => 'wp_' . substr($verifier, 0, 16),
                    'deviceName'   => self::summarize_user_agent($ua),
                    'platform'     => 'web',
                    'authMethod'   => 'web_browser',
                    'ipMasked'     => self::mask_ip_value((string) ($meta['ip'] ?? '')),
                    'createdAt'    => gmdate('c', $login_ts),
                    'lastActiveAt' => gmdate('c', $login_ts),
                    'source'       => 'web',
                ];
            }
        }

        usort($list, static fn(array $a, array $b): int => strcmp((string) ($b['lastActiveAt'] ?? ''), (string) ($a['lastActiveAt'] ?? '')));
        return $list;
    }

    private static function summarize_user_agent(string $ua): string {
        if ($ua === '') {
            return 'Web Browser';
        }
        $browser = 'Browser';
        if (stripos($ua, 'Edg') !== false) $browser = 'Edge';
        elseif (stripos($ua, 'Chrome') !== false) $browser = 'Chrome';
        elseif (stripos($ua, 'Firefox') !== false) $browser = 'Firefox';
        elseif (stripos($ua, 'Safari') !== false) $browser = 'Safari';
        $os = 'Web';
        if (stripos($ua, 'Android') !== false) $os = 'Android';
        elseif (stripos($ua, 'iPhone') !== false || stripos($ua, 'iPad') !== false) $os = 'iOS';
        elseif (stripos($ua, 'Windows') !== false) $os = 'Windows';
        elseif (stripos($ua, 'Mac OS') !== false) $os = 'macOS';
        elseif (stripos($ua, 'Linux') !== false) $os = 'Linux';
        return "{$browser} on {$os}";
    }

    private static function compute_user_online_summary(int $user_id): array {
        $sessions = self::build_combined_user_sessions($user_id);
        $last_login_raw = get_user_meta($user_id, 'cwm_last_login', true);
        $last_login_ts = is_numeric($last_login_raw) ? (int) $last_login_raw : ($last_login_raw ? strtotime((string) $last_login_raw) : 0);
        $last_login_iso = (string) get_user_meta($user_id, '_shiva_last_login_at', true);
        if ($last_login_iso === '' && $last_login_ts > 0) {
            $last_login_iso = gmdate('c', $last_login_ts);
        }

        $last_act_iso = (string) get_user_meta($user_id, '_shiva_last_active_at', true);
        $last_act_raw = get_user_meta($user_id, 'cwm_last_activity', true);
        $last_act_ts = is_numeric($last_act_raw) ? (int) $last_act_raw : ($last_act_raw ? strtotime((string) $last_act_raw) : 0);
        if ($last_act_iso === '' && $last_act_ts > 0) {
            $last_act_iso = gmdate('c', $last_act_ts);
        }
        if ($last_act_iso === '' && !empty($sessions[0]['lastActiveAt'])) {
            $last_act_iso = (string) $sessions[0]['lastActiveAt'];
        }

        $logged_out_at = (int) get_user_meta($user_id, '_shiva_logged_out_at', true);
        $is_online = !empty($sessions);
        if (!$is_online && $last_act_ts > 0 && (time() - $last_act_ts) < (10 * 60) && $logged_out_at <= $last_act_ts) {
            $is_online = true;
        }

        return [
            'isOnline'            => $is_online,
            'loginStatus'         => $is_online ? 'online' : 'offline',
            'lastLoginAt'         => $last_login_iso !== '' ? $last_login_iso : null,
            'lastActivityAt'      => $last_act_iso !== '' ? $last_act_iso : null,
            'activeSessionsCount' => count($sessions),
            'activeSessions'      => $sessions,
        ];
    }

    private static function issue_user_token(int $user_id, string $auth_method = 'email_password', ?WP_REST_Request $req = null): string {
        $ver = max(1, (int) get_user_meta($user_id, 'shiva_cms_token_version', true));
        if ((int) get_user_meta($user_id, 'shiva_cms_token_version', true) < 1) {
            update_user_meta($user_id, 'shiva_cms_token_version', 1);
        }
        $sid = bin2hex(random_bytes(12));
        self::record_user_session($user_id, $sid, $auth_method, $req, true);
        self::$current_sid = $sid;

        $payload = wp_json_encode([
            'sub' => $user_id,
            'ver' => $ver,
            'sid' => $sid,
            'am'  => $auth_method,
            'iat' => time(),
            'exp' => time() + (7 * DAY_IN_SECONDS),
        ]);
        $p_b64 = self::b64url_encode((string) $payload);
        $sig = self::b64url_encode(hash_hmac('sha256', $p_b64, self::get_hmac_secret(), true));
        return "scms1.{$p_b64}.{$sig}";
    }

    public static function authenticate_scms_bearer($user_id) {
        if (!empty($user_id)) {
            return $user_id;
        }
        $auth_header = (string) ($_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? ''));
        if (!preg_match('/^\s*Bearer\s+(scms1\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)\s*$/', $auth_header, $m)) {
            return $user_id;
        }
        $parts = explode('.', $m[1]);
        if (count($parts) !== 3 || $parts[0] !== 'scms1') {
            return $user_id;
        }
        $expected_sig = self::b64url_encode(hash_hmac('sha256', $parts[1], self::get_hmac_secret(), true));
        if (!hash_equals($expected_sig, $parts[2])) {
            return $user_id;
        }
        $decoded = self::b64url_decode($parts[1]);
        if ($decoded === false) {
            return $user_id;
        }
        $claims = json_decode($decoded, true);
        if (!is_array($claims) || empty($claims['sub']) || empty($claims['exp']) || (int) $claims['exp'] < time()) {
            return $user_id;
        }
        $uid = (int) $claims['sub'];
        $token_ver = max(1, (int) ($claims['ver'] ?? 1));
        $current_ver = max(1, (int) get_user_meta($uid, 'shiva_cms_token_version', true));
        if ($token_ver !== $current_ver) {
            return $user_id;
        }
        $sid = sanitize_key((string) ($claims['sid'] ?? ''));
        if ($sid !== '') {
            if (!self::is_session_active($uid, $sid)) {
                return $user_id;
            }
            self::$current_sid = $sid;
            self::touch_session_activity($uid, $sid);
        } else {
            self::$current_sid = null;
        }
        $u = get_userdata($uid);
        if (!$u) {
            return $user_id;
        }
        return $uid;
    }

    private static function base32_encode(string $binary): string {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $bits = '';
        $len = strlen($binary);
        for ($i = 0; $i < $len; $i++) {
            $bits .= str_pad(decbin(ord($binary[$i])), 8, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 5) as $chunk) {
            if (strlen($chunk) < 5) {
                $chunk = str_pad($chunk, 5, '0', STR_PAD_RIGHT);
            }
            $out .= $alphabet[bindec($chunk)];
        }
        return $out;
    }

    private static function base32_decode(string $b32): string {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $clean = strtoupper((string) preg_replace('/[^A-Z2-7]/i', '', $b32));
        $bits = '';
        $len = strlen($clean);
        for ($i = 0; $i < $len; $i++) {
            $idx = strpos($alphabet, $clean[$i]);
            if ($idx === false) {
                continue;
            }
            $bits .= str_pad(decbin($idx), 5, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $out .= chr(bindec($byte));
            }
        }
        return $out;
    }

    private static function generate_totp_secret(): string {
        return self::base32_encode(random_bytes(20));
    }

    private static function compute_totp_at(string $secret_b32, int $time_step): string {
        $key = self::base32_decode($secret_b32);
        if ($key === '') {
            return '';
        }
        $high = ($time_step >> 32) & 0xFFFFFFFF;
        $low = $time_step & 0xFFFFFFFF;
        $counter = pack('N2', $high, $low);
        $hash = hash_hmac('sha1', $counter, $key, true);
        $offset = ord($hash[strlen($hash) - 1]) & 0x0F;
        $binary =
            ((ord($hash[$offset]) & 0x7F) << 24)
            | ((ord($hash[$offset + 1]) & 0xFF) << 16)
            | ((ord($hash[$offset + 2]) & 0xFF) << 8)
            | (ord($hash[$offset + 3]) & 0xFF);
        return str_pad((string) ($binary % 1000000), 6, '0', STR_PAD_LEFT);
    }

    private static function verify_totp_code(string $secret_b32, string $raw_code, int $user_id = 0, bool $enforce_replay = true): bool {
        $code = (string) preg_replace('/\D/', '', $raw_code);
        if (strlen($code) !== 6 || $secret_b32 === '') {
            return false;
        }
        $current_step = (int) floor(time() / 30);
        $last_step = $user_id > 0 ? (int) get_user_meta($user_id, 'shiva_2fa_last_step', true) : 0;

        for ($offset = -1; $offset <= 1; $offset++) {
            $step = $current_step + $offset;
            if ($enforce_replay && $user_id > 0 && $step <= $last_step) {
                continue;
            }
            $expected = self::compute_totp_at($secret_b32, $step);
            if ($expected !== '' && hash_equals($expected, $code)) {
                if ($enforce_replay && $user_id > 0) {
                    update_user_meta($user_id, 'shiva_2fa_last_step', $step);
                }
                return true;
            }
        }
        return false;
    }

    private static function get_user_2fa_state(int $user_id): array {
        if ($user_id <= 0) {
            return [
                'enabled'          => false,
                'method'           => 'totp',
                'secret'           => '',
                'pendingMethod'    => null,
                'hasPendingSecret' => false,
            ];
        }
        $raw_enabled = get_user_meta($user_id, 'shiva_2fa_enabled', true) === '1';
        $method = sanitize_key((string) get_user_meta($user_id, 'shiva_2fa_method', true));
        if (!in_array($method, ['totp', 'email'], true)) {
            $method = 'totp';
        }
        $secret = (string) get_user_meta($user_id, 'shiva_2fa_secret', true);
        $enabled = $raw_enabled && ($method === 'email' || $secret !== '');
        $pending_secret = (string) get_user_meta($user_id, 'shiva_2fa_pending_secret', true);
        $pending_method = sanitize_key((string) get_user_meta($user_id, 'shiva_2fa_pending_method', true));
        if (!in_array($pending_method, ['totp', 'email'], true)) {
            $pending_method = $pending_secret !== '' ? 'totp' : '';
        }

        return [
            'enabled'          => $enabled,
            'method'           => $enabled ? $method : 'totp',
            'secret'           => $secret,
            'pendingMethod'    => $pending_method !== '' ? $pending_method : null,
            'hasPendingSecret' => $pending_secret !== '',
        ];
    }

    private static function mask_email(string $email): string {
        $email = trim($email);
        $parts = explode('@', $email, 2);
        if (count($parts) !== 2) {
            return $email;
        }
        $local = $parts[0];
        $domain = $parts[1];
        $len = strlen($local);
        if ($len <= 1) {
            return '*@' . $domain;
        }
        if ($len === 2) {
            return $local[0] . '*@' . $domain;
        }
        return substr($local, 0, 2) . str_repeat('*', min(5, $len - 2)) . '@' . $domain;
    }

    private static function send_email_otp(WP_User $user, string $purpose = 'login'): bool|WP_Error {
        if (!is_email($user->user_email)) {
            return new WP_Error('shiva_no_email', 'No valid email address is registered for this account.');
        }
        $purpose = in_array($purpose, ['login', 'setup', 'disable'], true) ? $purpose : 'login';
        $rl_key = "shiva_2fa_email_rl_{$user->ID}_{$purpose}";
        $rl = get_transient($rl_key);
        $now = time();
        if (is_array($rl)) {
            $last = (int) ($rl['last'] ?? 0);
            $count = (int) ($rl['count'] ?? 0);
            if (($now - $last) < 25) {
                $wait = 25 - ($now - $last);
                return new WP_Error('shiva_otp_cooldown', "Please wait {$wait} seconds before requesting another email code.", ['status' => 429]);
            }
            if ($count >= 6) {
                return new WP_Error('shiva_otp_rate_limit', 'Too many email verification codes sent. Please wait 15 minutes.', ['status' => 429]);
            }
        } else {
            $rl = ['count' => 0, 'last' => 0];
        }

        try {
            $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        } catch (Throwable $e) {
            $code = str_pad((string) wp_rand(0, 999999), 6, '0', STR_PAD_LEFT);
        }

        $hash = hash_hmac('sha256', "{$user->ID}|{$purpose}|{$code}", self::get_hmac_secret());
        $otp_key = "shiva_2fa_email_otp_{$user->ID}_{$purpose}";
        set_transient($otp_key, [
            'hash'     => $hash,
            'attempts' => 0,
            'exp'      => $now + (10 * MINUTE_IN_SECONDS),
        ], 10 * MINUTE_IN_SECONDS);

        $site_name = wp_specialchars_decode((string) get_option('blogname'), ENT_QUOTES) ?: 'Shiva Blog';
        $purpose_label = $purpose === 'setup'
            ? 'enable Email Two-Factor Authentication'
            : ($purpose === 'disable' ? 'disable Two-Factor Authentication' : 'complete your sign-in');

        $subject = "[{$site_name}] Your 6-digit verification code: {$code}";
        $body = "Hello {$user->display_name},\n\n"
            . "Use this 6-digit verification code to {$purpose_label} on {$site_name}:\n\n"
            . "    {$code}\n\n"
            . "This code expires in 10 minutes.\n"
            . "If you did not request this code, you can safely ignore this email and consider changing your password.\n";

        $sent = wp_mail($user->user_email, $subject, $body);
        if (!$sent) {
            delete_transient($otp_key);
            return new WP_Error('shiva_mail_failed', 'Unable to send verification email right now. Please try again later.', ['status' => 500]);
        }

        set_transient($rl_key, [
            'last'  => $now,
            'count' => ((int) ($rl['count'] ?? 0)) + 1,
        ], 15 * MINUTE_IN_SECONDS);

        return true;
    }

    private static function verify_email_otp(int $user_id, string $raw_code, string $purpose = 'login'): bool {
        $code = (string) preg_replace('/\D/', '', $raw_code);
        if ($user_id <= 0 || strlen($code) !== 6) {
            return false;
        }
        $purpose = in_array($purpose, ['login', 'setup', 'disable'], true) ? $purpose : 'login';
        $otp_key = "shiva_2fa_email_otp_{$user_id}_{$purpose}";
        $stored = get_transient($otp_key);
        if (!is_array($stored) || empty($stored['hash']) || empty($stored['exp'])) {
            return false;
        }
        $exp = (int) $stored['exp'];
        if ($exp < time()) {
            delete_transient($otp_key);
            return false;
        }
        $attempts = (int) ($stored['attempts'] ?? 0);
        if ($attempts >= 5) {
            delete_transient($otp_key);
            return false;
        }

        $expected = hash_hmac('sha256', "{$user_id}|{$purpose}|{$code}", self::get_hmac_secret());
        if (hash_equals((string) $stored['hash'], $expected)) {
            delete_transient($otp_key);
            return true;
        }

        $stored['attempts'] = $attempts + 1;
        set_transient($otp_key, $stored, max(10, $exp - time()));
        return false;
    }

    private static function issue_2fa_challenge_token(int $user_id, string $purpose = '2fa_login', array $extra = []): string {
        $claims = array_merge($extra, [
            'sub'     => $user_id,
            'purpose' => $purpose,
            'nonce'   => bin2hex(random_bytes(8)),
            'iat'     => time(),
            'exp'     => time() + 600,
        ]);
        $payload = wp_json_encode($claims);
        $p_b64 = self::b64url_encode((string) $payload);
        $sig = self::b64url_encode(hash_hmac('sha256', $p_b64, self::get_hmac_secret(), true));
        return "s2fa1.{$p_b64}.{$sig}";
    }

    private static function verify_2fa_challenge_claims(string $token, string $expected_purpose = '2fa_login'): ?array {
        $parts = explode('.', trim($token));
        if (count($parts) !== 3 || $parts[0] !== 's2fa1') {
            return null;
        }
        $expected_sig = self::b64url_encode(hash_hmac('sha256', $parts[1], self::get_hmac_secret(), true));
        if (!hash_equals($expected_sig, $parts[2])) {
            return null;
        }
        $decoded = self::b64url_decode($parts[1]);
        if ($decoded === false) {
            return null;
        }
        $claims = json_decode($decoded, true);
        if (
            !is_array($claims)
            || ($claims['purpose'] ?? '') !== $expected_purpose
            || empty($claims['sub'])
            || empty($claims['exp'])
            || (int) $claims['exp'] < time()
        ) {
            return null;
        }
        return $claims;
    }

    private static function verify_2fa_challenge_token(string $token): ?int {
        $claims = self::verify_2fa_challenge_claims($token, '2fa_login');
        return $claims ? (int) $claims['sub'] : null;
    }

    public static function register_routes(): void {
        register_rest_route(self::NAMESPACE_V1, '/auth/login', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'login_with_password'],
            'permission_callback' => '__return_true',
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/2fa/verify-login', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'verify_two_factor_login'],
            'permission_callback' => '__return_true',
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/2fa/send-code', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'send_two_factor_code_endpoint'],
            'permission_callback' => '__return_true',
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/google', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'login_with_google'],
            'permission_callback' => '__return_true',
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/forgot-password', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'forgot_password_request'],
            'permission_callback' => '__return_true',
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/logout', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'logout_token'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/sessions', [
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => [__CLASS__, 'list_sessions'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/sessions/revoke', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'revoke_sessions_endpoint'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/login-history', [
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => [__CLASS__, 'get_login_history_endpoint'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/change-password', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'change_password'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/2fa/status', [
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => [__CLASS__, 'get_two_factor_status'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/2fa/setup', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'setup_two_factor'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/2fa/enable', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'enable_two_factor'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/auth/2fa/disable', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'disable_two_factor'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        // Public registration endpoint: strictly assigns 'subscriber' role per site & CWM rules
        register_rest_route(self::NAMESPACE_V1, '/register', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'register_subscriber'],
            'permission_callback' => '__return_true',
        ]);

        // Any authenticated non-suspended user (including Subscriber) can inspect their live WP role & CWM state
        register_rest_route(self::NAMESPACE_V1, '/me', [
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => [__CLASS__, 'get_me'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        // Any authenticated non-suspended user or writer can view/edit their own profile & upload avatar
        register_rest_route(self::NAMESPACE_V1, '/profile', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [__CLASS__, 'get_me'],
                'permission_callback' => [__CLASS__, 'require_authenticated_user'],
            ],
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [__CLASS__, 'update_profile'],
                'permission_callback' => [__CLASS__, 'require_authenticated_user'],
            ],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/profile/avatar', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'upload_profile_avatar'],
            'permission_callback' => [__CLASS__, 'require_authenticated_user'],
        ]);

        // Article Comments: public read on published posts, strictly authenticated non-suspended users to post
        register_rest_route(self::NAMESPACE_V1, '/posts/(?P<id>\d+)/comments', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [__CLASS__, 'list_post_comments'],
                'permission_callback' => '__return_true',
            ],
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [__CLASS__, 'create_post_comment'],
                'permission_callback' => [__CLASS__, 'require_authenticated_user'],
            ],
        ]);

        // Subscribers (and non-suspended lower roles) inspect & apply to become Content Writers via CWM rules
        register_rest_route(self::NAMESPACE_V1, '/writer-apply', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [__CLASS__, 'get_writer_application'],
                'permission_callback' => [__CLASS__, 'require_authenticated_user'],
            ],
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [__CLASS__, 'submit_writer_application'],
                'permission_callback' => [__CLASS__, 'require_authenticated_user'],
            ],
        ]);

        // CMS dashboard & articles require edit_posts (blocks Subscribers & suspended users)
        register_rest_route(self::NAMESPACE_V1, '/dashboard', [
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => [__CLASS__, 'get_dashboard'],
            'permission_callback' => [__CLASS__, 'require_writer'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/articles', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [__CLASS__, 'list_articles'],
                'permission_callback' => [__CLASS__, 'require_writer'],
            ],
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [__CLASS__, 'upsert_article'],
                'permission_callback' => [__CLASS__, 'require_writer'],
            ],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/articles/(?P<id>\d+)', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [__CLASS__, 'get_article'],
                'permission_callback' => [__CLASS__, 'require_writer'],
            ],
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [__CLASS__, 'upsert_article'],
                'permission_callback' => [__CLASS__, 'require_writer'],
            ],
            [
                'methods'             => WP_REST_Server::DELETABLE,
                'callback'            => [__CLASS__, 'trash_article'],
                'permission_callback' => [__CLASS__, 'require_writer'],
            ],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/articles/(?P<id>\d+)/review', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'review_article'],
            'permission_callback' => [__CLASS__, 'require_editor_or_admin'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/articles/(?P<id>\d+)/comments', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [__CLASS__, 'get_article_editorial_comments'],
                'permission_callback' => [__CLASS__, 'require_writer'],
            ],
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [__CLASS__, 'add_article_editorial_comment'],
                'permission_callback' => [__CLASS__, 'require_writer'],
            ],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/notifications', [
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => [__CLASS__, 'list_cms_notifications'],
            'permission_callback' => [__CLASS__, 'require_writer'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/notifications/(?P<id>[a-zA-Z0-9_-]+)/read', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'mark_cms_notification_read'],
            'permission_callback' => [__CLASS__, 'require_writer'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/notifications/draft-reminders', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'scan_draft_reminders'],
            'permission_callback' => [__CLASS__, 'require_writer'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/media', [
            [
                'methods'             => WP_REST_Server::READABLE,
                'callback'            => [__CLASS__, 'list_media'],
                'permission_callback' => [__CLASS__, 'require_writer'],
            ],
            [
                'methods'             => WP_REST_Server::CREATABLE,
                'callback'            => [__CLASS__, 'upload_media'],
                'permission_callback' => [__CLASS__, 'require_uploader'],
            ],
        ]);

        // Content Writer Manager (CWM) admin & content_writer_manager control bridge
        register_rest_route(self::NAMESPACE_V1, '/cwm/users', [
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => [__CLASS__, 'list_cwm_users'],
            'permission_callback' => [__CLASS__, 'require_cwm_manager'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/cwm/users/(?P<id>\d+)/action', [
            'methods'             => WP_REST_Server::CREATABLE,
            'callback'            => [__CLASS__, 'perform_cwm_action'],
            'permission_callback' => [__CLASS__, 'require_cwm_manager'],
        ]);

        register_rest_route(self::NAMESPACE_V1, '/audit-logs', [
            'methods'             => WP_REST_Server::READABLE,
            'callback'            => [__CLASS__, 'get_audit_logs'],
            'permission_callback' => [__CLASS__, 'require_cwm_manager'],
        ]);
    }

    public static function register_admin_status_page(): void {
        add_options_page(
            'Shiva Blog CMS Connector',
            'Shiva Blog CMS',
            'manage_options',
            'shiva-blog-cms-connector',
            static function (): void {
                if (!current_user_can('manage_options')) {
                    return;
                }
                $rank_math = defined('RANK_MATH_VERSION')
                    ? 'Active (' . esc_html((string) RANK_MATH_VERSION) . ')'
                    : 'Not detected (standard SEO meta registered)';
                echo '<div class="wrap">';
                echo '<h1>Shiva Blog CMS Connector (v' . esc_html(self::VERSION) . ')</h1>';
                echo '<p>Secure WordPress REST bridge for the Shiva Blog Mobile &amp; Web CMS with Content Writer Manager (CWM) enforcement.</p>';
                echo '<table class="widefat striped" style="max-width:780px;margin-top:16px;">';
                echo '<tbody>';
                echo '<tr><th>REST Namespace</th><td><code>' . esc_html(rest_url(self::NAMESPACE_V1 . '/')) . '</code></td></tr>';
                echo '<tr><th>App WordPress Auth</th><td><code>POST ' . esc_html(rest_url(self::NAMESPACE_V1 . '/auth/login')) . '</code> · <code>/auth/google</code> · <code>/auth/forgot-password</code> · <code>/register</code></td></tr>';
                echo '<tr><th>Writer Apply Endpoint</th><td><code>GET / POST ' . esc_html(rest_url(self::NAMESPACE_V1 . '/writer-apply')) . '</code> · Shortcode: <code>[shiva_writer_apply]</code></td></tr>';
                echo '<tr><th>CWM Roles Supported</th><td><code>content_writer_manager</code> (Content Writer Manager), <code>content_writer</code> (Content Writer), plus standard WP roles</td></tr>';
                echo '<tr><th>XML-RPC Status</th><td><strong>Disabled</strong> (<code>xmlrpc_enabled = false</code>, methods cleared, pingbacks stripped)</td></tr>';
                echo '<tr><th>New User Registration</th><td>Strictly assigned <code>subscriber</code> role; CMS authoring blocked until promoted or CWM-approved</td></tr>';
                echo '<tr><th>Rank Math SEO Integration</th><td>' . $rank_math . '</td></tr>';
                echo '<tr><th>Contributor Enforcement</th><td>Server forces <code>pending</code> or <code>draft</code> status; published edit/delete blocked</td></tr>';
                echo '<tr><th>Media Upload Validation</th><td><code>JPEG</code>, <code>PNG</code>, <code>WebP</code>, <code>GIF</code> only (max 5 MB, MIME + signature verified)</td></tr>';
                echo '</tbody></table>';
                echo '</div>';
            }
        );
    }

    private static function is_suspended(int $user_id): bool {
        if ($user_id <= 0) {
            return false;
        }
        foreach (['cwm_user_status', 'cwm_account_status', 'account_status', 'user_status'] as $meta_key) {
            $val = strtolower(trim((string) get_user_meta($user_id, $meta_key, true)));
            if (in_array($val, ['suspended', 'banned', 'disabled', 'blocked'], true)) {
                return true;
            }
        }
        $flag = strtolower(trim((string) get_user_meta($user_id, 'cwm_suspended', true)));
        return in_array($flag, ['1', 'true', 'yes', 'suspended'], true);
    }

    public static function require_authenticated_user(): bool|WP_Error {
        if (!is_user_logged_in()) {
            return false;
        }
        if (self::is_suspended(get_current_user_id())) {
            return new WP_Error(
                'cwm_account_suspended',
                'This account is suspended under Content Writer Manager rules.',
                ['status' => 403]
            );
        }
        return true;
    }

    public static function require_writer(): bool|WP_Error {
        $auth = self::require_authenticated_user();
        if ($auth !== true) {
            return $auth;
        }
        $user = wp_get_current_user();
        $role = self::resolved_role($user);
        $writer_status = (string) get_user_meta($user->ID, 'cwm_writer_status', true);
        $is_approved_role = in_array(
            $role,
            ['administrator', 'content_writer_manager', 'editor', 'author', 'content_writer'],
            true
        );
        if (!$is_approved_role && $writer_status !== 'approved' && !current_user_can('edit_posts')) {
            return new WP_Error(
                'cwm_approval_required',
                'Shiva Blog Content Management System is available only after your Content Writer application is approved.',
                ['status' => 403]
            );
        }
        return true;
    }

    public static function require_uploader(): bool|WP_Error {
        $writer = self::require_writer();
        if ($writer !== true) {
            return $writer;
        }
        $user = wp_get_current_user();
        return current_user_can('upload_files') || self::resolved_role($user) === 'content_writer_manager';
    }

    public static function require_editor_or_admin(): bool|WP_Error {
        $auth = self::require_authenticated_user();
        if ($auth !== true) {
            return $auth;
        }
        $user = wp_get_current_user();
        return current_user_can('publish_others_posts')
            || current_user_can('edit_others_posts')
            || current_user_can('manage_options')
            || self::resolved_role($user) === 'content_writer_manager';
    }

    public static function require_cwm_manager(): bool|WP_Error {
        $auth = self::require_authenticated_user();
        if ($auth !== true) {
            return $auth;
        }
        $user = wp_get_current_user();
        return current_user_can('manage_options')
            || current_user_can('cwm_manage_writers')
            || current_user_can('manage_content_writers')
            || current_user_can('manage_writers')
            || self::resolved_role($user) === 'content_writer_manager';
    }

    public static function require_admin(): bool|WP_Error {
        $auth = self::require_authenticated_user();
        if ($auth !== true) {
            return $auth;
        }
        return current_user_can('manage_options');
    }

    private static function normalize_role_slug(string $slug): string {
        return strtolower(str_replace(['-', ' '], '_', trim($slug)));
    }

    private static function resolved_role(WP_User $user): string {
        $raw_roles = is_array($user->roles) ? $user->roles : [];
        $roles = array_map([__CLASS__, 'normalize_role_slug'], $raw_roles);

        if (in_array('administrator', $roles, true)) {
            return 'administrator';
        }
        if (array_intersect(['content_writer_manager', 'cwm_manager', 'writer_manager', 'content_manager', 'cwm_admin'], $roles)) {
            return 'content_writer_manager';
        }
        if (in_array('editor', $roles, true)) {
            return 'editor';
        }
        if (in_array('author', $roles, true)) {
            return 'author';
        }
        if (array_intersect(['content_writer', 'cwm_writer', 'cwm_content_writer', 'writer'], $roles)) {
            return 'content_writer';
        }
        if (in_array('contributor', $roles, true)) {
            return 'contributor';
        }
        if (in_array('subscriber', $roles, true)) {
            return 'subscriber';
        }

        if (user_can($user, 'manage_options')) {
            return 'administrator';
        }
        if (user_can($user, 'cwm_manage_writers') || user_can($user, 'manage_content_writers') || user_can($user, 'manage_writers')) {
            return 'content_writer_manager';
        }
        if (user_can($user, 'publish_others_posts') || user_can($user, 'edit_others_posts')) {
            return 'editor';
        }
        if (user_can($user, 'publish_posts')) {
            return 'author';
        }
        if (user_can($user, 'edit_posts') && user_can($user, 'upload_files')) {
            return 'content_writer';
        }
        if (user_can($user, 'edit_posts')) {
            return 'contributor';
        }
        return 'subscriber';
    }

    private static function raw_role_meta(WP_User $user): array {
        $raw_roles = array_values((array) $user->roles);
        $primary_slug = !empty($raw_roles[0]) ? (string) $raw_roles[0] : 'subscriber';
        $wp_roles_obj = wp_roles();
        $label = $wp_roles_obj && isset($wp_roles_obj->roles[$primary_slug]['name'])
            ? (string) translate_user_role($wp_roles_obj->roles[$primary_slug]['name'])
            : ucwords(str_replace(['_', '-'], ' ', $primary_slug));
        return [
            'wpRoleRaw'   => $primary_slug,
            'wpRoleLabel' => $label,
        ];
    }

    private static function user_capabilities(WP_User $user): array {
        $suspended = self::is_suspended($user->ID);
        $role = self::resolved_role($user);
        if ($suspended) {
            return [
                'canApplyWriter'          => false,
                'canEditPosts'            => false,
                'canUploadFiles'          => false,
                'canPublishPosts'         => false,
                'canEditOthersPosts'      => false,
                'canPublishOthersPosts'   => false,
                'canDeletePublishedPosts' => false,
                'canManageOptions'        => false,
                'canManageWriters'        => false,
                'canPublish'              => false,
                'canEditOthers'           => false,
                'canDeleteOthers'         => false,
                'canManageTax'            => false,
            ];
        }

        $is_cwm_manager = $role === 'content_writer_manager';
        $can_manage_writers = user_can($user, 'manage_options')
            || user_can($user, 'cwm_manage_writers')
            || user_can($user, 'manage_content_writers')
            || user_can($user, 'manage_writers')
            || $is_cwm_manager;

        return [
            'canApplyWriter'          => in_array($role, ['subscriber', 'contributor'], true) || user_can($user, 'cwm_apply_writer'),
            'canEditPosts'            => user_can($user, 'edit_posts') || $is_cwm_manager,
            'canUploadFiles'          => user_can($user, 'upload_files') || $is_cwm_manager,
            'canPublishPosts'         => user_can($user, 'publish_posts') || $is_cwm_manager,
            'canEditOthersPosts'      => user_can($user, 'edit_others_posts') || $is_cwm_manager,
            'canPublishOthersPosts'   => user_can($user, 'publish_others_posts') || user_can($user, 'edit_others_posts') || $is_cwm_manager,
            'canDeletePublishedPosts' => user_can($user, 'delete_published_posts') || $is_cwm_manager,
            'canManageOptions'        => user_can($user, 'manage_options'),
            'canManageWriters'        => $can_manage_writers,
            'canPublish'              => user_can($user, 'publish_posts') || $is_cwm_manager,
            'canEditOthers'           => user_can($user, 'edit_others_posts') || $is_cwm_manager,
            'canDeleteOthers'         => user_can($user, 'delete_others_posts') || $is_cwm_manager,
            'canManageTax'            => user_can($user, 'manage_categories') || $is_cwm_manager,
        ];
    }

    private static function unwrap_media_proxy_urls(string $value): string {
        $unwrapped = preg_replace_callback(
            '/(?:https?:\/\/[^"\'\s<>]+)?\/api\/media-proxy\?url=([^"\'\s&<>]+)/i',
            static function (array $m): string {
                $decoded = rawurldecode((string) $m[1]);
                $decoded = preg_replace('/^http:\/\/(www\.)?shivapaswan\.com\.np/i', 'https://www.shivapaswan.com.np', $decoded) ?? $decoded;
                return str_starts_with($decoded, 'https://') ? $decoded : (string) $m[0];
            },
            $value
        );
        return is_string($unwrapped) ? $unwrapped : $value;
    }

    private static function sanitize_rich_html(string $html): string {
        $cleaned = self::unwrap_media_proxy_urls($html);
        $cleaned = preg_replace('/<(script|iframe|svg|math|object|embed|form|style)\b[^>]*>.*?<\/\1>/is', '', $cleaned) ?? '';
        $cleaned = preg_replace('/<!--\s*\/?wp:[\s\S]*?-->/i', '', $cleaned) ?? $cleaned;
        $cleaned = preg_replace('/\sreferrerpolicy\s*=\s*(["\'])[^"\']*\1/i', '', $cleaned) ?? $cleaned;
        $cleaned = preg_replace('/http:\/\/(www\.)?shivapaswan\.com\.np/i', 'https://www.shivapaswan.com.np', $cleaned) ?? $cleaned;
        $cleaned = wp_kses_post($cleaned);
        $cleaned = preg_replace('/<figcaption[^>]*>\s*<\/figcaption>/i', '', $cleaned) ?? $cleaned;
        return trim($cleaned);
    }

    private static function resolve_attachment_id_from_url(string $url): int {
        $clean = trim(html_entity_decode(self::unwrap_media_proxy_urls($url), ENT_QUOTES, 'UTF-8'));
        if ($clean === '' || !function_exists('attachment_url_to_postid')) {
            return 0;
        }
        $candidates = [$clean];
        // Test both www and non-www, plus stripped thumbnail size suffixes (-1024x768)
        $no_size = preg_replace('/-\d+x\d+(?=\.(?:jpe?g|png|webp|gif)(?:\?.*)?$)/i', '', $clean);
        if (is_string($no_size) && $no_size !== '' && $no_size !== $clean) {
            $candidates[] = $no_size;
        }
        foreach (array_values($candidates) as $c) {
            $swapped = str_contains($c, '://www.')
                ? preg_replace('/:\/\/www\./i', '://', $c, 1)
                : preg_replace('/:\/\/(?!www\.)/i', '://www.', $c, 1);
            if (is_string($swapped) && $swapped !== '') {
                $candidates[] = $swapped;
            }
        }
        foreach (array_unique($candidates) as $candidate) {
            $id = (int) attachment_url_to_postid($candidate);
            if ($id > 0 && wp_attachment_is_image($id)) {
                return $id;
            }
        }
        return 0;
    }

    private static function build_gutenberg_image_block(string $src, string $alt, string $caption_html, int $hint_id, array &$media_ids): string {
        $resolved_src = trim(html_entity_decode(self::unwrap_media_proxy_urls($src), ENT_QUOTES, 'UTF-8'));
        $resolved_src = preg_replace('/^http:\/\/(www\.)?shivapaswan\.com\.np/i', 'https://www.shivapaswan.com.np', $resolved_src) ?? $resolved_src;
        if (!str_starts_with($resolved_src, 'https://')) {
            return '';
        }

        $media_id = 0;
        if ($hint_id > 0 && get_post_type($hint_id) === 'attachment' && wp_attachment_is_image($hint_id)) {
            $media_id = $hint_id;
        } else {
            $media_id = self::resolve_attachment_id_from_url($resolved_src);
        }

        if ($media_id > 0) {
            $wp_url = wp_get_attachment_url($media_id);
            if (is_string($wp_url) && $wp_url !== '') {
                $resolved_src = set_url_scheme($wp_url, 'https');
            }
            $media_ids[] = $media_id;
        }

        $attrs = $media_id > 0
            ? ['id' => $media_id, 'sizeSlug' => 'large', 'linkDestination' => 'none']
            : ['sizeSlug' => 'large', 'linkDestination' => 'none'];
        $attr_json = wp_json_encode($attrs, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $img_class = $media_id > 0 ? ' class="wp-image-' . $media_id . '"' : '';
        $clean_caption = trim((string) (preg_replace('/<br\s*\/?>/i', ' ', wp_kses_post($caption_html)) ?? ''));
        $caption_markup = $clean_caption !== ''
            ? '<figcaption class="wp-element-caption">' . $clean_caption . '</figcaption>'
            : '';

        return "<!-- wp:image {$attr_json} -->\n"
            . '<figure class="wp-block-image size-large">'
            . '<img src="' . esc_url($resolved_src) . '" alt="' . esc_attr($alt) . '"' . $img_class . '/>'
            . $caption_markup
            . "</figure>\n"
            . '<!-- /wp:image -->';
    }

    private static function dom_inner_html(DOMDocument $dom, DOMNode $node): string {
        $out = '';
        foreach ($node->childNodes as $child) {
            $out .= $dom->saveHTML($child);
        }
        return trim($out);
    }

    private static function convert_html_to_gutenberg_blocks(string $clean_html): array {
        $media_ids = [];
        $trimmed = trim($clean_html);
        if ($trimmed === '') {
            return ['html' => '', 'mediaIds' => []];
        }
        if (!class_exists('DOMDocument')) {
            return ['html' => $trimmed, 'mediaIds' => []];
        }

        $dom = new DOMDocument('1.0', 'UTF-8');
        $prev_err = libxml_use_internal_errors(true);
        $wrapped = '<?xml encoding="utf-8" ?><div id="scms-root">' . $trimmed . '</div>';
        $loaded = $dom->loadHTML($wrapped, LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD);
        libxml_clear_errors();
        libxml_use_internal_errors($prev_err);

        if (!$loaded) {
            return ['html' => $trimmed, 'mediaIds' => []];
        }

        $root = $dom->getElementById('scms-root');
        if (!$root) {
            return ['html' => $trimmed, 'mediaIds' => []];
        }

        $blocks = [];
        foreach ($root->childNodes as $node) {
            if ($node->nodeType === XML_TEXT_NODE) {
                $txt = trim((string) $node->textContent);
                if ($txt !== '') {
                    $blocks[] = "<!-- wp:paragraph -->\n<p>" . esc_html($txt) . "</p>\n<!-- /wp:paragraph -->";
                }
                continue;
            }
            if (!($node instanceof DOMElement)) {
                continue;
            }

            $tag = strtolower($node->tagName);

            if ($tag === 'img') {
                $hint_id = (int) $node->getAttribute('data-wp-media-id');
                if ($hint_id <= 0 && preg_match('/\bwp-image-(\d+)\b/', $node->getAttribute('class'), $m)) {
                    $hint_id = (int) $m[1];
                }
                $blk = self::build_gutenberg_image_block($node->getAttribute('src'), $node->getAttribute('alt'), '', $hint_id, $media_ids);
                if ($blk !== '') {
                    $blocks[] = $blk;
                }
                continue;
            }

            if ($tag === 'figure') {
                $imgs = $node->getElementsByTagName('img');
                if ($imgs->length > 0) {
                    $img = $imgs->item(0);
                    if ($img instanceof DOMElement) {
                        $hint_id = (int) $img->getAttribute('data-wp-media-id');
                        if ($hint_id <= 0 && preg_match('/\bwp-image-(\d+)\b/', $img->getAttribute('class'), $m)) {
                            $hint_id = (int) $m[1];
                        }
                        $caps = $node->getElementsByTagName('figcaption');
                        $cap_html = ($caps->length > 0 && $caps->item(0)) ? self::dom_inner_html($dom, $caps->item(0)) : '';
                        $blk = self::build_gutenberg_image_block($img->getAttribute('src'), $img->getAttribute('alt'), $cap_html, $hint_id, $media_ids);
                        if ($blk !== '') {
                            $blocks[] = $blk;
                        }
                    }
                    continue;
                }
            }

            if (preg_match('/^h([1-6])$/', $tag, $hm)) {
                $level = (int) $hm[1];
                $inner = self::dom_inner_html($dom, $node);
                if ($inner !== '') {
                    $attr_json = $level === 2 ? '' : ' {"level":' . $level . '}';
                    $blocks[] = "<!-- wp:heading{$attr_json} -->\n<h{$level} class=\"wp-block-heading\">{$inner}</h{$level}>\n<!-- /wp:heading -->";
                }
                continue;
            }

            if ($tag === 'blockquote') {
                $inner = self::dom_inner_html($dom, $node);
                if ($inner !== '') {
                    $has_p = $node->getElementsByTagName('p')->length > 0;
                    $quoted_inner = $has_p
                        ? (preg_replace('/<p\b[^>]*>([\s\S]*?)<\/p>/i', "<!-- wp:paragraph -->\n<p>$1</p>\n<!-- /wp:paragraph -->", $inner) ?? $inner)
                        : "<!-- wp:paragraph -->\n<p>{$inner}</p>\n<!-- /wp:paragraph -->";
                    $blocks[] = "<!-- wp:quote -->\n<blockquote class=\"wp-block-quote\">{$quoted_inner}</blockquote>\n<!-- /wp:quote -->";
                }
                continue;
            }

            if ($tag === 'ul' || $tag === 'ol') {
                $list_items = [];
                foreach ($node->childNodes as $li) {
                    if ($li instanceof DOMElement && strtolower($li->tagName) === 'li') {
                        $li_inner = self::dom_inner_html($dom, $li);
                        if ($li_inner !== '') {
                            $list_items[] = "<!-- wp:list-item -->\n<li>{$li_inner}</li>\n<!-- /wp:list-item -->";
                        }
                    }
                }
                if (!empty($list_items)) {
                    $attr_json = $tag === 'ol' ? ' {"ordered":true}' : '';
                    $blocks[] = "<!-- wp:list{$attr_json} -->\n<{$tag}>" . implode("\n", $list_items) . "</{$tag}>\n<!-- /wp:list -->";
                }
                continue;
            }

            if ($tag === 'table') {
                $table_html = $dom->saveHTML($node);
                if (is_string($table_html) && trim($table_html) !== '') {
                    $blocks[] = "<!-- wp:table -->\n<figure class=\"wp-block-table\">{$table_html}</figure>\n<!-- /wp:table -->";
                }
                continue;
            }

            if ($tag === 'hr') {
                $blocks[] = "<!-- wp:separator -->\n<hr class=\"wp-block-separator has-alpha-channel-opacity\"/>\n<!-- /wp:separator -->";
                continue;
            }

            if ($tag === 'p') {
                $imgs = $node->getElementsByTagName('img');
                $plain_text = trim(preg_replace('/\x{00a0}/u', ' ', (string) $node->textContent) ?? '');
                if ($imgs->length > 0 && $plain_text === '') {
                    foreach ($imgs as $img) {
                        if ($img instanceof DOMElement) {
                            $hint_id = (int) $img->getAttribute('data-wp-media-id');
                            if ($hint_id <= 0 && preg_match('/\bwp-image-(\d+)\b/', $img->getAttribute('class'), $m)) {
                                $hint_id = (int) $m[1];
                            }
                            $blk = self::build_gutenberg_image_block($img->getAttribute('src'), $img->getAttribute('alt'), '', $hint_id, $media_ids);
                            if ($blk !== '') {
                                $blocks[] = $blk;
                            }
                        }
                    }
                    continue;
                }
                $inner = self::dom_inner_html($dom, $node);
                if ($inner === '' || preg_match('/^(?:<br\s*\/?>|\s|&nbsp;)+$/i', $inner)) {
                    continue;
                }
                $style = (string) $node->getAttribute('style');
                $align_attr = '';
                $align_class = '';
                if (preg_match('/text-align\s*:\s*(left|center|right)/i', $style, $am)) {
                    $al = strtolower($am[1]);
                    $align_attr = ' {"align":"' . $al . '"}';
                    $align_class = ' class="has-text-align-' . $al . '"';
                }
                $blocks[] = "<!-- wp:paragraph{$align_attr} -->\n<p{$align_class}>{$inner}</p>\n<!-- /wp:paragraph -->";
                continue;
            }

            $fallback_html = trim((string) $dom->saveHTML($node));
            if ($fallback_html !== '') {
                $blocks[] = "<!-- wp:paragraph -->\n<p>{$fallback_html}</p>\n<!-- /wp:paragraph -->";
            }
        }

        return [
            'html'     => !empty($blocks) ? implode("\n\n", $blocks) : $trimmed,
            'mediaIds' => array_values(array_unique(array_filter($media_ids))),
        ];
    }

    private static function resolve_server_status(string $requested_status): string {
        $normalized = sanitize_key($requested_status);
        $user = wp_get_current_user();
        $can_publish = current_user_can('publish_posts') || self::resolved_role($user) === 'content_writer_manager';
        if (!$can_publish) {
            return $normalized === 'draft' ? 'draft' : 'pending';
        }
        $map = [
            'draft'     => 'draft',
            'pending'   => 'pending',
            'published' => 'publish',
            'publish'   => 'publish',
            'rejected'  => 'rejected',
            'scheduled' => 'future',
            'future'    => 'future',
            'private'   => 'private',
        ];
        return $map[$normalized] ?? 'pending';
    }

    private static function format_post(?WP_Post $post): array {
        if (!$post) {
            return [];
        }
        $rej = (string) get_post_meta($post->ID, '_shiva_rejection_reason', true);
        if ($rej === '') {
            $rej = (string) get_post_meta($post->ID, '_shiva_cms_rejection_reason', true);
        }
        $status = $post->post_status === 'publish'
            ? 'published'
            : ($post->post_status === 'future' ? 'scheduled' : $post->post_status);
        if ($post->post_status === 'draft' && $rej !== '') {
            $status = 'rejected';
        }

        $featured_id = (int) get_post_thumbnail_id($post->ID);
        return [
            'id'                => (int) $post->ID,
            'authorId'          => (int) $post->post_author,
            'authorName'        => (string) get_the_author_meta('display_name', $post->post_author),
            'authorEmail'       => (string) get_the_author_meta('user_email', $post->post_author),
            'title'             => $post->post_title !== '' ? $post->post_title : "Untitled #{$post->ID}",
            'contentHtml'       => self::sanitize_rich_html((string) $post->post_content),
            'excerpt'           => $post->post_excerpt,
            'status'            => $status,
            'date'              => $post->post_date_gmt,
            'modified'          => $post->post_modified_gmt,
            'link'              => get_permalink($post->ID),
            'revision'          => max(1, (int) get_post_meta($post->ID, '_shiva_article_revision', true)),
            'featuredMediaId'   => $featured_id > 0 ? $featured_id : null,
            'featuredImageUrl'  => get_the_post_thumbnail_url($post->ID, 'large') ?: '',
            'categoryIds'       => wp_get_post_categories($post->ID),
            'tagNames'          => wp_get_post_tags($post->ID, ['fields' => 'names']),
            'seoTitle'          => (string) get_post_meta($post->ID, 'rank_math_title', true),
            'seoDescription'    => (string) get_post_meta($post->ID, 'rank_math_description', true),
            'focusKeyword'      => (string) get_post_meta($post->ID, 'rank_math_focus_keyword', true),
            'canonicalUrl'      => (string) get_post_meta($post->ID, 'rank_math_canonical_url', true),
            'ogTitle'           => (string) get_post_meta($post->ID, 'rank_math_facebook_title', true),
            'ogDescription'     => (string) get_post_meta($post->ID, 'rank_math_facebook_description', true),
            'ogImageUrl'        => (string) get_post_meta($post->ID, 'rank_math_facebook_image', true),
            'rejectionReason'   => $rej !== '' ? $rej : null,
            'editorialComments' => self::get_editorial_comments((int) $post->ID),
            'submissionHistory' => self::get_submission_history($post),
        ];
    }

    private static function verify_wp_user_password(WP_User $user, string $password): bool {
        if ($password === '') {
            return false;
        }
        $candidates = [$password];
        $unslashed = wp_unslash($password);
        if (is_string($unslashed) && $unslashed !== $password) {
            $candidates[] = $unslashed;
        }

        // 1. Direct WordPress password hash check (supports phpass + WP 6.8 bcrypt and bypasses frontend CAPTCHA/2FA redirects)
        if ($user->user_pass !== '') {
            foreach ($candidates as $pass_try) {
                if (wp_check_password($pass_try, $user->user_pass, $user->ID)) {
                    return true;
                }
            }
        }

        // 2. WordPress Application Passwords (supports space-separated or compact formats)
        if (class_exists('WP_Application_Passwords')) {
            $app_passwords = WP_Application_Passwords::get_user_application_passwords($user->ID);
            if (is_array($app_passwords) && !empty($app_passwords)) {
                $cleaned = preg_replace('/[^a-z\d]/i', '', $password);
                if (is_string($cleaned) && $cleaned !== '') {
                    foreach ($app_passwords as $item) {
                        if (!empty($item['password']) && wp_check_password($cleaned, (string) $item['password'], $user->ID)) {
                            return true;
                        }
                    }
                }
            }
        }

        return false;
    }

    private static function find_candidate_users(string $identifier): array {
        $candidates = [];
        $push = static function ($candidate) use (&$candidates): void {
            if ($candidate instanceof WP_User && $candidate->ID > 0) {
                $candidates[(int) $candidate->ID] = $candidate;
            }
        };

        $trimmed = trim($identifier);
        $lower = strtolower($trimmed);
        if (is_email($trimmed) || is_email($lower)) {
            $push(get_user_by('email', sanitize_email($lower)));
            $push(get_user_by('email', $lower));
            $push(get_user_by('email', $trimmed));
        }
        foreach ([$trimmed, $lower, sanitize_user($trimmed, false), sanitize_user($trimmed, true)] as $login_try) {
            if ($login_try !== '') {
                $push(get_user_by('login', $login_try));
            }
        }
        $slug_try = sanitize_title($trimmed);
        if ($slug_try !== '') {
            $push(get_user_by('slug', $slug_try));
        }

        return array_values($candidates);
    }

    public static function login_with_password(WP_REST_Request $req): WP_REST_Response {
        $params = $req->get_json_params() ?: [];
        $email_raw = trim((string) ($params['email'] ?? ($params['identifier'] ?? ($params['username'] ?? ''))));
        $password = (string) ($params['password'] ?? '');

        if ($email_raw === '' || !is_email($email_raw)) {
            return new WP_REST_Response(['message' => 'Please enter a valid email address.'], 400);
        }
        if ($password === '') {
            return new WP_REST_Response(['message' => 'Email address and password are required.'], 400);
        }

        $email_clean = sanitize_email(strtolower($email_raw));
        $ip_hash = substr(hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown') . '|' . $email_clean), 0, 20);
        $fail_key = 'shiva_cms_login_fail_' . $ip_hash;
        $fails = (int) get_transient($fail_key);
        if ($fails >= 8) {
            return new WP_REST_Response(['message' => 'Too many failed login attempts. Try again in 15 minutes.'], 429);
        }

        $user = get_user_by('email', $email_clean);
        if (!($user instanceof WP_User)) {
            $user = get_user_by('email', $email_raw);
        }

        if (!($user instanceof WP_User) || !self::verify_wp_user_password($user, $password)) {
            set_transient($fail_key, $fails + 1, 15 * MINUTE_IN_SECONDS);
            return new WP_REST_Response(['message' => 'Invalid email address or password.'], 401);
        }

        delete_transient($fail_key);
        if (self::is_suspended($user->ID)) {
            return new WP_REST_Response([
                'code'    => 'cwm_account_suspended',
                'message' => 'This account is suspended under Content Writer Manager rules.',
            ], 403);
        }

        // Enforce Two-Factor Authentication ONLY when user explicitly enabled it (never for Google login)
        $two_fa = self::get_user_2fa_state((int) $user->ID);
        if ($two_fa['enabled']) {
            $method = $two_fa['method'];
            if ($method === 'email') {
                $sent = self::send_email_otp($user, 'login');
                if (is_wp_error($sent)) {
                    $err_data = $sent->get_error_data();
                    $status = is_array($err_data) && isset($err_data['status']) ? (int) $err_data['status'] : 500;
                    return new WP_REST_Response(['message' => $sent->get_error_message()], $status);
                }
            }
            $challenge_token = self::issue_2fa_challenge_token($user->ID, '2fa_login', ['method' => $method]);
            $masked = self::mask_email((string) $user->user_email);
            return new WP_REST_Response([
                'twoFactorRequired' => true,
                'challengeToken'    => $challenge_token,
                'email'             => $user->user_email,
                'emailMasked'       => $masked,
                'method'            => $method,
                'message'           => $method === 'email'
                    ? "We sent a 6-digit verification code to {$masked}."
                    : 'Enter the 6-digit verification code from your authenticator app.',
            ], 200);
        }

        wp_set_current_user($user->ID);
        $token = self::issue_user_token($user->ID, 'email_password', $req);
        $me_res = self::get_me();
        $data = $me_res->get_data();
        $data['token'] = $token;
        return new WP_REST_Response($data, 200);
    }

    public static function send_two_factor_code_endpoint(WP_REST_Request $req): WP_REST_Response {
        $params = $req->get_json_params() ?: [];
        $challenge_token = trim((string) ($params['challengeToken'] ?? ''));

        if ($challenge_token !== '') {
            $claims = self::verify_2fa_challenge_claims($challenge_token, '2fa_login');
            if (!$claims) {
                return new WP_REST_Response(['message' => 'Two-factor verification session expired. Please sign in again.'], 401);
            }
            $user = get_userdata((int) $claims['sub']);
            if (!($user instanceof WP_User)) {
                return new WP_REST_Response(['message' => 'Account not found.'], 404);
            }
            if (self::is_suspended($user->ID)) {
                return new WP_REST_Response(['code' => 'cwm_account_suspended', 'message' => 'This account is suspended.'], 403);
            }
            $two_fa = self::get_user_2fa_state($user->ID);
            if (!$two_fa['enabled'] || $two_fa['method'] !== 'email') {
                return new WP_REST_Response(['message' => 'Email verification is not active for this login challenge.'], 400);
            }
            $sent = self::send_email_otp($user, 'login');
            if (is_wp_error($sent)) {
                $err_data = $sent->get_error_data();
                $status = is_array($err_data) && isset($err_data['status']) ? (int) $err_data['status'] : 500;
                return new WP_REST_Response(['message' => $sent->get_error_message()], $status);
            }
            $masked = self::mask_email((string) $user->user_email);
            return new WP_REST_Response([
                'sent'        => true,
                'method'      => 'email',
                'emailMasked' => $masked,
                'message'     => "A new 6-digit verification code was sent to {$masked}.",
            ], 200);
        }

        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0 || self::is_suspended($user->ID)) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }
        $purpose = sanitize_key((string) ($params['purpose'] ?? 'disable'));
        if (!in_array($purpose, ['setup', 'disable'], true)) {
            $purpose = 'disable';
        }
        $sent = self::send_email_otp($user, $purpose);
        if (is_wp_error($sent)) {
            $err_data = $sent->get_error_data();
            $status = is_array($err_data) && isset($err_data['status']) ? (int) $err_data['status'] : 500;
            return new WP_REST_Response(['message' => $sent->get_error_message()], $status);
        }
        $masked = self::mask_email((string) $user->user_email);
        return new WP_REST_Response([
            'sent'        => true,
            'purpose'     => $purpose,
            'emailMasked' => $masked,
            'message'     => "Verification code sent to {$masked}.",
        ], 200);
    }

    public static function verify_two_factor_login(WP_REST_Request $req): WP_REST_Response {
        $params = $req->get_json_params() ?: [];
        $challenge_token = trim((string) ($params['challengeToken'] ?? ''));
        $code = trim((string) ($params['code'] ?? ''));

        if ($challenge_token === '' || $code === '') {
            return new WP_REST_Response(['message' => 'Verification challenge token and 6-digit code are required.'], 400);
        }

        $ip_hash = substr(hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown') . '|2fa'), 0, 20);
        $rate_key = 'shiva_cms_2fa_fail_' . $ip_hash;
        $fails = (int) get_transient($rate_key);
        if ($fails >= 8) {
            return new WP_REST_Response(['message' => 'Too many invalid verification attempts. Please try again in 15 minutes.'], 429);
        }

        $claims = self::verify_2fa_challenge_claims($challenge_token, '2fa_login');
        if (!$claims) {
            return new WP_REST_Response(['message' => 'Two-factor verification session expired. Please sign in again.'], 401);
        }

        $user = get_userdata((int) $claims['sub']);
        if (!($user instanceof WP_User)) {
            return new WP_REST_Response(['message' => 'Account not found.'], 404);
        }
        if (self::is_suspended($user->ID)) {
            return new WP_REST_Response([
                'code'    => 'cwm_account_suspended',
                'message' => 'This account is suspended under Content Writer Manager rules.',
            ], 403);
        }

        $two_fa = self::get_user_2fa_state($user->ID);
        if (!$two_fa['enabled']) {
            return new WP_REST_Response(['message' => 'Two-factor authentication is not enabled for this account.'], 400);
        }

        $valid = $two_fa['method'] === 'email'
            ? self::verify_email_otp($user->ID, $code, 'login')
            : self::verify_totp_code($two_fa['secret'], $code, $user->ID, true);

        if (!$valid) {
            set_transient($rate_key, $fails + 1, 15 * MINUTE_IN_SECONDS);
            return new WP_REST_Response(['message' => 'Invalid or expired 6-digit verification code.'], 401);
        }

        delete_transient($rate_key);
        wp_set_current_user($user->ID);
        $token = self::issue_user_token($user->ID, 'email_password', $req);
        self::append_audit($user->ID, '2fa_login_verified', 'user', (string) $user->ID, "Completed {$two_fa['method']} two-factor sign-in");
        $me_res = self::get_me();
        $data = $me_res->get_data();
        $data['token'] = $token;
        return new WP_REST_Response($data, 200);
    }

    private static function fetch_google_x509_certs(string $cert_url, string $cache_key, bool $force_refresh = false): array {
        if (!$force_refresh) {
            $cached = get_transient($cache_key);
            if (is_array($cached) && !empty($cached)) {
                return $cached;
            }
        }
        $res = wp_remote_get($cert_url, ['timeout' => 8]);
        if (is_wp_error($res) || wp_remote_retrieve_response_code($res) !== 200) {
            return [];
        }
        $body = json_decode((string) wp_remote_retrieve_body($res), true);
        if (!is_array($body) || empty($body)) {
            return [];
        }
        set_transient($cache_key, $body, 30 * MINUTE_IN_SECONDS);
        return $body;
    }

    private static function verify_google_or_firebase_id_token(string $id_token): array|WP_Error {
        if (!function_exists('openssl_verify')) {
            return new WP_Error('shiva_openssl_missing', 'Server OpenSSL extension is required to verify Google tokens.', ['status' => 500]);
        }

        $parts = explode('.', trim($id_token));
        if (count($parts) !== 3) {
            return new WP_Error('shiva_invalid_jwt', 'Malformed Google identity token.', ['status' => 401]);
        }

        $header_raw = self::b64url_decode($parts[0]);
        $claims_raw = self::b64url_decode($parts[1]);
        $sig_bin = self::b64url_decode($parts[2]);
        if ($header_raw === false || $claims_raw === false || $sig_bin === false) {
            return new WP_Error('shiva_invalid_jwt', 'Invalid Google identity token encoding.', ['status' => 401]);
        }

        $header = json_decode($header_raw, true);
        $claims = json_decode($claims_raw, true);
        if (!is_array($header) || !is_array($claims)) {
            return new WP_Error('shiva_invalid_jwt', 'Unreadable Google identity token claims.', ['status' => 401]);
        }

        $alg = (string) ($header['alg'] ?? '');
        $kid = (string) ($header['kid'] ?? '');
        if ($alg !== 'RS256' || $kid === '') {
            return new WP_Error('shiva_invalid_jwt', 'Unsupported Google token signature algorithm.', ['status' => 401]);
        }

        $allowed_projects = (array) apply_filters('shiva_cms_allowed_firebase_project_ids', self::ALLOWED_FIREBASE_PROJECTS);
        $allowed_clients = (array) apply_filters('shiva_cms_allowed_google_client_ids', self::ALLOWED_GOOGLE_CLIENT_IDS);
        $iss = (string) ($claims['iss'] ?? '');
        $aud = (string) ($claims['aud'] ?? '');

        $cert_url = '';
        $cache_key = '';
        $matched_fb_project = in_array($aud, $allowed_projects, true)
            && $iss === "https://securetoken.google.com/{$aud}";

        if ($matched_fb_project) {
            $cert_url = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
            $cache_key = 'shiva_cms_fb_x509_certs';
            $provider = (string) ($claims['firebase']['sign_in_provider'] ?? '');
            if (!in_array($provider, ['google.com', 'password'], true)) {
                return new WP_Error('shiva_provider_required', 'Unsupported Firebase identity provider.', ['status' => 401]);
            }
        } elseif (in_array($iss, ['https://accounts.google.com', 'accounts.google.com'], true) && in_array($aud, $allowed_clients, true)) {
            $cert_url = 'https://www.googleapis.com/oauth2/v1/certs';
            $cache_key = 'shiva_cms_google_x509_certs';
        } else {
            return new WP_Error('shiva_invalid_audience', 'Untrusted Google token issuer or project audience.', ['status' => 401]);
        }

        $now = time();
        $exp = (int) ($claims['exp'] ?? 0);
        $iat = (int) ($claims['iat'] ?? 0);
        if ($exp < ($now - 30) || ($iat > 0 && $iat > ($now + 300))) {
            return new WP_Error('shiva_token_expired', 'Google sign-in token expired. Please try again.', ['status' => 401]);
        }

        $sub = sanitize_text_field((string) ($claims['sub'] ?? ''));
        $email = sanitize_email((string) ($claims['email'] ?? ''));
        $email_verified = $claims['email_verified'] ?? false;
        $is_verified = ($email_verified === true || $email_verified === 1 || $email_verified === 'true');
        if ($sub === '' || !is_email($email) || !$is_verified) {
            return new WP_Error('shiva_email_unverified', 'A verified email address is required to sync your account.', ['status' => 401]);
        }

        $certs = self::fetch_google_x509_certs($cert_url, $cache_key, false);
        if (empty($certs[$kid])) {
            $certs = self::fetch_google_x509_certs($cert_url, $cache_key, true);
        }
        if (empty($certs[$kid]) || !is_string($certs[$kid])) {
            return new WP_Error('shiva_cert_not_found', 'Could not locate matching Google signing certificate.', ['status' => 401]);
        }

        $verified = openssl_verify("{$parts[0]}.{$parts[1]}", $sig_bin, $certs[$kid], OPENSSL_ALGO_SHA256);
        if ($verified !== 1) {
            return new WP_Error('shiva_bad_signature', 'Invalid Google identity token signature.', ['status' => 401]);
        }

        $raw_picture = trim((string) ($claims['picture'] ?? ''));
        $picture = '';
        if ($raw_picture !== '' && str_starts_with($raw_picture, 'https://') && strlen($raw_picture) <= 500) {
            $picture = esc_url_raw($raw_picture);
        }

        return [
            'sub'     => $sub,
            'email'   => $email,
            'name'    => sanitize_text_field((string) ($claims['name'] ?? '')),
            'picture' => $picture,
        ];
    }

    private static function generate_unique_username(string $email, string $display_name): string {
        $local = strstr($email, '@', true);
        $base = sanitize_user((string) ($local ?: $display_name ?: 'wpuser'), true);
        $base = strtolower((string) preg_replace('/[^a-z0-9._-]/i', '', $base));
        if (strlen($base) < 3) {
            $base = 'user' . wp_rand(100, 999);
        }
        $base = substr($base, 0, 36);
        if (!username_exists($base)) {
            return $base;
        }
        for ($i = 1; $i <= 25; $i++) {
            $candidate = substr($base, 0, 30) . wp_rand(10, 9999);
            if (!username_exists($candidate)) {
                return $candidate;
            }
        }
        return 'user' . wp_rand(100000, 999999);
    }

    public static function login_with_google(WP_REST_Request $req): WP_REST_Response {
        $params = $req->get_json_params() ?: [];
        $id_token = trim((string) ($params['idToken'] ?? ($params['token'] ?? '')));

        if ($id_token === '' || strlen($id_token) > 8192) {
            return new WP_REST_Response(['message' => 'Verified Google identity token is required.'], 400);
        }

        $ip_hash = substr(hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown') . '|google'), 0, 20);
        $rate_key = 'shiva_cms_g_fail_' . $ip_hash;
        $fails = (int) get_transient($rate_key);
        if ($fails >= 12) {
            return new WP_REST_Response(['message' => 'Too many failed Google sign-in attempts. Try again in 15 minutes.'], 429);
        }

        $verified = self::verify_google_or_firebase_id_token($id_token);
        if (is_wp_error($verified)) {
            set_transient($rate_key, $fails + 1, 15 * MINUTE_IN_SECONDS);
            $err_data = $verified->get_error_data();
            $status = is_array($err_data) && isset($err_data['status']) ? (int) $err_data['status'] : 401;
            return new WP_REST_Response(['message' => $verified->get_error_message()], $status);
        }

        delete_transient($rate_key);
        $email = $verified['email'];
        $sub = $verified['sub'];
        $display_name = $verified['name'];
        $google_picture = (string) ($verified['picture'] ?? '');

        $user = get_user_by('email', $email);
        if (!($user instanceof WP_User)) {
            $matched = get_users([
                'meta_key'   => 'shiva_google_uid',
                'meta_value' => $sub,
                'number'     => 1,
            ]);
            if (!empty($matched) && $matched[0] instanceof WP_User) {
                $user = $matched[0];
            }
        }

        $created = false;
        if (!($user instanceof WP_User)) {
            $login = self::generate_unique_username($email, $display_name);
            $new_id = wp_insert_user([
                'user_login'   => $login,
                'user_email'   => $email,
                'user_pass'    => wp_generate_password(24, true, true),
                'display_name' => $display_name !== '' ? $display_name : $login,
                'role'         => 'subscriber',
            ]);
            if (is_wp_error($new_id)) {
                return new WP_REST_Response(['message' => $new_id->get_error_message()], 400);
            }
            $user = get_userdata((int) $new_id);
            if (!($user instanceof WP_User)) {
                return new WP_REST_Response(['message' => 'Failed to load newly created account.'], 500);
            }
            if (!in_array('subscriber', (array) $user->roles, true)) {
                $user->set_role('subscriber');
            }
            update_user_meta($user->ID, 'shiva_google_uid', $sub);
            update_user_meta($user->ID, 'shiva_auth_provider', 'google');
            update_user_meta($user->ID, 'shiva_has_local_password', '0');
            update_user_meta($user->ID, 'cwm_writer_status', '');
            update_user_meta($user->ID, 'cwm_user_status', 'active');
            update_user_meta($user->ID, 'cwm_email_verified', 'yes');
            update_user_meta($user->ID, 'cwm_email_verified_date', current_time('mysql'));
            if ($google_picture !== '') {
                update_user_meta($user->ID, '_shiva_avatar_url', $google_picture);
                update_user_meta($user->ID, '_shiva_avatar_source', 'google');
            }
            $created = true;
            if (function_exists('wp_new_user_notification')) {
                wp_new_user_notification($user->ID, null, 'admin');
            }
            self::append_audit($user->ID, 'google_register_subscriber', 'user', (string) $user->ID, 'Auto-created Subscriber account via Google sign-in');
        } else {
            if (self::is_suspended($user->ID)) {
                return new WP_REST_Response([
                    'code'    => 'cwm_account_suspended',
                    'message' => 'This account is suspended under Content Writer Manager rules.',
                ], 403);
            }
            update_user_meta($user->ID, 'shiva_google_uid', $sub);
            update_user_meta($user->ID, 'cwm_email_verified', 'yes');
            if ($display_name !== '' && empty($user->display_name)) {
                wp_update_user(['ID' => $user->ID, 'display_name' => $display_name]);
            }
            $existing_wp_avatar = self::resolve_user_avatar_url((int) $user->ID, (string) $user->user_email);
            if ($existing_wp_avatar === '' && $google_picture !== '') {
                update_user_meta($user->ID, '_shiva_avatar_url', $google_picture);
                update_user_meta($user->ID, '_shiva_avatar_source', 'google');
            }
            self::append_audit($user->ID, 'google_login', 'user', (string) $user->ID, 'Signed in via Google (no 2FA required)');
        }

        // Google sign-in bypasses 2FA directly and issues a tracked session token
        wp_set_current_user($user->ID);
        $token = self::issue_user_token($user->ID, 'google', $req);
        $me_res = self::get_me();
        $data = $me_res->get_data();
        $data['token'] = $token;
        $data['created'] = $created;
        return new WP_REST_Response($data, $created ? 201 : 200);
    }

    public static function forgot_password_request(WP_REST_Request $req): WP_REST_Response {
        $params = $req->get_json_params() ?: [];
        $email_raw = trim((string) ($params['email'] ?? ($params['identifier'] ?? ($params['username'] ?? ''))));

        if ($email_raw === '' || !is_email($email_raw)) {
            return new WP_REST_Response(['message' => 'Please enter a valid email address.'], 400);
        }

        $email_clean = sanitize_email(strtolower($email_raw));
        $ip_hash = substr(hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown') . '|fp|' . $email_clean), 0, 20);
        $rate_key = 'shiva_cms_fp_' . $ip_hash;
        $attempts = (int) get_transient($rate_key);
        if ($attempts >= 5) {
            return new WP_REST_Response(['message' => 'Too many password reset requests. Please try again in 15 minutes.'], 429);
        }
        set_transient($rate_key, $attempts + 1, 15 * MINUTE_IN_SECONDS);

        $user = get_user_by('email', $email_clean);
        if (!($user instanceof WP_User)) {
            $user = get_user_by('email', $email_raw);
        }

        if ($user instanceof WP_User) {
            if (self::is_suspended($user->ID)) {
                return new WP_REST_Response([
                    'message' => 'This account is suspended under Content Writer Manager rules.',
                ], 403);
            }
            if (!apply_filters('allow_password_reset', true, $user->ID)) {
                return new WP_REST_Response([
                    'message' => 'Password reset is not allowed for this account.',
                ], 403);
            }

            $sent_via_core = false;
            if (function_exists('retrieve_password')) {
                $rp_result = retrieve_password($user->user_login);
                if (!is_wp_error($rp_result)) {
                    $sent_via_core = true;
                }
            }
            if (!$sent_via_core) {
                $key = get_password_reset_key($user);
                if (is_wp_error($key)) {
                    return new WP_REST_Response(['message' => $key->get_error_message()], 500);
                }
                $site_name = wp_specialchars_decode(get_option('blogname'), ENT_QUOTES);
                $reset_url = network_site_url('wp-login.php?action=rp&key=' . rawurlencode($key) . '&login=' . rawurlencode($user->user_login), 'login');
                $body = "Someone requested a password reset for your account on {$site_name}.\n\n"
                    . "Email: {$user->user_email}\n\n"
                    . "To reset your password, open this link:\n{$reset_url}\n\n"
                    . "If you did not request this, you can safely ignore this email.\n";
                $sent = wp_mail($user->user_email, "[{$site_name}] Password Reset", $body);
                if (!$sent) {
                    return new WP_REST_Response(['message' => 'Could not send the password reset email. Check site mail configuration.'], 500);
                }
            }

            self::append_audit($user->ID, 'forgot_password', 'user', (string) $user->ID, 'Requested password reset email');
        }

        return new WP_REST_Response([
            'sent'    => true,
            'message' => 'If a matching account exists for this email address, a password reset link has been sent.',
        ], 200);
    }

    public static function logout_token(WP_REST_Request $req): WP_REST_Response {
        $uid = get_current_user_id();
        $params = $req->get_json_params() ?: [];
        $all = !empty($params['all']);
        if ($uid > 0) {
            if ($all) {
                $removed = self::revoke_all_sessions($uid);
                self::append_audit($uid, 'logout_all_devices', 'user', (string) $uid, "Signed out all {$removed} device session(s)");
            } elseif (self::$current_sid !== null && self::$current_sid !== '') {
                self::revoke_single_session($uid, self::$current_sid);
                self::append_audit($uid, 'logout_device', 'user', (string) $uid, 'Signed out current device session');
            } else {
                self::revoke_all_sessions($uid);
            }
        }
        return new WP_REST_Response([
            'loggedOut'    => true,
            'signedOutAll' => $all,
            'totalDevices' => $uid > 0 ? count(self::get_active_sessions_map($uid)) : 0,
        ], 200);
    }

    public static function list_sessions(): WP_REST_Response {
        $uid = get_current_user_id();
        if ($uid <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }
        $combined = self::build_combined_user_sessions($uid);
        $current_wp_sid = self::$current_sid === null ? self::get_current_wp_session_sid($uid) : null;
        $list = [];
        foreach ($combined as $entry) {
            $sid = (string) ($entry['sid'] ?? '');
            $is_current = false;
            if (self::$current_sid !== null && $sid !== '') {
                $is_current = hash_equals((string) self::$current_sid, $sid);
            } elseif ($current_wp_sid !== null && $sid !== '') {
                $is_current = hash_equals($current_wp_sid, $sid);
            }
            $entry['isCurrent'] = $is_current;
            $list[] = $entry;
        }
        usort($list, static function (array $a, array $b): int {
            if ($a['isCurrent'] !== $b['isCurrent']) {
                return $a['isCurrent'] ? -1 : 1;
            }
            return strcmp((string) ($b['lastActiveAt'] ?? ''), (string) ($a['lastActiveAt'] ?? ''));
        });
        $count = count($list);
        return new WP_REST_Response([
            'sessions'     => $list,
            'devices'      => $list,
            'currentSid'   => self::$current_sid ?: $current_wp_sid,
            'activeCount'  => $count,
            'totalDevices' => $count,
        ], 200);
    }

    public static function get_login_history_endpoint(): WP_REST_Response {
        $uid = get_current_user_id();
        if ($uid <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }
        $raw = get_user_meta($uid, 'cwm_login_history', true);
        if (!is_array($raw)) {
            $raw = [];
        }
        $history = [];
        foreach (array_slice($raw, 0, 30) as $entry) {
            if (!is_array($entry)) {
                continue;
            }
            $ip_raw = (string) ($entry['ip'] ?? '');
            $ip_masked = (string) ($entry['ip_masked'] ?? '');
            if ($ip_masked === '' && $ip_raw !== '') {
                $ip_masked = self::mask_ip_value($ip_raw);
            }
            $history[] = [
                'time'       => (string) ($entry['timestamp'] ?? ($entry['time'] ?? '')),
                'timeLabel'  => (string) ($entry['time'] ?? ''),
                'device'     => (string) ($entry['device'] ?? 'Device'),
                'platform'   => (string) ($entry['platform'] ?? 'unknown'),
                'source'     => (string) ($entry['source'] ?? 'app') === 'web' ? 'web' : 'app',
                'authMethod' => (string) ($entry['auth_method'] ?? 'email_password'),
                'ipMasked'   => $ip_masked ?: 'Unknown',
                'newDevice'  => !empty($entry['new_device']),
                'status'     => (string) ($entry['status'] ?? 'success'),
            ];
        }
        return new WP_REST_Response([
            'history' => $history,
            'total'   => count($history),
        ], 200);
    }

    public static function revoke_sessions_endpoint(WP_REST_Request $req): WP_REST_Response {
        $uid = get_current_user_id();
        if ($uid <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }
        $params = $req->get_json_params() ?: [];
        $revoke_all = !empty($params['all']);
        $all_others = !empty($params['allOthers']);
        $target_sid = sanitize_text_field((string) ($params['sid'] ?? ''));

        if ($revoke_all) {
            $removed = self::revoke_all_sessions($uid);
            self::append_audit($uid, 'revoke_all_sessions', 'user', (string) $uid, "Signed out all {$removed} active device(s)");
            return new WP_REST_Response([
                'revoked'      => true,
                'signedOutAll' => true,
                'sessions'     => [],
                'devices'      => [],
                'currentSid'   => null,
                'activeCount'  => 0,
                'totalDevices' => 0,
            ], 200);
        }

        if ($all_others) {
            $keep = self::$current_sid ?: (self::get_current_wp_session_sid($uid) ?? '');
            $removed = self::revoke_other_sessions($uid, $keep);
            self::append_audit($uid, 'revoke_other_sessions', 'user', (string) $uid, "Signed out {$removed} other device(s)");
            $res = self::list_sessions();
            $data = $res->get_data();
            $data['revoked'] = true;
            return new WP_REST_Response($data, 200);
        }
        if ($target_sid === '') {
            return new WP_REST_Response(['message' => 'Specify a device session to sign out.'], 400);
        }
        if (str_starts_with($target_sid, 'wp_')) {
            self::revoke_wp_verifier($uid, substr($target_sid, 3));
        } else {
            self::revoke_single_session($uid, $target_sid);
        }
        self::append_audit($uid, 'revoke_device_session', 'user', (string) $uid, 'Signed out device session');
        $res = self::list_sessions();
        $data = $res->get_data();
        $data['revoked'] = true;
        return new WP_REST_Response($data, 200);
    }

    public static function change_password(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }

        $params = $req->get_json_params() ?: [];
        $current_password = (string) ($params['currentPassword'] ?? '');
        $new_password = (string) ($params['newPassword'] ?? '');
        $revoke_others = !array_key_exists('revokeOtherDevices', $params) || !empty($params['revokeOtherDevices']);

        $has_local_pw = get_user_meta($user->ID, 'shiva_has_local_password', true) !== '0';
        if ($has_local_pw) {
            if ($current_password === '') {
                return new WP_REST_Response(['message' => 'Please enter your current password.'], 400);
            }
            if (!self::verify_wp_user_password($user, $current_password)) {
                return new WP_REST_Response(['message' => 'Current password is incorrect.'], 401);
            }
            if ($current_password === $new_password) {
                return new WP_REST_Response(['message' => 'New password must be different from your current password.'], 400);
            }
        }

        if (strlen($new_password) < 6 || strlen($new_password) > 128) {
            return new WP_REST_Response(['message' => 'New password must be between 6 and 128 characters.'], 400);
        }

        wp_set_password($new_password, $user->ID);
        update_user_meta($user->ID, 'shiva_has_local_password', '1');

        if ($revoke_others) {
            self::revoke_other_sessions($user->ID, self::$current_sid ?? '');
        }
        self::append_audit($user->ID, 'change_password', 'user', (string) $user->ID, 'Updated account password');

        return new WP_REST_Response([
            'updated'           => true,
            'hasLocalPassword'  => true,
            'revokedOthers'     => $revoke_others,
            'message'           => 'Password updated successfully.',
        ], 200);
    }

    public static function get_two_factor_status(): WP_REST_Response {
        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }
        $state = self::get_user_2fa_state($user->ID);
        return new WP_REST_Response([
            'enabled'          => $state['enabled'],
            'pendingSetup'     => $state['hasPendingSecret'] || $state['pendingMethod'] !== null,
            'pendingMethod'    => $state['pendingMethod'],
            'method'           => $state['method'],
            'availableMethods' => ['totp', 'email'],
            'emailMasked'      => self::mask_email((string) $user->user_email),
            'appliesTo'        => 'email_password_only',
            'googleBypass'     => true,
        ], 200);
    }

    public static function setup_two_factor(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }
        $params = $req->get_json_params() ?: [];
        $method = sanitize_key((string) ($params['method'] ?? 'totp'));
        if (!in_array($method, ['totp', 'email'], true)) {
            $method = 'totp';
        }

        if ($method === 'email') {
            $sent = self::send_email_otp($user, 'setup');
            if (is_wp_error($sent)) {
                $err_data = $sent->get_error_data();
                $status = is_array($err_data) && isset($err_data['status']) ? (int) $err_data['status'] : 500;
                return new WP_REST_Response(['message' => $sent->get_error_message()], $status);
            }
            update_user_meta($user->ID, 'shiva_2fa_pending_method', 'email');
            $masked = self::mask_email((string) $user->user_email);
            return new WP_REST_Response([
                'method'      => 'email',
                'sent'        => true,
                'emailMasked' => $masked,
                'account'     => $user->user_email ?: $user->user_login,
                'message'     => "We sent a 6-digit verification code to {$masked}. Enter it below to turn on Email 2FA.",
            ], 200);
        }

        $secret = self::generate_totp_secret();
        update_user_meta($user->ID, 'shiva_2fa_pending_secret', $secret);
        update_user_meta($user->ID, 'shiva_2fa_pending_method', 'totp');
        $site_name = wp_specialchars_decode((string) get_option('blogname'), ENT_QUOTES) ?: 'Shiva Blog';
        $issuer = rawurlencode($site_name);
        $account = rawurlencode($user->user_email ?: $user->user_login);
        $otpauth_url = "otpauth://totp/{$issuer}:{$account}?secret={$secret}&issuer={$issuer}&digits=6&period=30";

        return new WP_REST_Response([
            'method'     => 'totp',
            'secret'     => $secret,
            'otpauthUrl' => $otpauth_url,
            'issuer'     => $site_name,
            'account'    => $user->user_email ?: $user->user_login,
            'message'    => 'Scan this QR code or enter the setup key in your authenticator app, then verify with a 6-digit code.',
        ], 200);
    }

    public static function enable_two_factor(WP_REST_Request $req): WP_REST_Response {
        $uid = get_current_user_id();
        if ($uid <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }
        $params = $req->get_json_params() ?: [];
        $code = trim((string) ($params['code'] ?? ''));
        $requested_method = sanitize_key((string) ($params['method'] ?? ''));
        $pending_method = sanitize_key((string) get_user_meta($uid, 'shiva_2fa_pending_method', true));
        $method = in_array($requested_method, ['totp', 'email'], true)
            ? $requested_method
            : (in_array($pending_method, ['totp', 'email'], true) ? $pending_method : 'totp');

        if ($method === 'email') {
            if (!self::verify_email_otp($uid, $code, 'setup')) {
                return new WP_REST_Response(['message' => 'Invalid or expired 6-digit email verification code.'], 400);
            }
            update_user_meta($uid, 'shiva_2fa_method', 'email');
            update_user_meta($uid, 'shiva_2fa_enabled', '1');
            delete_user_meta($uid, 'shiva_2fa_pending_secret');
            delete_user_meta($uid, 'shiva_2fa_pending_method');
            self::append_audit($uid, '2fa_enabled', 'user', (string) $uid, 'Enabled Email two-factor authentication for email login');

            return new WP_REST_Response([
                'enabled' => true,
                'method'  => 'email',
                'message' => 'Email Two-Factor Authentication is now ON for email & password logins.',
            ], 200);
        }

        $pending_secret = (string) get_user_meta($uid, 'shiva_2fa_pending_secret', true);
        if ($pending_secret === '') {
            return new WP_REST_Response(['message' => 'Start authenticator setup first before verifying a code.'], 400);
        }
        if (!self::verify_totp_code($pending_secret, $code, $uid, true)) {
            return new WP_REST_Response(['message' => 'Invalid 6-digit authenticator code. Please try again.'], 400);
        }

        update_user_meta($uid, 'shiva_2fa_secret', $pending_secret);
        update_user_meta($uid, 'shiva_2fa_method', 'totp');
        update_user_meta($uid, 'shiva_2fa_enabled', '1');
        delete_user_meta($uid, 'shiva_2fa_pending_secret');
        delete_user_meta($uid, 'shiva_2fa_pending_method');
        self::append_audit($uid, '2fa_enabled', 'user', (string) $uid, 'Enabled Authenticator App two-factor authentication for email login');

        return new WP_REST_Response([
            'enabled' => true,
            'method'  => 'totp',
            'message' => 'Authenticator App Two-Factor Authentication is now ON for email & password logins.',
        ], 200);
    }

    public static function disable_two_factor(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }
        $params = $req->get_json_params() ?: [];
        $code = trim((string) ($params['code'] ?? ''));
        $password = (string) ($params['password'] ?? ($params['currentPassword'] ?? ''));

        $state = self::get_user_2fa_state($user->ID);
        $verified = false;
        if ($code !== '') {
            if ($state['method'] === 'email') {
                $verified = self::verify_email_otp($user->ID, $code, 'disable');
            } elseif ($state['secret'] !== '') {
                $verified = self::verify_totp_code($state['secret'], $code, $user->ID, true);
            }
        }
        if (!$verified && $password !== '' && self::verify_wp_user_password($user, $password)) {
            $verified = true;
        }
        if (!$verified) {
            $hint = $state['method'] === 'email'
                ? 'Enter the 6-digit email verification code or your current password to turn off 2FA.'
                : 'Enter your 6-digit authenticator code or current password to turn off 2FA.';
            return new WP_REST_Response(['message' => $hint], 401);
        }

        update_user_meta($user->ID, 'shiva_2fa_enabled', '0');
        delete_user_meta($user->ID, 'shiva_2fa_method');
        delete_user_meta($user->ID, 'shiva_2fa_secret');
        delete_user_meta($user->ID, 'shiva_2fa_pending_secret');
        delete_user_meta($user->ID, 'shiva_2fa_pending_method');
        delete_user_meta($user->ID, 'shiva_2fa_last_step');
        delete_transient("shiva_2fa_email_otp_{$user->ID}_disable");
        self::append_audit($user->ID, '2fa_disabled', 'user', (string) $user->ID, 'Disabled two-factor authentication');

        return new WP_REST_Response([
            'enabled' => false,
            'method'  => 'totp',
            'message' => 'Two-factor authentication has been turned OFF.',
        ], 200);
    }

    public static function register_subscriber(WP_REST_Request $req): WP_REST_Response {
        $params = $req->get_json_params() ?: [];
        $raw_username = trim((string) ($params['username'] ?? ''));
        $raw_display_name = sanitize_text_field((string) ($params['displayName'] ?? $raw_username));
        $username = sanitize_user($raw_username, true);
        $email = sanitize_email((string) ($params['email'] ?? ''));
        $password = (string) ($params['password'] ?? '');

        if (strlen($username) < 2 || strlen($username) > 50) {
            return new WP_REST_Response(['message' => 'Username must contain 2-50 valid letters, numbers, or symbols.'], 400);
        }
        if (!is_email($email)) {
            return new WP_REST_Response(['message' => 'A valid email address is required.'], 400);
        }
        if (strlen($password) < 6 || strlen($password) > 128) {
            return new WP_REST_Response(['message' => 'Password must be at least 6 characters.'], 400);
        }
        if (username_exists($username)) {
            return new WP_REST_Response(['message' => 'This username is already taken.'], 409);
        }
        if (email_exists($email)) {
            return new WP_REST_Response(['message' => 'An account with this email already exists.'], 409);
        }

        // Always assign 'subscriber' role regardless of client payload
        $user_id = wp_insert_user([
            'user_login'   => $username,
            'user_email'   => $email,
            'user_pass'    => $password,
            'display_name' => $raw_display_name !== '' ? $raw_display_name : $username,
            'role'         => 'subscriber',
        ]);

        if (is_wp_error($user_id)) {
            return new WP_REST_Response(['message' => $user_id->get_error_message()], 400);
        }

        $new_user = get_userdata((int) $user_id);
        if ($new_user instanceof WP_User && !in_array('subscriber', (array) $new_user->roles, true)) {
            $new_user->set_role('subscriber');
        }
        update_user_meta($user_id, 'cwm_writer_status', '');
        update_user_meta($user_id, 'cwm_user_status', 'active');
        update_user_meta($user_id, 'shiva_has_local_password', '1');
        if (function_exists('wp_new_user_notification')) {
            wp_new_user_notification($user_id, null, 'both');
        }
        self::append_audit($user_id, 'register_subscriber', 'user', (string) $user_id, 'Registered new subscriber account');

        wp_set_current_user((int) $user_id);
        $token = self::issue_user_token((int) $user_id, 'email_password', $req);
        $me_res = self::get_me();
        $me_data = $me_res->get_data();
        $me_data['token'] = $token;
        return new WP_REST_Response($me_data, 201);
    }

    public static function get_me(): WP_REST_Response {
        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }
        if (self::is_suspended($user->ID)) {
            return new WP_REST_Response([
                'code'    => 'cwm_account_suspended',
                'message' => 'This account is suspended under Content Writer Manager rules.',
            ], 403);
        }
        $writer_status = (string) get_user_meta($user->ID, 'cwm_writer_status', true);
        $user_status = (string) get_user_meta($user->ID, 'cwm_user_status', true) ?: 'active';
        $rej_type = (string) get_user_meta($user->ID, 'cwm_rejection_type', true);
        $rej_expires = (int) get_user_meta($user->ID, 'cwm_rejection_expires', true);
        $role_meta = self::raw_role_meta($user);
        $avatar_url = self::resolve_user_avatar_url((int) $user->ID, (string) $user->user_email);
        $custom_avatar_meta = trim((string) get_user_meta($user->ID, '_shiva_avatar_url', true));
        $avatar_source = (string) get_user_meta($user->ID, '_shiva_avatar_source', true);
        $combined_sessions = self::build_combined_user_sessions((int) $user->ID);
        $two_fa = self::get_user_2fa_state((int) $user->ID);
        $has_local_pw = get_user_meta($user->ID, 'shiva_has_local_password', true) !== '0';

        return new WP_REST_Response([
            'id'                  => (int) $user->ID,
            'username'            => $user->user_login,
            'displayName'         => $user->display_name,
            'firstName'           => (string) get_user_meta($user->ID, 'first_name', true),
            'lastName'            => (string) get_user_meta($user->ID, 'last_name', true),
            'bio'                 => (string) get_user_meta($user->ID, 'description', true),
            'photoURL'            => $avatar_url,
            'avatarUrl'           => $avatar_url,
            'hasCustomAvatar'     => ($avatar_url !== '' && ($custom_avatar_meta !== '' || $avatar_source !== 'google')),
            'avatarSource'        => $avatar_source ?: ($avatar_url !== '' ? 'site' : 'none'),
            'email'               => $user->user_email,
            'role'                => self::resolved_role($user),
            'wpRoleRaw'           => $role_meta['wpRoleRaw'],
            'wpRoleLabel'         => $role_meta['wpRoleLabel'],
            'wpRoles'             => array_values((array) $user->roles),
            'capabilities'        => self::user_capabilities($user),
            'cwmWriterStatus'     => $writer_status ?: 'none',
            'cwmUserStatus'       => $user_status,
            'cwmControlled'       => true,
            'cwmRejectionType'    => $rej_type ?: null,
            'cwmRejectionDays'    => (int) get_user_meta($user->ID, 'cwm_rejection_days', true) ?: null,
            'cwmRejectionExpires' => $rej_expires ?: null,
            'cwmRejectionReason'  => (string) get_user_meta($user->ID, 'cwm_rejection_reason', true) ?: null,
            'cwmApprovalNote'     => (string) get_user_meta($user->ID, 'cwm_approval_note', true) ?: null,
            'currentSid'          => self::$current_sid ?: self::get_current_wp_session_sid((int) $user->ID),
            'activeDevicesCount'  => count($combined_sessions),
            'twoFactorEnabled'    => $two_fa['enabled'],
            'twoFactorMethod'     => $two_fa['method'],
            'hasLocalPassword'    => $has_local_pw,
            'seoPlugin'           => defined('RANK_MATH_VERSION') ? 'rank_math' : 'standard',
            'connectorVersion'    => self::VERSION,
            'xmlRpc'              => 'disabled',
            'xmlRpcDisabled'      => true,
        ], 200);
    }

    private static function extract_plugin_local_avatar_url(int $user_id): string {
        global $wpdb;
        foreach (['simple_local_avatar', 'basic_user_avatar'] as $meta_key) {
            $val = get_user_meta($user_id, $meta_key, true);
            if (is_array($val)) {
                foreach (['full', '192', '96', 'media_id'] as $k) {
                    if (!empty($val[$k])) {
                        if (is_numeric($val[$k])) {
                            $att = wp_get_attachment_url((int) $val[$k]);
                            if (is_string($att) && $att !== '') {
                                return set_url_scheme($att, 'https');
                            }
                        } elseif (is_string($val[$k]) && str_starts_with($val[$k], 'http')) {
                            return set_url_scheme($val[$k], 'https');
                        }
                    }
                }
            }
        }
        $wpua_keys = ['wp_user_avatar', 'author_profile_picture', 'profile_picture'];
        if (isset($wpdb->prefix)) {
            $wpua_keys[] = $wpdb->prefix . 'user_avatar';
        }
        foreach ($wpua_keys as $key) {
            $raw = get_user_meta($user_id, $key, true);
            if (is_numeric($raw) && (int) $raw > 0) {
                $att = wp_get_attachment_url((int) $raw);
                if (is_string($att) && $att !== '') {
                    return set_url_scheme($att, 'https');
                }
            } elseif (is_string($raw) && trim($raw) !== '' && str_starts_with(trim($raw), 'http')) {
                return set_url_scheme(trim($raw), 'https');
            }
        }
        return '';
    }

    private static function has_real_gravatar(string $email): bool {
        $clean = strtolower(trim($email));
        if ($clean === '' || !is_email($clean)) {
            return false;
        }
        $hash = md5($clean);
        $cache_key = 'shiva_grav_' . substr($hash, 0, 24);
        $cached = get_transient($cache_key);
        if ($cached === 'yes') {
            return true;
        }
        if ($cached === 'no') {
            return false;
        }
        $res = wp_remote_head("https://www.gravatar.com/avatar/{$hash}?d=404", [
            'timeout'     => 2,
            'redirection' => 2,
        ]);
        $code = is_wp_error($res) ? 0 : (int) wp_remote_retrieve_response_code($res);
        $exists = ($code === 200);
        if ($code === 200 || $code === 404) {
            set_transient($cache_key, $exists ? 'yes' : 'no', DAY_IN_SECONDS);
        }
        return $exists;
    }

    private static function resolve_user_avatar_url(int $user_id, string $email = ''): string {
        if ($user_id > 0) {
            $custom = trim((string) get_user_meta($user_id, '_shiva_avatar_url', true));
            if ($custom !== '' && str_starts_with($custom, 'https://')) {
                return $custom;
            }
            $plugin_avatar = self::extract_plugin_local_avatar_url($user_id);
            if ($plugin_avatar !== '') {
                return $plugin_avatar;
            }
            if ($email === '') {
                $u = get_userdata($user_id);
                if ($u instanceof WP_User) {
                    $email = (string) $u->user_email;
                }
            }
        }
        if ($email !== '' && self::has_real_gravatar($email)) {
            $fallback = get_avatar_url($email, ['size' => 192, 'default' => '404']);
            if (is_string($fallback) && str_starts_with($fallback, 'https://')) {
                return $fallback;
            }
        }
        return '';
    }

    public static function filter_custom_avatar_url(string $url, $id_or_email, array $args): string {
        $user_id = 0;
        if (is_numeric($id_or_email)) {
            $user_id = (int) $id_or_email;
        } elseif ($id_or_email instanceof WP_User) {
            $user_id = (int) $id_or_email->ID;
        } elseif ($id_or_email instanceof WP_Comment) {
            $user_id = (int) $id_or_email->user_id;
        } elseif (is_string($id_or_email) && is_email($id_or_email)) {
            $u = get_user_by('email', $id_or_email);
            if ($u instanceof WP_User) {
                $user_id = (int) $u->ID;
            }
        }
        if ($user_id > 0) {
            $custom = trim((string) get_user_meta($user_id, '_shiva_avatar_url', true));
            if ($custom !== '' && str_starts_with($custom, 'https://')) {
                return $custom;
            }
        }
        return $url;
    }

    public static function update_profile(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }

        $params = $req->get_json_params() ?: [];
        $display_name = sanitize_text_field((string) ($params['displayName'] ?? $user->display_name));
        $display_name = trim(preg_replace('/\s+/', ' ', $display_name) ?? '');

        if (strlen($display_name) < 2 || strlen($display_name) > 80) {
            return new WP_REST_Response(['message' => 'Display name must be between 2 and 80 characters.'], 400);
        }

        $first_name = isset($params['firstName'])
            ? substr(sanitize_text_field((string) $params['firstName']), 0, 60)
            : (string) get_user_meta($user->ID, 'first_name', true);
        $last_name = isset($params['lastName'])
            ? substr(sanitize_text_field((string) $params['lastName']), 0, 60)
            : (string) get_user_meta($user->ID, 'last_name', true);
        $bio = isset($params['bio'])
            ? substr(sanitize_textarea_field((string) $params['bio']), 0, 600)
            : (string) get_user_meta($user->ID, 'description', true);

        $updated = wp_update_user([
            'ID'           => $user->ID,
            'display_name' => $display_name,
            'first_name'   => $first_name,
            'last_name'    => $last_name,
            'description'  => $bio,
        ]);

        if (is_wp_error($updated)) {
            return new WP_REST_Response(['message' => $updated->get_error_message()], 400);
        }

        if (isset($params['photoURL'])) {
            $raw_photo = trim((string) $params['photoURL']);
            if ($raw_photo === '') {
                delete_user_meta($user->ID, '_shiva_avatar_url');
                delete_user_meta($user->ID, '_shiva_avatar_source');
            } elseif (str_starts_with($raw_photo, 'https://') && strlen($raw_photo) <= 500) {
                update_user_meta($user->ID, '_shiva_avatar_url', esc_url_raw($raw_photo));
                $src = sanitize_key((string) ($params['avatarSource'] ?? 'custom'));
                update_user_meta($user->ID, '_shiva_avatar_source', $src ?: 'custom');
            }
        }

        self::append_audit($user->ID, 'update_profile', 'user', (string) $user->ID, 'Updated profile details');
        return self::get_me();
    }

    public static function upload_profile_avatar(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0) {
            return new WP_REST_Response(['message' => 'Authentication required.'], 401);
        }

        $files = $req->get_file_params();
        if (empty($files['file'])) {
            return new WP_REST_Response(['message' => 'Missing profile photo file.'], 400);
        }

        $file = $files['file'];
        if ((int) ($file['size'] ?? 0) > 5 * 1024 * 1024) {
            return new WP_REST_Response(['message' => 'Profile photo exceeds 5 MB upload limit.'], 413);
        }

        $allowed_mimes = ['jpg|jpeg|jpe' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif'];
        $checked = wp_check_filetype_and_ext($file['tmp_name'], $file['name'], $allowed_mimes);
        if (empty($checked['type']) || !in_array($checked['type'], array_values($allowed_mimes), true)) {
            return new WP_REST_Response(['message' => 'Only JPEG, PNG, WebP, and GIF images are allowed.'], 415);
        }

        if (function_exists('finfo_open') && !empty($file['tmp_name'])) {
            $finfo = finfo_open(FILEINFO_MIME_TYPE);
            $real_mime = $finfo ? finfo_file($finfo, $file['tmp_name']) : false;
            if ($finfo) {
                finfo_close($finfo);
            }
            if ($real_mime && !in_array($real_mime, array_values($allowed_mimes), true)) {
                return new WP_REST_Response(['message' => 'Rejected file whose binary signature does not match an allowed image format.'], 415);
            }
        }

        require_once ABSPATH . 'wp-admin/includes/image.php';
        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/media.php';

        $uploaded = wp_handle_upload($file, ['test_form' => false, 'mimes' => $allowed_mimes]);
        if (!is_array($uploaded) || !empty($uploaded['error']) || empty($uploaded['url'])) {
            return new WP_REST_Response(['message' => (string) ($uploaded['error'] ?? 'Failed to store profile photo.')], 400);
        }

        $avatar_url = set_url_scheme((string) $uploaded['url'], 'https');
        if (!empty($uploaded['file'])) {
            $attachment_id = wp_insert_attachment([
                'post_mime_type' => $checked['type'],
                'post_title'     => sanitize_text_field("Avatar {$user->display_name}"),
                'post_status'    => 'inherit',
                'post_author'    => $user->ID,
            ], $uploaded['file']);
            if (!is_wp_error($attachment_id)) {
                $meta = wp_generate_attachment_metadata($attachment_id, $uploaded['file']);
                if (is_array($meta)) {
                    wp_update_attachment_metadata($attachment_id, $meta);
                }
                $att_url = wp_get_attachment_url($attachment_id);
                if (is_string($att_url) && $att_url !== '') {
                    $avatar_url = set_url_scheme($att_url, 'https');
                }
            }
        }

        update_user_meta($user->ID, '_shiva_avatar_url', esc_url_raw($avatar_url));
        update_user_meta($user->ID, '_shiva_avatar_source', 'uploaded');
        self::append_audit($user->ID, 'upload_avatar', 'user', (string) $user->ID, 'Updated profile avatar');

        $me_res = self::get_me();
        $data = $me_res->get_data();
        $data['photoURL'] = $avatar_url;
        $data['avatarUrl'] = $avatar_url;
        $data['hasCustomAvatar'] = true;
        $data['avatarSource'] = 'uploaded';
        return new WP_REST_Response($data, 201);
    }

    private static function format_comment(WP_Comment $comment): array {
        $author_uid = (int) $comment->user_id;
        $role_label = null;
        if ($author_uid > 0) {
            $author_user = get_userdata($author_uid);
            if ($author_user instanceof WP_User) {
                $resolved = self::resolved_role($author_user);
                if ($resolved !== 'subscriber') {
                    $meta = self::raw_role_meta($author_user);
                    $role_label = $meta['wpRoleLabel'];
                }
            }
        }
        $avatar_url = self::resolve_user_avatar_url($author_uid, (string) $comment->comment_author_email);
        $raw_date = $comment->comment_date_gmt && $comment->comment_date_gmt !== '0000-00-00 00:00:00'
            ? $comment->comment_date_gmt . 'Z'
            : $comment->comment_date;

        return [
            'id'              => (int) $comment->comment_ID,
            'postId'          => (int) $comment->comment_post_ID,
            'parentId'        => (int) $comment->comment_parent,
            'authorId'        => $author_uid > 0 ? $author_uid : null,
            'authorName'      => html_entity_decode(wp_strip_all_tags((string) ($comment->comment_author ?: 'Reader')), ENT_QUOTES, 'UTF-8'),
            'authorAvatarUrl' => $avatar_url,
            'authorRoleLabel' => $role_label,
            'content'         => html_entity_decode(wp_strip_all_tags((string) $comment->comment_content), ENT_QUOTES, 'UTF-8'),
            'date'            => str_replace(' ', 'T', $raw_date),
            'status'          => 'approved',
        ];
    }

    public static function list_post_comments(WP_REST_Request $req): WP_REST_Response {
        $post_id = absint($req->get_param('id'));
        $post = get_post($post_id);
        if (!$post || $post->post_type !== 'post' || $post->post_status !== 'publish') {
            return new WP_REST_Response(['message' => 'Published article not found.'], 404);
        }

        $comments = get_comments([
            'post_id' => $post_id,
            'status'  => 'approve',
            'orderby' => 'comment_date_gmt',
            'order'   => 'DESC',
            'number'  => 100,
        ]);

        $items = [];
        if (is_array($comments)) {
            foreach ($comments as $c) {
                if ($c instanceof WP_Comment) {
                    $items[] = self::format_comment($c);
                }
            }
        }

        return new WP_REST_Response([
            'comments' => $items,
            'total'    => count($items),
        ], 200);
    }

    public static function create_post_comment(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0) {
            return new WP_REST_Response(['message' => 'Only logged-in users can post a comment.'], 401);
        }

        $post_id = absint($req->get_param('id'));
        $post = get_post($post_id);
        if (!$post || $post->post_type !== 'post' || $post->post_status !== 'publish') {
            return new WP_REST_Response(['message' => 'Published article not found.'], 404);
        }

        $rate_key = 'shiva_cms_cmt_' . $user->ID;
        $recent = (int) get_transient($rate_key);
        if ($recent >= 6) {
            return new WP_REST_Response(['message' => 'Too many comments submitted too quickly. Please wait a minute.'], 429);
        }

        $params = $req->get_json_params() ?: [];
        $content = trim(wp_strip_all_tags((string) ($params['content'] ?? '')));
        if (strlen($content) < 2 || strlen($content) > 2000) {
            return new WP_REST_Response(['message' => 'Comment must be between 2 and 2000 characters.'], 400);
        }

        $parent_id = absint($params['parentId'] ?? 0);
        if ($parent_id > 0) {
            $parent_comment = get_comment($parent_id);
            if (!$parent_comment || (int) $parent_comment->comment_post_ID !== $post_id) {
                $parent_id = 0;
            }
        }

        $author_name = trim((string) ($user->display_name ?: $user->user_login ?: 'Shiva Blog Reader'));
        $comment_id = wp_insert_comment([
            'comment_post_ID'      => $post_id,
            'comment_author'       => sanitize_text_field($author_name),
            'comment_author_email' => sanitize_email((string) $user->user_email),
            'comment_content'      => sanitize_textarea_field($content),
            'comment_parent'       => $parent_id,
            'user_id'              => $user->ID,
            'comment_approved'     => 1,
            'comment_date_gmt'     => gmdate('Y-m-d H:i:s'),
        ]);

        if (!$comment_id) {
            return new WP_REST_Response(['message' => 'Unable to save comment right now.'], 500);
        }

        set_transient($rate_key, $recent + 1, MINUTE_IN_SECONDS);
        self::append_audit($user->ID, 'post_comment', 'post', (string) $post_id, 'Published comment on article');

        $saved = get_comment((int) $comment_id);
        return new WP_REST_Response([
            'comment' => $saved instanceof WP_Comment ? self::format_comment($saved) : null,
        ], 201);
    }

    public static function get_writer_application(): WP_REST_Response {
        $user = wp_get_current_user();
        $user_id = $user->ID;
        $role = self::resolved_role($user);
        $writer_status = (string) get_user_meta($user_id, 'cwm_writer_status', true) ?: 'none';
        $user_status = self::is_suspended($user_id) ? 'suspended' : ((string) get_user_meta($user_id, 'cwm_user_status', true) ?: 'active');
        $rej_type = (string) get_user_meta($user_id, 'cwm_rejection_type', true) ?: null;
        $rej_expires = (int) get_user_meta($user_id, 'cwm_rejection_expires', true) ?: null;

        $can_apply = !in_array($role, ['editor', 'administrator', 'author', 'content_writer', 'content_writer_manager'], true)
            && $user_status !== 'suspended'
            && $writer_status !== 'pending'
            && $writer_status !== 'approved'
            && !($writer_status === 'rejected' && $rej_type === 'permanent')
            && !($writer_status === 'rejected' && $rej_expires && time() < $rej_expires);

        return new WP_REST_Response([
            'role'             => $role,
            'cwmWriterStatus'  => $writer_status,
            'cwmUserStatus'    => $user_status,
            'canApply'         => $can_apply,
            'rejectionType'    => $rej_type,
            'rejectionDays'    => (int) get_user_meta($user_id, 'cwm_rejection_days', true) ?: null,
            'rejectionExpires' => $rej_expires,
            'rejectionReason'  => (string) get_user_meta($user_id, 'cwm_rejection_reason', true) ?: null,
            'approvalNote'     => (string) get_user_meta($user_id, 'cwm_approval_note', true) ?: null,
            'application'      => [
                'full_name'         => (string) get_user_meta($user_id, 'cwm_full_name', true),
                'phone'             => (string) get_user_meta($user_id, 'cwm_phone', true),
                'location'          => (string) get_user_meta($user_id, 'cwm_location', true),
                'articles_per_week' => (string) get_user_meta($user_id, 'cwm_articles_per_week', true),
                'working_hours'     => (string) get_user_meta($user_id, 'cwm_working_hours', true),
                'employment_type'   => (string) get_user_meta($user_id, 'cwm_employment_type', true),
                'experience'        => (string) get_user_meta($user_id, 'cwm_experience', true),
                'samples'           => (string) get_user_meta($user_id, 'cwm_samples', true),
                'application_date'  => (string) get_user_meta($user_id, 'cwm_application_date', true),
            ],
        ], 200);
    }

    public static function submit_writer_application(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        $user_id = $user->ID;
        $role = self::resolved_role($user);

        if (in_array($role, ['editor', 'administrator', 'content_writer_manager', 'author', 'content_writer'], true)) {
            return new WP_REST_Response(['message' => 'Your current role already has CMS authoring access.'], 400);
        }

        $existing_status = (string) get_user_meta($user_id, 'cwm_writer_status', true);
        if ($existing_status === 'pending') {
            return new WP_REST_Response(['message' => 'Your writer application is already pending review.'], 409);
        }
        if ($existing_status === 'approved') {
            return new WP_REST_Response(['message' => 'Your writer application is already approved.'], 409);
        }

        if ($existing_status === 'rejected') {
            $rej_type = (string) get_user_meta($user_id, 'cwm_rejection_type', true);
            if ($rej_type === 'permanent') {
                return new WP_REST_Response(['message' => 'Your application was permanently rejected. You cannot re-apply.'], 403);
            }
            $expires = (int) get_user_meta($user_id, 'cwm_rejection_expires', true);
            if ($expires > 0 && time() < $expires) {
                $days_left = (int) ceil(($expires - time()) / DAY_IN_SECONDS);
                return new WP_REST_Response(['message' => "You can re-apply after {$days_left} day(s)."], 403);
            }
        }

        $params = $req->get_json_params() ?: [];
        $required = [
            'full_name'         => 'Full Name',
            'phone'             => 'Phone',
            'location'          => 'Location',
            'articles_per_week' => 'Articles per week',
            'working_hours'     => 'Working hours',
            'employment_type'   => 'Employment type',
            'experience'        => 'Experience',
        ];
        foreach ($required as $field => $label) {
            if (empty($params[$field]) || !is_string($params[$field]) || trim($params[$field]) === '') {
                return new WP_REST_Response(['message' => "{$label} is required."], 400);
            }
        }

        $meta = [
            'cwm_writer_status'     => 'pending',
            'cwm_full_name'         => sanitize_text_field((string) $params['full_name']),
            'cwm_phone'             => sanitize_text_field((string) $params['phone']),
            'cwm_location'          => sanitize_text_field((string) $params['location']),
            'cwm_articles_per_week' => sanitize_text_field((string) $params['articles_per_week']),
            'cwm_working_hours'     => sanitize_text_field((string) $params['working_hours']),
            'cwm_employment_type'   => sanitize_text_field((string) $params['employment_type']),
            'cwm_experience'        => sanitize_textarea_field((string) $params['experience']),
            'cwm_samples'           => sanitize_textarea_field((string) ($params['samples'] ?? '')),
            'cwm_application_date'  => current_time('mysql'),
        ];

        foreach ($meta as $k => $v) {
            update_user_meta($user_id, $k, $v);
        }

        delete_user_meta($user_id, 'cwm_rejection_type');
        delete_user_meta($user_id, 'cwm_rejection_days');
        delete_user_meta($user_id, 'cwm_rejection_expires');
        delete_user_meta($user_id, 'cwm_rejection_reason');
        delete_user_meta($user_id, 'cwm_rejection_note');

        self::append_audit($user_id, 'cwm_apply_writer', 'user', (string) $user_id, 'Submitted CWM writer application');

        return new WP_REST_Response([
            'submitted'       => true,
            'cwmWriterStatus' => 'pending',
            'message'         => 'Writer application submitted and awaiting administrator review.',
        ], 200);
    }

    public static function render_writer_apply_shortcode(): string {
        if (!is_user_logged_in()) {
            $login_url = wp_login_url(get_permalink() ?: home_url('/'));
            return '<div style="padding:16px;border:1px solid #e2e8f0;border-radius:12px;background:#fff7ed;">'
                . '<strong>Content Writer Application</strong><p style="margin:8px 0;">Please sign in with your Subscriber account to apply as a Content Writer.</p>'
                . '<a href="' . esc_url($login_url) . '" style="display:inline-block;padding:8px 16px;background:#d1881f;color:#0f172a;border-radius:8px;text-decoration:none;font-weight:700;">Sign In to Apply</a>'
                . '</div>';
        }

        $user = wp_get_current_user();
        $user_id = $user->ID;
        $status = (string) get_user_meta($user_id, 'cwm_writer_status', true) ?: 'none';
        $user_status = (string) get_user_meta($user_id, 'cwm_user_status', true) ?: 'active';
        $role = self::resolved_role($user);

        if ($user_status === 'suspended') {
            return '<div style="padding:16px;border:1px solid #fecaca;border-radius:12px;background:#fef2f2;color:#991b1b;">Your account is currently suspended and cannot submit writer applications.</div>';
        }
        if (in_array($role, ['editor', 'administrator', 'author', 'content_writer', 'content_writer_manager'], true) || $status === 'approved') {
            return '<div style="padding:16px;border:1px solid #bbf7d0;border-radius:12px;background:#f0fdf4;color:#166534;">You already have writer publishing privileges (' . esc_html($role) . ').</div>';
        }
        if ($status === 'pending') {
            return '<div style="padding:16px;border:1px solid #fde68a;border-radius:12px;background:#fffbeb;color:#92400e;">Your Content Writer application is currently <strong>pending review</strong>.</div>';
        }

        $nonce = wp_create_nonce('wp_rest');
        $endpoint = esc_url_raw(rest_url(self::NAMESPACE_V1 . '/writer-apply'));
        $full_name = esc_attr((string) (get_user_meta($user_id, 'cwm_full_name', true) ?: $user->display_name));

        ob_start();
        ?>
        <form id="shiva-writer-apply-form" style="max-width:640px;padding:20px;border:1px solid #e2e8f0;border-radius:14px;background:#ffffff;">
            <h3 style="margin-top:0;">Apply to Become a Content Writer</h3>
            <p style="font-size:13px;color:#475569;">Current role: <strong><?php echo esc_html($role); ?></strong></p>
            <div style="display:grid;gap:12px;">
                <input type="text" name="full_name" required placeholder="Full Name *" value="<?php echo $full_name; ?>" style="padding:10px;border:1px solid #cbd5e1;border-radius:8px;" />
                <input type="tel" name="phone" required placeholder="Phone Number *" style="padding:10px;border:1px solid #cbd5e1;border-radius:8px;" />
                <input type="text" name="location" required placeholder="Location (City / District) *" style="padding:10px;border:1px solid #cbd5e1;border-radius:8px;" />
                <select name="articles_per_week" style="padding:10px;border:1px solid #cbd5e1;border-radius:8px;">
                    <option value="1-2">1-2 articles / week</option>
                    <option value="3-5" selected>3-5 articles / week</option>
                    <option value="5-10">5-10 articles / week</option>
                    <option value="10+">10+ articles / week</option>
                </select>
                <select name="working_hours" style="padding:10px;border:1px solid #cbd5e1;border-radius:8px;">
                    <option value="1-2 hours/day">1-2 hours/day</option>
                    <option value="2-4 hours/day" selected>2-4 hours/day</option>
                    <option value="4-6 hours/day">4-6 hours/day</option>
                    <option value="Full-time">Full-time</option>
                </select>
                <select name="employment_type" style="padding:10px;border:1px solid #cbd5e1;border-radius:8px;">
                    <option value="Freelance" selected>Freelance</option>
                    <option value="Part-time">Part-time</option>
                    <option value="Full-time">Full-time</option>
                </select>
                <textarea name="experience" required rows="3" placeholder="Writing Experience &amp; Topics *" style="padding:10px;border:1px solid #cbd5e1;border-radius:8px;"></textarea>
                <textarea name="samples" rows="2" placeholder="Sample Article Links (Optional)" style="padding:10px;border:1px solid #cbd5e1;border-radius:8px;"></textarea>
                <button type="submit" style="padding:10px 18px;background:#d1881f;color:#0f172a;border:none;border-radius:8px;font-weight:700;cursor:pointer;">Submit Writer Application</button>
                <div id="shiva-writer-apply-msg" style="font-size:13px;"></div>
            </div>
        </form>
        <script>
        (function(){
            var form = document.getElementById('shiva-writer-apply-form');
            var msg = document.getElementById('shiva-writer-apply-msg');
            if (!form) return;
            form.addEventListener('submit', function(e){
                e.preventDefault();
                msg.textContent = 'Submitting...';
                var data = {};
                new FormData(form).forEach(function(v, k){ data[k] = v; });
                fetch(<?php echo wp_json_encode($endpoint); ?>, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': <?php echo wp_json_encode($nonce); ?> },
                    body: JSON.stringify(data)
                }).then(function(r){ return r.json().then(function(j){ return { ok: r.ok, body: j }; }); })
                .then(function(res){
                    msg.style.color = res.ok ? '#166534' : '#991b1b';
                    msg.textContent = res.body.message || (res.ok ? 'Submitted!' : 'Submission failed.');
                    if (res.ok) form.reset();
                }).catch(function(){
                    msg.style.color = '#991b1b';
                    msg.textContent = 'Network error submitting application.';
                });
            });
        })();
        </script>
        <?php
        return (string) ob_get_clean();
    }

    public static function render_user_profile_cwm_fields(WP_User $user): void {
        if (!current_user_can('edit_user', $user->ID)) {
            return;
        }
        $writer_status = (string) get_user_meta($user->ID, 'cwm_writer_status', true) ?: 'none';
        $user_status = (string) get_user_meta($user->ID, 'cwm_user_status', true) ?: 'active';
        $app_date = (string) get_user_meta($user->ID, 'cwm_application_date', true);
        echo '<h2>Content Writer Manager (Shiva Blog CMS)</h2>';
        echo '<table class="form-table" role="presentation"><tbody>';
        echo '<tr><th>Writer Status</th><td><code>' . esc_html($writer_status) . '</code></td></tr>';
        echo '<tr><th>Account Status</th><td><code>' . esc_html($user_status) . '</code></td></tr>';
        if ($app_date !== '') {
            echo '<tr><th>Application Date</th><td>' . esc_html($app_date) . '</td></tr>';
            echo '<tr><th>Phone / Location</th><td>' . esc_html((string) get_user_meta($user->ID, 'cwm_phone', true)) . ' · ' . esc_html((string) get_user_meta($user->ID, 'cwm_location', true)) . '</td></tr>';
        }
        echo '</tbody></table>';

        echo self::render_security_panel_html($user, true);
    }

    public static function render_account_security_shortcode(): string {
        if (!is_user_logged_in()) {
            $login_url = wp_login_url(get_permalink() ?: home_url('/'));
            return '<div style="padding:18px;border:1px solid #e2e8f0;border-radius:14px;background:#fff7ed;">'
                . '<strong>Account Security &amp; Logged-In Devices</strong>'
                . '<p style="margin:8px 0;">Sign in to manage Two-Factor Authentication, active device sessions, and login history.</p>'
                . '<a href="' . esc_url($login_url) . '" style="display:inline-block;padding:8px 16px;background:#d1881f;color:#0f172a;border-radius:8px;text-decoration:none;font-weight:700;">Sign In</a>'
                . '</div>';
        }
        $user = wp_get_current_user();
        if (!($user instanceof WP_User) || $user->ID <= 0) {
            return '';
        }
        return self::render_security_panel_html($user, false);
    }

    private static function render_security_panel_html(WP_User $user, bool $is_admin_context): string {
        $target_id = (int) $user->ID;
        $is_self = ($target_id === get_current_user_id());
        $two_fa = self::get_user_2fa_state($target_id);
        $online_summary = self::compute_user_online_summary($target_id);
        $sessions = $online_summary['activeSessions'];
        $current_wp_sid = $is_self ? self::get_current_wp_session_sid($target_id) : null;
        $history = get_user_meta($target_id, 'cwm_login_history', true);
        if (!is_array($history)) {
            $history = [];
        }
        $history = array_slice($history, 0, 20);
        $nonce = wp_create_nonce('shiva_profile_security_nonce');
        $ajax_url = admin_url('admin-ajax.php');
        $masked_email = self::mask_email((string) $user->user_email);
        $panel_id = 'shiva-sec-panel-' . $target_id;

        ob_start();
        ?>
        <div id="<?php echo esc_attr($panel_id); ?>" class="shiva-security-panel" style="margin:24px 0;padding:20px;background:#fff;border:1px solid #dcdcde;border-radius:12px;max-width:960px;box-sizing:border-box;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;padding-bottom:14px;border-bottom:1px solid #e2e8f0;">
                <div>
                    <h2 style="margin:0;font-size:18px;color:#0f172a;">Account Security, Logged-In Devices &amp; Login History</h2>
                    <p style="margin:4px 0 0;font-size:13px;color:#64748b;">
                        Synced automatically between the Shiva Blog website and mobile/web apps.
                    </p>
                </div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                    <span style="padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:<?php echo $online_summary['isOnline'] ? '#dcfce7' : '#f1f5f9'; ?>;color:<?php echo $online_summary['isOnline'] ? '#166534' : '#475569'; ?>;">
                        <?php echo $online_summary['isOnline'] ? 'Online Now' : 'Offline'; ?>
                    </span>
                    <span style="padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:<?php echo $two_fa['enabled'] ? '#fef3c7' : '#f1f5f9'; ?>;color:<?php echo $two_fa['enabled'] ? '#92400e' : '#475569'; ?>;">
                        2FA: <?php echo $two_fa['enabled'] ? ($two_fa['method'] === 'email' ? 'ON (Email Code)' : 'ON (Authenticator App)') : 'OFF'; ?>
                    </span>
                </div>
            </div>

            <div class="shiva-sec-notice" style="display:none;margin-top:14px;padding:10px 14px;border-radius:8px;font-size:13px;font-weight:600;"></div>

            <!-- Two-Factor Authentication Card -->
            <div style="margin-top:18px;padding:16px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px;">
                    <div>
                        <h3 style="margin:0;font-size:15px;color:#0f172a;">Two-Factor Authentication (Optional)</h3>
                        <p style="margin:4px 0 0;font-size:12px;color:#475569;">
                            Protect email &amp; password sign-ins on the website and apps using either an <strong>Authenticator App</strong> or a <strong>6-digit Email Code</strong> (<?php echo esc_html($masked_email); ?>). Google Sign-In skips 2FA automatically.
                        </p>
                    </div>
                </div>

                <?php if ($is_self): ?>
                    <div style="margin-top:14px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                        <button type="button" class="button shiva-sec-btn" data-action="setup_totp" style="padding:7px 14px;border-radius:8px;cursor:pointer;font-weight:600;">
                            <?php echo ($two_fa['enabled'] && $two_fa['method'] === 'totp') ? 'Reset Authenticator App Key' : 'Use Authenticator App (TOTP)'; ?>
                        </button>
                        <button type="button" class="button shiva-sec-btn" data-action="setup_email" style="padding:7px 14px;border-radius:8px;cursor:pointer;font-weight:600;">
                            <?php echo ($two_fa['enabled'] && $two_fa['method'] === 'email') ? 'Re-verify Email Code 2FA' : 'Use Email Verification Code'; ?>
                        </button>
                        <?php if ($two_fa['enabled']): ?>
                            <button type="button" class="button shiva-sec-toggle-disable" style="padding:7px 14px;border-radius:8px;cursor:pointer;color:#b91c1c;border-color:#fca5a5;">
                                Turn Off 2FA
                            </button>
                        <?php endif; ?>
                    </div>

                    <!-- Setup Panel (hidden until setup button clicked) -->
                    <div class="shiva-sec-setup-box" style="display:none;margin-top:14px;padding:14px;background:#fff;border:1px solid #cbd5e1;border-radius:8px;">
                        <div class="shiva-sec-totp-area" style="display:none;margin-bottom:12px;">
                            <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#0f172a;">Scan QR code in Google Authenticator, Microsoft Authenticator, or Authy:</p>
                            <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;">
                                <img class="shiva-sec-qr-img" src="" alt="2FA QR Code" style="width:150px;height:150px;border:1px solid #e2e8f0;border-radius:8px;background:#fff;padding:4px;" />
                                <div>
                                    <div style="font-size:12px;color:#64748b;margin-bottom:4px;">Manual Setup Key:</div>
                                    <code class="shiva-sec-manual-key" style="display:inline-block;padding:6px 10px;background:#f1f5f9;border-radius:6px;font-size:13px;font-weight:700;letter-spacing:0.06em;"></code>
                                </div>
                            </div>
                        </div>
                        <div class="shiva-sec-email-area" style="display:none;margin-bottom:10px;">
                            <p class="shiva-sec-email-hint" style="margin:0;font-size:13px;color:#0f172a;"></p>
                        </div>
                        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                            <input type="text" class="shiva-sec-enable-code" inputmode="numeric" maxlength="6" placeholder="Enter 6-digit code" style="padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px;width:180px;font-size:14px;" />
                            <button type="button" class="button button-primary shiva-sec-confirm-enable" style="padding:8px 16px;border-radius:8px;cursor:pointer;font-weight:700;">Verify &amp; Turn On</button>
                            <button type="button" class="button shiva-sec-resend-setup" style="display:none;padding:8px 12px;border-radius:8px;cursor:pointer;">Resend Email Code</button>
                        </div>
                    </div>

                    <!-- Disable Panel -->
                    <?php if ($two_fa['enabled']): ?>
                        <div class="shiva-sec-disable-box" style="display:none;margin-top:14px;padding:14px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">
                            <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#991b1b;">
                                Confirm disabling Two-Factor Authentication with <?php echo $two_fa['method'] === 'email' ? 'an email verification code or your current password' : 'your 6-digit authenticator code or current password'; ?>:
                            </p>
                            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                                <?php if ($two_fa['method'] === 'email'): ?>
                                    <button type="button" class="button shiva-sec-send-disable-otp" style="padding:7px 12px;border-radius:8px;cursor:pointer;">Send Email Code</button>
                                <?php endif; ?>
                                <input type="text" class="shiva-sec-disable-code" inputmode="numeric" maxlength="6" placeholder="6-digit code (optional)" style="padding:7px 10px;border:1px solid #fca5a5;border-radius:8px;width:165px;" />
                                <input type="password" class="shiva-sec-disable-pass" placeholder="Or current password" style="padding:7px 10px;border:1px solid #fca5a5;border-radius:8px;width:190px;" />
                                <button type="button" class="button shiva-sec-confirm-disable" style="padding:7px 14px;border-radius:8px;background:#dc2626;color:#fff;border:none;cursor:pointer;font-weight:700;">Confirm Turn Off</button>
                            </div>
                        </div>
                    <?php endif; ?>
                <?php elseif ($two_fa['enabled'] && current_user_can('edit_user', $target_id)): ?>
                    <div style="margin-top:12px;">
                        <button type="button" class="button shiva-sec-admin-disable-2fa" style="padding:7px 14px;border-radius:8px;color:#b91c1c;border-color:#fca5a5;cursor:pointer;">
                            Admin Reset / Disable User 2FA
                        </button>
                    </div>
                <?php endif; ?>
            </div>

            <!-- Active Sessions & Logged-In Devices -->
            <div style="margin-top:18px;padding:16px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">
                    <div>
                        <h3 style="margin:0;font-size:15px;color:#0f172a;">Logged-In Devices &amp; Active Sessions (<?php echo (int) count($sessions); ?>)</h3>
                        <p style="margin:3px 0 0;font-size:12px;color:#64748b;">Includes both website browser sessions and mobile/web app sessions.</p>
                    </div>
                    <?php if (!empty($sessions)): ?>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                            <?php if ($is_self && count($sessions) > 1): ?>
                                <button type="button" class="button shiva-sec-revoke-others" style="padding:6px 12px;border-radius:8px;cursor:pointer;">Sign Out Other Devices</button>
                            <?php endif; ?>
                            <button type="button" class="button shiva-sec-revoke-all" style="padding:6px 12px;border-radius:8px;cursor:pointer;color:#b91c1c;border-color:#fca5a5;">Sign Out All Devices</button>
                        </div>
                    <?php endif; ?>
                </div>

                <?php if (empty($sessions)): ?>
                    <p style="margin:0;font-size:13px;color:#64748b;">No active device sessions recorded right now.</p>
                <?php else: ?>
                    <div style="display:flex;flex-direction:column;gap:8px;">
                        <?php foreach ($sessions as $s):
                            $sid = (string) ($s['sid'] ?? '');
                            $is_cur = $current_wp_sid !== null && $sid !== '' && hash_equals($current_wp_sid, $sid);
                            $created_ts = !empty($s['createdAt']) ? strtotime((string) $s['createdAt']) : 0;
                            $active_ts = !empty($s['lastActiveAt']) ? strtotime((string) $s['lastActiveAt']) : 0;
                            $src_label = (($s['source'] ?? 'app') === 'web') ? 'Website' : 'App';
                        ?>
                            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px;background:#fff;border:1px solid <?php echo $is_cur ? '#d97706' : '#e2e8f0'; ?>;border-radius:8px;">
                                <div>
                                    <div style="font-size:13px;font-weight:700;color:#0f172a;">
                                        <?php echo esc_html((string) ($s['deviceName'] ?? 'Device')); ?>
                                        <span style="margin-left:6px;padding:2px 7px;font-size:11px;border-radius:999px;background:#eff6ff;color:#1d4ed8;"><?php echo esc_html($src_label); ?></span>
                                        <?php if ($is_cur): ?>
                                            <span style="margin-left:4px;padding:2px 7px;font-size:11px;border-radius:999px;background:#fef3c7;color:#92400e;">Current Session</span>
                                        <?php endif; ?>
                                    </div>
                                    <div style="font-size:12px;color:#64748b;margin-top:3px;">
                                        Platform: <?php echo esc_html(strtoupper((string) ($s['platform'] ?? 'unknown'))); ?>
                                        · Method: <?php echo esc_html((string) ($s['authMethod'] ?? 'email_password')); ?>
                                        · IP: <?php echo esc_html((string) ($s['ipMasked'] ?? 'Unknown')); ?>
                                    </div>
                                    <div style="font-size:11px;color:#94a3b8;margin-top:2px;">
                                        Signed in: <?php echo $created_ts ? esc_html(wp_date('M j, Y g:i A', $created_ts)) : '—'; ?>
                                        · Last active: <?php echo $active_ts ? esc_html(human_time_diff($active_ts, time()) . ' ago') : '—'; ?>
                                    </div>
                                </div>
                                <button type="button" class="button shiva-sec-revoke-one" data-sid="<?php echo esc_attr($sid); ?>" style="padding:6px 12px;border-radius:8px;cursor:pointer;">
                                    Sign Out
                                </button>
                            </div>
                        <?php endforeach; ?>
                    </div>
                <?php endif; ?>
            </div>

            <!-- Login History -->
            <div style="margin-top:18px;padding:16px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">
                <h3 style="margin:0 0 10px;font-size:15px;color:#0f172a;">Recent Login History (Last <?php echo (int) count($history); ?>)</h3>
                <?php if (empty($history)): ?>
                    <p style="margin:0;font-size:13px;color:#64748b;">No login history recorded yet.</p>
                <?php else: ?>
                    <div style="overflow-x:auto;">
                        <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0;border-radius:8px;font-size:12px;">
                            <thead>
                                <tr style="background:#f1f5f9;text-align:left;color:#334155;">
                                    <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">Date &amp; Time</th>
                                    <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">Device</th>
                                    <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">Source</th>
                                    <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">Method</th>
                                    <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">IP</th>
                                    <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                <?php foreach ($history as $item):
                                    $ts_raw = (string) ($item['timestamp'] ?? ($item['time'] ?? ''));
                                    $ts = $ts_raw !== '' ? strtotime($ts_raw) : 0;
                                    $ip_masked = (string) ($item['ip_masked'] ?? self::mask_ip_value((string) ($item['ip'] ?? '')));
                                    $src = ((string) ($item['source'] ?? 'app')) === 'web' ? 'Website' : 'App';
                                    $am = (string) ($item['auth_method'] ?? 'email_password');
                                ?>
                                    <tr>
                                        <td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;color:#0f172a;white-space:nowrap;">
                                            <?php echo $ts ? esc_html(wp_date('M j, Y g:i A', $ts)) : esc_html((string) ($item['time'] ?? '—')); ?>
                                        </td>
                                        <td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;color:#0f172a;">
                                            <?php echo esc_html((string) ($item['device'] ?? 'Device')); ?>
                                            <?php if (!empty($item['new_device'])): ?>
                                                <span style="margin-left:4px;padding:1px 6px;font-size:10px;border-radius:999px;background:#fef3c7;color:#92400e;font-weight:700;">New</span>
                                            <?php endif; ?>
                                        </td>
                                        <td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;color:#475569;"><?php echo esc_html($src); ?></td>
                                        <td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;color:#475569;"><?php echo esc_html(ucwords(str_replace('_', ' ', $am))); ?></td>
                                        <td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;color:#64748b;"><?php echo esc_html($ip_masked ?: 'Unknown'); ?></td>
                                        <td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;color:#166534;font-weight:600;"><?php echo esc_html(ucfirst((string) ($item['status'] ?? 'success'))); ?></td>
                                    </tr>
                                <?php endforeach; ?>
                            </tbody>
                        </table>
                    </div>
                <?php endif; ?>
            </div>
        </div>

        <script>
        (function(){
            var root = document.getElementById(<?php echo wp_json_encode($panel_id); ?>);
            if (!root) return;
            var ajaxUrl = <?php echo wp_json_encode($ajax_url); ?>;
            var nonce = <?php echo wp_json_encode($nonce); ?>;
            var targetId = <?php echo (int) $target_id; ?>;
            var pendingMethod = 'totp';
            var notice = root.querySelector('.shiva-sec-notice');

            function showMsg(text, ok) {
                if (!notice) return;
                notice.style.display = 'block';
                notice.style.background = ok ? '#f0fdf4' : '#fef2f2';
                notice.style.color = ok ? '#166534' : '#991b1b';
                notice.style.border = ok ? '1px solid #bbf7d0' : '1px solid #fecaca';
                notice.textContent = text;
            }

            function postSec(mode, extra) {
                var fd = new FormData();
                fd.append('action', 'shiva_profile_security');
                fd.append('nonce', nonce);
                fd.append('target_user_id', String(targetId));
                fd.append('mode', mode);
                if (extra) {
                    Object.keys(extra).forEach(function(k){
                        if (extra[k] !== undefined && extra[k] !== null) {
                            fd.append(k, String(extra[k]));
                        }
                    });
                }
                return fetch(ajaxUrl, { method: 'POST', credentials: 'same-origin', body: fd })
                    .then(function(r){ return r.json(); });
            }

            root.querySelectorAll('.shiva-sec-btn').forEach(function(btn){
                btn.addEventListener('click', function(){
                    var act = btn.getAttribute('data-action');
                    pendingMethod = (act === 'setup_email') ? 'email' : 'totp';
                    showMsg('Preparing verification...', true);
                    postSec(act).then(function(res){
                        if (!res || !res.success) {
                            showMsg((res && res.data && res.data.message) || 'Could not start setup.', false);
                            return;
                        }
                        var d = res.data || {};
                        var box = root.querySelector('.shiva-sec-setup-box');
                        var totpArea = root.querySelector('.shiva-sec-totp-area');
                        var emailArea = root.querySelector('.shiva-sec-email-area');
                        var resendBtn = root.querySelector('.shiva-sec-resend-setup');
                        if (box) box.style.display = 'block';
                        if (pendingMethod === 'totp') {
                            if (totpArea) totpArea.style.display = 'block';
                            if (emailArea) emailArea.style.display = 'none';
                            if (resendBtn) resendBtn.style.display = 'none';
                            var qr = root.querySelector('.shiva-sec-qr-img');
                            var key = root.querySelector('.shiva-sec-manual-key');
                            if (qr && d.otpauthUrl) {
                                qr.src = 'https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=' + encodeURIComponent(d.otpauthUrl);
                            }
                            if (key) key.textContent = d.secret || '';
                        } else {
                            if (totpArea) totpArea.style.display = 'none';
                            if (emailArea) emailArea.style.display = 'block';
                            if (resendBtn) resendBtn.style.display = 'inline-block';
                            var hint = root.querySelector('.shiva-sec-email-hint');
                            if (hint) hint.textContent = d.message || 'Verification code sent to your email.';
                        }
                        showMsg(d.message || 'Ready to verify.', true);
                    }).catch(function(){ showMsg('Network error starting setup.', false); });
                });
            });

            var confirmEnable = root.querySelector('.shiva-sec-confirm-enable');
            if (confirmEnable) {
                confirmEnable.addEventListener('click', function(){
                    var codeEl = root.querySelector('.shiva-sec-enable-code');
                    var code = codeEl ? codeEl.value.trim() : '';
                    if (!code) { showMsg('Enter the 6-digit verification code.', false); return; }
                    postSec('enable_2fa', { code: code, method: pendingMethod }).then(function(res){
                        if (!res || !res.success) {
                            showMsg((res && res.data && res.data.message) || 'Verification failed.', false);
                            return;
                        }
                        showMsg((res.data && res.data.message) || '2FA enabled.', true);
                        setTimeout(function(){ window.location.reload(); }, 700);
                    }).catch(function(){ showMsg('Network error verifying 2FA.', false); });
                });
            }

            var resendSetup = root.querySelector('.shiva-sec-resend-setup');
            if (resendSetup) {
                resendSetup.addEventListener('click', function(){
                    postSec('setup_email').then(function(res){
                        showMsg((res && res.data && res.data.message) || (res && res.success ? 'Code resent.' : 'Wait before resending.'), Boolean(res && res.success));
                    }).catch(function(){ showMsg('Network error.', false); });
                });
            }

            var toggleDisable = root.querySelector('.shiva-sec-toggle-disable');
            var disableBox = root.querySelector('.shiva-sec-disable-box');
            if (toggleDisable && disableBox) {
                toggleDisable.addEventListener('click', function(){
                    disableBox.style.display = disableBox.style.display === 'none' ? 'block' : 'none';
                });
            }

            var sendDisableOtp = root.querySelector('.shiva-sec-send-disable-otp');
            if (sendDisableOtp) {
                sendDisableOtp.addEventListener('click', function(){
                    postSec('send_disable_code').then(function(res){
                        showMsg((res && res.data && res.data.message) || (res && res.success ? 'Email code sent.' : 'Failed to send code.'), Boolean(res && res.success));
                    }).catch(function(){ showMsg('Network error.', false); });
                });
            }

            var confirmDisable = root.querySelector('.shiva-sec-confirm-disable');
            if (confirmDisable) {
                confirmDisable.addEventListener('click', function(){
                    var codeEl = root.querySelector('.shiva-sec-disable-code');
                    var passEl = root.querySelector('.shiva-sec-disable-pass');
                    postSec('disable_2fa', {
                        code: codeEl ? codeEl.value.trim() : '',
                        password: passEl ? passEl.value : ''
                    }).then(function(res){
                        if (!res || !res.success) {
                            showMsg((res && res.data && res.data.message) || 'Could not disable 2FA.', false);
                            return;
                        }
                        showMsg((res.data && res.data.message) || '2FA disabled.', true);
                        setTimeout(function(){ window.location.reload(); }, 700);
                    }).catch(function(){ showMsg('Network error.', false); });
                });
            }

            var adminDisable = root.querySelector('.shiva-sec-admin-disable-2fa');
            if (adminDisable) {
                adminDisable.addEventListener('click', function(){
                    postSec('disable_2fa', { admin_override: '1' }).then(function(res){
                        if (!res || !res.success) {
                            showMsg((res && res.data && res.data.message) || 'Failed to disable user 2FA.', false);
                            return;
                        }
                        showMsg((res.data && res.data.message) || 'User 2FA disabled.', true);
                        setTimeout(function(){ window.location.reload(); }, 700);
                    }).catch(function(){ showMsg('Network error.', false); });
                });
            }

            root.querySelectorAll('.shiva-sec-revoke-one').forEach(function(btn){
                btn.addEventListener('click', function(){
                    var sid = btn.getAttribute('data-sid') || '';
                    btn.disabled = true;
                    postSec('revoke_session', { sid: sid }).then(function(res){
                        if (!res || !res.success) {
                            btn.disabled = false;
                            showMsg((res && res.data && res.data.message) || 'Could not sign out device.', false);
                            return;
                        }
                        showMsg('Device signed out.', true);
                        setTimeout(function(){ window.location.reload(); }, 500);
                    }).catch(function(){ btn.disabled = false; showMsg('Network error.', false); });
                });
            });

            var revokeOthers = root.querySelector('.shiva-sec-revoke-others');
            if (revokeOthers) {
                revokeOthers.addEventListener('click', function(){
                    postSec('revoke_other_sessions').then(function(res){
                        if (!res || !res.success) {
                            showMsg((res && res.data && res.data.message) || 'Failed.', false);
                            return;
                        }
                        showMsg('Signed out other devices.', true);
                        setTimeout(function(){ window.location.reload(); }, 600);
                    }).catch(function(){ showMsg('Network error.', false); });
                });
            }

            var revokeAll = root.querySelector('.shiva-sec-revoke-all');
            if (revokeAll) {
                revokeAll.addEventListener('click', function(){
                    postSec('revoke_all_sessions').then(function(res){
                        if (!res || !res.success) {
                            showMsg((res && res.data && res.data.message) || 'Failed.', false);
                            return;
                        }
                        showMsg('Signed out all devices.', true);
                        setTimeout(function(){ window.location.reload(); }, 600);
                    }).catch(function(){ showMsg('Network error.', false); });
                });
            }
        })();
        </script>
        <?php
        return (string) ob_get_clean();
    }

    public static function ajax_profile_security(): void {
        if (!is_user_logged_in()) {
            wp_send_json_error(['message' => 'Authentication required.'], 401);
        }
        $nonce = sanitize_text_field((string) ($_POST['nonce'] ?? ''));
        if (!wp_verify_nonce($nonce, 'shiva_profile_security_nonce')) {
            wp_send_json_error(['message' => 'Security verification failed. Reload and try again.'], 403);
        }
        $current_id = get_current_user_id();
        if (self::is_suspended($current_id)) {
            wp_send_json_error(['message' => 'Account suspended.'], 403);
        }

        $target_id = absint($_POST['target_user_id'] ?? $current_id);
        if ($target_id <= 0) {
            $target_id = $current_id;
        }
        $is_self = ($target_id === $current_id);
        if (!$is_self && !current_user_can('edit_user', $target_id)) {
            wp_send_json_error(['message' => 'Unauthorized user access.'], 403);
        }
        $target_user = get_userdata($target_id);
        if (!($target_user instanceof WP_User)) {
            wp_send_json_error(['message' => 'User not found.'], 404);
        }

        $mode = sanitize_key((string) ($_POST['mode'] ?? ''));
        if (in_array($mode, ['setup_totp', 'setup_email', 'enable_2fa', 'send_disable_code'], true) && !$is_self) {
            wp_send_json_error(['message' => '2FA secrets and codes can only be configured by the account owner.'], 403);
        }

        switch ($mode) {
            case 'setup_totp':
                $secret = self::generate_totp_secret();
                update_user_meta($target_id, 'shiva_2fa_pending_secret', $secret);
                update_user_meta($target_id, 'shiva_2fa_pending_method', 'totp');
                $site_name = wp_specialchars_decode((string) get_option('blogname'), ENT_QUOTES) ?: 'Shiva Blog';
                $issuer = rawurlencode($site_name);
                $account = rawurlencode($target_user->user_email ?: $target_user->user_login);
                $otpauth_url = "otpauth://totp/{$issuer}:{$account}?secret={$secret}&issuer={$issuer}&digits=6&period=30";
                wp_send_json_success([
                    'method'     => 'totp',
                    'secret'     => $secret,
                    'otpauthUrl' => $otpauth_url,
                    'message'    => 'Scan the QR code with your authenticator app and enter the 6-digit code.',
                ]);
                return;

            case 'setup_email':
                $sent = self::send_email_otp($target_user, 'setup');
                if (is_wp_error($sent)) {
                    wp_send_json_error(['message' => $sent->get_error_message()], 400);
                }
                update_user_meta($target_id, 'shiva_2fa_pending_method', 'email');
                $masked = self::mask_email((string) $target_user->user_email);
                wp_send_json_success([
                    'method'      => 'email',
                    'emailMasked' => $masked,
                    'message'     => "Verification code sent to {$masked}. Enter it below to turn on Email 2FA.",
                ]);
                return;

            case 'enable_2fa':
                $code = sanitize_text_field((string) ($_POST['code'] ?? ''));
                $method = sanitize_key((string) ($_POST['method'] ?? 'totp'));
                if ($method === 'email') {
                    if (!self::verify_email_otp($target_id, $code, 'setup')) {
                        wp_send_json_error(['message' => 'Invalid or expired 6-digit email code.'], 400);
                    }
                    update_user_meta($target_id, 'shiva_2fa_method', 'email');
                    update_user_meta($target_id, 'shiva_2fa_enabled', '1');
                    delete_user_meta($target_id, 'shiva_2fa_pending_secret');
                    delete_user_meta($target_id, 'shiva_2fa_pending_method');
                    self::append_audit($current_id, '2fa_enabled', 'user', (string) $target_id, 'Enabled Email 2FA via website profile');
                    wp_send_json_success(['message' => 'Email Two-Factor Authentication is now ON.']);
                    return;
                }
                $pending_secret = (string) get_user_meta($target_id, 'shiva_2fa_pending_secret', true);
                if ($pending_secret === '' || !self::verify_totp_code($pending_secret, $code, $target_id, true)) {
                    wp_send_json_error(['message' => 'Invalid 6-digit authenticator code.'], 400);
                }
                update_user_meta($target_id, 'shiva_2fa_secret', $pending_secret);
                update_user_meta($target_id, 'shiva_2fa_method', 'totp');
                update_user_meta($target_id, 'shiva_2fa_enabled', '1');
                delete_user_meta($target_id, 'shiva_2fa_pending_secret');
                delete_user_meta($target_id, 'shiva_2fa_pending_method');
                self::append_audit($current_id, '2fa_enabled', 'user', (string) $target_id, 'Enabled Authenticator App 2FA via website profile');
                wp_send_json_success(['message' => 'Authenticator App Two-Factor Authentication is now ON.']);
                return;

            case 'send_disable_code':
                $sent = self::send_email_otp($target_user, 'disable');
                if (is_wp_error($sent)) {
                    wp_send_json_error(['message' => $sent->get_error_message()], 400);
                }
                $masked = self::mask_email((string) $target_user->user_email);
                wp_send_json_success(['message' => "Disable verification code sent to {$masked}."]);
                return;

            case 'disable_2fa':
                $admin_override = !$is_self && current_user_can('edit_user', $target_id) && !empty($_POST['admin_override']);
                if (!$admin_override) {
                    $code = sanitize_text_field((string) ($_POST['code'] ?? ''));
                    $password = (string) wp_unslash($_POST['password'] ?? '');
                    $state = self::get_user_2fa_state($target_id);
                    $ok = false;
                    if ($code !== '') {
                        $ok = $state['method'] === 'email'
                            ? self::verify_email_otp($target_id, $code, 'disable')
                            : ($state['secret'] !== '' && self::verify_totp_code($state['secret'], $code, $target_id, true));
                    }
                    if (!$ok && $password !== '' && self::verify_wp_user_password($target_user, $password)) {
                        $ok = true;
                    }
                    if (!$ok) {
                        wp_send_json_error(['message' => 'Invalid verification code or current password.'], 401);
                    }
                }
                update_user_meta($target_id, 'shiva_2fa_enabled', '0');
                delete_user_meta($target_id, 'shiva_2fa_method');
                delete_user_meta($target_id, 'shiva_2fa_secret');
                delete_user_meta($target_id, 'shiva_2fa_pending_secret');
                delete_user_meta($target_id, 'shiva_2fa_pending_method');
                delete_user_meta($target_id, 'shiva_2fa_last_step');
                delete_transient("shiva_2fa_email_otp_{$target_id}_disable");
                self::append_audit($current_id, '2fa_disabled', 'user', (string) $target_id, 'Disabled 2FA via website profile');
                wp_send_json_success(['message' => 'Two-Factor Authentication has been turned OFF.']);
                return;

            case 'revoke_session':
                $sid = sanitize_text_field((string) ($_POST['sid'] ?? ''));
                if ($sid === '') {
                    wp_send_json_error(['message' => 'Missing session ID.'], 400);
                }
                if (str_starts_with($sid, 'wp_')) {
                    self::revoke_wp_verifier($target_id, substr($sid, 3));
                } else {
                    self::revoke_single_session($target_id, $sid);
                }
                self::append_audit($current_id, 'profile_revoke_session', 'user', (string) $target_id, "Signed out session {$sid} from website profile");
                wp_send_json_success(['message' => 'Device signed out.']);
                return;

            case 'revoke_other_sessions':
                $keep = $is_self ? (self::get_current_wp_session_sid($target_id) ?? '') : '';
                self::revoke_other_sessions($target_id, $keep);
                self::append_audit($current_id, 'profile_revoke_other_sessions', 'user', (string) $target_id, 'Signed out other devices from website profile');
                wp_send_json_success(['message' => 'Signed out all other devices.']);
                return;

            case 'revoke_all_sessions':
                self::revoke_all_sessions($target_id);
                self::append_audit($current_id, 'profile_revoke_all_sessions', 'user', (string) $target_id, 'Signed out all devices from website profile');
                wp_send_json_success(['message' => 'Signed out all devices.']);
                return;

            default:
                wp_send_json_error(['message' => 'Unsupported security action.'], 400);
        }
    }

    public static function enforce_wp_login_2fa($user, $username, $password) {
        if (
            self::$bypass_wp_login_2fa
            || !($user instanceof WP_User)
            || (defined('REST_REQUEST') && REST_REQUEST)
            || (defined('DOING_AJAX') && DOING_AJAX)
            || (defined('XMLRPC_REQUEST') && XMLRPC_REQUEST)
            || isset($_GET['loginSocial'])
            || did_action('nsl_login')
        ) {
            return $user;
        }
        if (self::is_suspended($user->ID)) {
            return $user;
        }
        $state = self::get_user_2fa_state($user->ID);
        if (!$state['enabled']) {
            return $user;
        }
        if ($state['method'] === 'email') {
            $sent = self::send_email_otp($user, 'login');
            if (is_wp_error($sent)) {
                return $sent;
            }
        }
        $redirect_raw = (string) ($_REQUEST['redirect_to'] ?? admin_url('profile.php'));
        $challenge_token = self::issue_2fa_challenge_token($user->ID, 'wp_login_2fa', [
            'method'      => $state['method'],
            'remember'    => !empty($_POST['rememberme']),
            'redirect_to' => esc_url_raw($redirect_raw),
        ]);
        self::render_wp_login_2fa_screen($user, $challenge_token, $state['method']);
        exit;
    }

    public static function handle_wp_login_2fa_submission(): void {
        if (!isset($_POST['shiva_2fa_challenge'])) {
            return;
        }
        $challenge = sanitize_text_field((string) wp_unslash($_POST['shiva_2fa_challenge']));
        $claims = self::verify_2fa_challenge_claims($challenge, 'wp_login_2fa');
        if (!$claims) {
            self::render_wp_login_2fa_screen(null, '', 'totp', 'Your verification session expired. Please sign in again.');
            exit;
        }
        $user = get_userdata((int) $claims['sub']);
        if (!($user instanceof WP_User) || self::is_suspended($user->ID)) {
            self::render_wp_login_2fa_screen(null, '', 'totp', 'Unable to verify this account.');
            exit;
        }
        $state = self::get_user_2fa_state($user->ID);
        $method = $state['method'];
        if (!$state['enabled']) {
            self::$bypass_wp_login_2fa = true;
            wp_set_auth_cookie($user->ID, !empty($claims['remember']));
            wp_set_current_user($user->ID);
            do_action('wp_login', $user->user_login, $user);
            wp_safe_redirect(!empty($claims['redirect_to']) ? (string) $claims['redirect_to'] : admin_url('profile.php'));
            exit;
        }

        if (isset($_POST['shiva_2fa_resend']) && $method === 'email') {
            $sent = self::send_email_otp($user, 'login');
            if (is_wp_error($sent)) {
                self::render_wp_login_2fa_screen($user, $challenge, $method, $sent->get_error_message());
            } else {
                $masked = self::mask_email((string) $user->user_email);
                self::render_wp_login_2fa_screen($user, $challenge, $method, '', "A new 6-digit verification code was sent to {$masked}.");
            }
            exit;
        }

        $ip_hash = substr(hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown') . '|wp2fa'), 0, 20);
        $rate_key = 'shiva_cms_wp2fa_fail_' . $ip_hash;
        $fails = (int) get_transient($rate_key);
        if ($fails >= 8) {
            self::render_wp_login_2fa_screen($user, $challenge, $method, 'Too many failed verification attempts. Try again in 15 minutes.');
            exit;
        }

        $code = sanitize_text_field((string) wp_unslash($_POST['shiva_2fa_code'] ?? ''));
        $valid = $method === 'email'
            ? self::verify_email_otp($user->ID, $code, 'login')
            : self::verify_totp_code($state['secret'], $code, $user->ID, true);

        if (!$valid) {
            set_transient($rate_key, $fails + 1, 15 * MINUTE_IN_SECONDS);
            self::render_wp_login_2fa_screen($user, $challenge, $method, 'Invalid or expired 6-digit verification code.');
            exit;
        }

        delete_transient($rate_key);
        self::$bypass_wp_login_2fa = true;
        wp_set_auth_cookie($user->ID, !empty($claims['remember']));
        wp_set_current_user($user->ID);
        do_action('wp_login', $user->user_login, $user);
        self::append_audit($user->ID, 'wp_login_2fa_verified', 'user', (string) $user->ID, "Completed website {$method} 2FA sign-in");
        $dest = !empty($claims['redirect_to']) ? (string) $claims['redirect_to'] : admin_url('profile.php');
        wp_safe_redirect($dest);
        exit;
    }

    private static function render_wp_login_2fa_screen(
        ?WP_User $user,
        string $challenge_token,
        string $method,
        string $error_msg = '',
        string $info_msg = ''
    ): void {
        $wp_err = $error_msg !== '' ? new WP_Error('shiva_2fa_error', $error_msg) : null;
        if (function_exists('login_header')) {
            login_header('Two-Factor Verification', '', $wp_err);
        } else {
            echo '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Two-Factor Verification</title></head><body style="font-family:sans-serif;background:#f0f0f1;padding:40px 16px;"><div style="max-width:360px;margin:0 auto;background:#fff;padding:24px;border:1px solid #c3c4c7;">';
        }
        if ($info_msg !== '') {
            echo '<p class="message">' . esc_html($info_msg) . '</p>';
        }
        if ($challenge_token === '' || !($user instanceof WP_User)) {
            echo '<p><a href="' . esc_url(wp_login_url()) . '">&larr; Back to Sign In</a></p>';
        } else {
            $masked = self::mask_email((string) $user->user_email);
            $prompt = $method === 'email'
                ? "Enter the 6-digit verification code sent to {$masked}."
                : 'Enter the 6-digit code from your authenticator app.';
            ?>
            <form method="post" action="<?php echo esc_url(site_url('wp-login.php', 'login_post')); ?>">
                <input type="hidden" name="shiva_2fa_challenge" value="<?php echo esc_attr($challenge_token); ?>" />
                <p style="margin-bottom:14px;font-size:13px;line-height:1.5;color:#3c434a;">
                    <?php echo esc_html($prompt); ?>
                </p>
                <p>
                    <label for="shiva_2fa_code">Verification Code</label>
                    <input type="text" name="shiva_2fa_code" id="shiva_2fa_code" class="input" value="" size="20" inputmode="numeric" maxlength="6" autocomplete="one-time-code" autofocus required />
                </p>
                <p class="submit" style="display:flex;gap:8px;align-items:center;justify-content:space-between;">
                    <input type="submit" name="wp-submit" class="button button-primary button-large" value="Verify &amp; Sign In" />
                </p>
            </form>
            <?php if ($method === 'email'): ?>
                <form method="post" action="<?php echo esc_url(site_url('wp-login.php', 'login_post')); ?>" style="margin-top:10px;padding:12px 24px;">
                    <input type="hidden" name="shiva_2fa_challenge" value="<?php echo esc_attr($challenge_token); ?>" />
                    <input type="hidden" name="shiva_2fa_resend" value="1" />
                    <button type="submit" class="button" style="width:100%;">Resend Email Code</button>
                </form>
            <?php endif; ?>
            <p id="backtoblog" style="margin-top:10px;"><a href="<?php echo esc_url(wp_login_url()); ?>">&larr; Use a different account</a></p>
            <?php
        }
        if (function_exists('login_footer')) {
            login_footer();
        } else {
            echo '</div></body></html>';
        }
    }

    public static function get_dashboard(): WP_REST_Response {
        $user = wp_get_current_user();
        $is_reviewer = current_user_can('edit_others_posts') || self::resolved_role($user) === 'content_writer_manager';
        $args = [
            'post_type'           => 'post',
            'posts_per_page'      => 100,
            'post_status'         => ['publish', 'pending', 'draft', 'rejected', 'future', 'private'],
            'suppress_filters'    => true,
            'ignore_sticky_posts' => true,
        ];
        if (!$is_reviewer) {
            $args['author'] = $user->ID;
        }
        $query = new WP_Query($args);
        $counts = [
            'total'     => 0,
            'published' => 0,
            'pending'   => 0,
            'drafts'    => 0,
            'rejected'  => 0,
            'scheduled' => 0,
            'private'   => 0,
        ];
        foreach ($query->posts as $post) {
            $counts['total']++;
            if ($post->post_status === 'publish') {
                $counts['published']++;
            } elseif ($post->post_status === 'pending') {
                $counts['pending']++;
            } elseif ($post->post_status === 'rejected') {
                $counts['rejected']++;
            } elseif ($post->post_status === 'future') {
                $counts['scheduled']++;
            } elseif ($post->post_status === 'private') {
                $counts['private']++;
            } elseif ($post->post_status === 'draft') {
                $rej = get_post_meta($post->ID, '_shiva_rejection_reason', true) ?: get_post_meta($post->ID, '_shiva_cms_rejection_reason', true);
                if (!empty($rej)) {
                    $counts['rejected']++;
                } else {
                    $counts['drafts']++;
                }
            }
        }

        $recent = array_slice($query->posts, 0, 10);

        return new WP_REST_Response([
            'total'     => $counts['total'],
            'published' => $counts['published'],
            'pending'   => $counts['pending'],
            'drafts'    => $counts['drafts'],
            'rejected'  => $counts['rejected'],
            'scheduled' => $counts['scheduled'],
            'private'   => $counts['private'],
            'scope'     => $is_reviewer ? 'all' : 'author_only',
            'stats'     => $is_reviewer ? [
                'published' => $counts['published'],
                'pending'   => $counts['pending'],
                'draft'     => $counts['drafts'],
                'rejected'  => $counts['rejected'],
                'scheduled' => $counts['scheduled'],
                'private'   => $counts['private'],
            ] : [
                'mySubmissions' => $counts['total'],
            ],
            'recent'    => array_map([__CLASS__, 'format_post'], $recent),
        ], 200);
    }

    public static function list_articles(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        $page = max(1, (int) $req->get_param('page'));
        $per_page = max(1, min(100, (int) ($req->get_param('per_page') ?: 25)));
        $status_param = sanitize_key((string) $req->get_param('status'));

        $status_map = [
            'published' => ['publish'],
            'pending'   => ['pending'],
            'draft'     => ['draft'],
            'rejected'  => ['rejected', 'draft'],
            'scheduled' => ['future'],
            'private'   => ['private'],
        ];
        $post_statuses = $status_map[$status_param] ?? ['publish', 'pending', 'draft', 'rejected', 'future', 'private'];

        $allowed_orderby = ['modified', 'date', 'title', 'id'];
        $raw_orderby = strtolower((string) ($req->get_param('orderby') ?: 'modified'));
        $orderby = in_array($raw_orderby, $allowed_orderby, true)
            ? ($raw_orderby === 'id' ? 'ID' : $raw_orderby)
            : 'modified';

        $args = [
            'post_type'           => 'post',
            'paged'               => $page,
            'posts_per_page'      => $per_page,
            'post_status'         => $post_statuses,
            'orderby'             => $orderby,
            'order'               => strtoupper((string) $req->get_param('order')) === 'ASC' ? 'ASC' : 'DESC',
            'suppress_filters'    => true,
            'ignore_sticky_posts' => true,
        ];
        $is_reviewer = current_user_can('edit_others_posts') || self::resolved_role($user) === 'content_writer_manager';
        if (!$is_reviewer) {
            $args['author'] = $user->ID;
        } elseif ($author_filter = absint($req->get_param('author'))) {
            $args['author'] = $author_filter;
        }
        if ($search = sanitize_text_field((string) $req->get_param('search'))) {
            $args['s'] = $search;
        }
        if ($cat = absint($req->get_param('category'))) {
            $args['cat'] = $cat;
        }

        $q = new WP_Query($args);
        $items = [];
        foreach ($q->posts as $p) {
            $formatted = self::format_post($p);
            if ($status_param === 'rejected' && $formatted['status'] !== 'rejected') {
                continue;
            }
            $items[] = $formatted;
        }

        return new WP_REST_Response([
            'articles'   => $items,
            'total'      => (int) $q->found_posts,
            'totalPages' => (int) $q->max_num_pages,
        ], 200);
    }

    public static function get_article(WP_REST_Request $req): WP_REST_Response {
        $post_id = absint($req->get_param('id'));
        $post = get_post($post_id);
        if (!$post || $post->post_type !== 'post') {
            return new WP_REST_Response(['message' => 'Article not found', 'error' => 'Article not found'], 404);
        }
        $user = wp_get_current_user();
        $is_reviewer = current_user_can('edit_others_posts') || self::resolved_role($user) === 'content_writer_manager';
        if ((int) $post->post_author !== $user->ID && !$is_reviewer) {
            return new WP_REST_Response(['message' => 'Forbidden: you can only view your own articles.'], 403);
        }
        return new WP_REST_Response(self::format_post($post), 200);
    }

    public static function upsert_article(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        $role = self::resolved_role($user);
        $is_reviewer = current_user_can('edit_others_posts') || $role === 'content_writer_manager';
        $can_edit_published = current_user_can('edit_published_posts') || $role === 'content_writer_manager';
        $post_id = absint($req->get_param('id'));
        $params = $req->get_json_params() ?: [];

        $existing = null;
        if ($post_id > 0) {
            $existing = get_post($post_id);
            if (!$existing || $existing->post_type !== 'post') {
                return new WP_REST_Response(['message' => 'Article not found'], 404);
            }
            if ((int) $existing->post_author !== $user->ID && !$is_reviewer) {
                return new WP_REST_Response(['message' => 'Forbidden: you can only edit your own articles.'], 403);
            }
            if ($existing->post_status === 'publish' && !$can_edit_published) {
                return new WP_REST_Response(['message' => 'Forbidden: your role cannot edit published articles.'], 403);
            }

            $current_rev = max(1, (int) get_post_meta($post_id, '_shiva_article_revision', true));
            if (isset($params['expectedRevision']) && is_numeric($params['expectedRevision'])) {
                $expected_rev = (int) $params['expectedRevision'];
                if ($current_rev > $expected_rev) {
                    return new WP_REST_Response([
                        'message'       => 'Revision conflict detected on server.',
                        'error'         => 'Revision conflict detected on server.',
                        'serverArticle' => self::format_post($existing),
                    ], 409);
                }
            }
        }

        $title = sanitize_text_field((string) ($params['title'] ?? ($existing ? $existing->post_title : '')));
        if ($title === '') {
            return new WP_REST_Response(['message' => 'Title is required', 'error' => 'Title is required'], 400);
        }

        $requested_status = (string) ($params['status'] ?? ($existing ? $existing->post_status : 'pending'));
        $wp_status = self::resolve_server_status($requested_status);

        $block_media_ids = [];
        $final_post_content = $existing ? $existing->post_content : '';
        if (isset($params['contentHtml'])) {
            $sanitized_content = self::sanitize_rich_html((string) $params['contentHtml']);
            $converted = self::convert_html_to_gutenberg_blocks($sanitized_content);
            $final_post_content = $converted['html'];
            $block_media_ids = $converted['mediaIds'];
        }

        $post_data = [
            'post_title'   => $title,
            'post_content' => $final_post_content,
            'post_excerpt' => isset($params['excerpt'])
                ? sanitize_textarea_field((string) $params['excerpt'])
                : ($existing ? $existing->post_excerpt : ''),
            'post_status'  => $wp_status,
            'post_type'    => 'post',
        ];

        if ($wp_status === 'future' && !empty($params['scheduledAt'])) {
            $ts = strtotime((string) $params['scheduledAt']);
            if ($ts !== false) {
                $gmt_date = gmdate('Y-m-d H:i:s', $ts);
                $post_data['post_date_gmt'] = $gmt_date;
                $post_data['post_date'] = get_date_from_gmt($gmt_date);
            }
        }

        // Content is already strictly sanitized via wp_kses_post() before Gutenberg block wrapping;
        // temporarily bypass content_save_pre kses so Author/Content Writer roles keep <!-- wp:... --> comments intact.
        $kses_removed = false;
        if (function_exists('kses_remove_filters')) {
            kses_remove_filters();
            $kses_removed = true;
        }
        try {
            if ($post_id > 0) {
                $post_data['ID'] = $post_id;
                $saved_id = wp_update_post($post_data, true);
            } else {
                $post_data['post_author'] = $user->ID;
                $saved_id = wp_insert_post($post_data, true);
            }
        } finally {
            if ($kses_removed && function_exists('kses_init_filters')) {
                kses_init_filters();
            }
        }

        if (is_wp_error($saved_id)) {
            return new WP_REST_Response(['message' => $saved_id->get_error_message()], 400);
        }

        foreach ($block_media_ids as $att_id) {
            $att = get_post((int) $att_id);
            if ($att && $att->post_type === 'attachment' && (int) $att->post_parent === 0) {
                wp_update_post(['ID' => (int) $att_id, 'post_parent' => (int) $saved_id]);
            }
        }

        $next_rev = $post_id > 0
            ? max(1, (int) get_post_meta($saved_id, '_shiva_article_revision', true)) + 1
            : 1;
        update_post_meta($saved_id, '_shiva_article_revision', (string) $next_rev);

        self::apply_taxonomies_and_seo($saved_id, $params);
        delete_post_meta($saved_id, '_shiva_rejection_reason');
        delete_post_meta($saved_id, '_shiva_cms_rejection_reason');

        $normalized_event_status = $wp_status === 'publish' ? 'published' : ($wp_status === 'future' ? 'scheduled' : $wp_status);
        $history_type = $post_id === 0
            ? ($wp_status === 'pending' ? 'submitted' : ($wp_status === 'publish' ? 'published' : 'created'))
            : ($wp_status === 'pending' && (!$existing || $existing->post_status !== 'pending')
                ? 'submitted'
                : ($wp_status === 'publish' && (!$existing || $existing->post_status !== 'publish') ? 'published' : 'updated'));
        self::append_submission_history(
            $saved_id,
            $history_type,
            $user->ID,
            $history_type === 'submitted'
                ? 'Submitted article for editorial review'
                : ($history_type === 'published' ? 'Published article to blog' : "Saved {$normalized_event_status} revision {$next_rev}"),
            $next_rev,
            $normalized_event_status
        );

        self::append_audit(
            $user->ID,
            $post_id > 0 ? 'update_article' : 'create_article',
            'article',
            (string) $saved_id,
            "Saved post ({$wp_status}, rev {$next_rev})"
        );

        if ($wp_status === 'pending' && (!$existing || $existing->post_status !== 'pending')) {
            self::record_cms_notification(
                'submitted',
                (int) $user->ID,
                'reviewer',
                (int) $saved_id,
                'Article submitted for review',
                "{$user->display_name} submitted \"{$title}\" for editorial review.",
                (int) $user->ID
            );
            self::dispatch_fcm(
                'vacancies',
                "New Submission: {$title}",
                'A contributor submitted an article for review.',
                $saved_id,
                get_permalink($saved_id) ?: home_url('/')
            );
        } elseif ($wp_status === 'publish' && (!$existing || $existing->post_status !== 'publish')) {
            $post_author_id = (int) get_post_field('post_author', $saved_id);
            self::record_cms_notification(
                'published',
                $post_author_id,
                'author',
                (int) $saved_id,
                'Article published',
                "\"{$title}\" is now published live on Shiva Blog.",
                (int) $user->ID
            );
            self::dispatch_fcm(
                'new_posts',
                $title,
                'Published on Shiva Blog',
                $saved_id,
                get_permalink($saved_id) ?: home_url('/')
            );
        }

        return new WP_REST_Response(self::format_post(get_post($saved_id)), $post_id > 0 ? 200 : 201);
    }

    public static function trash_article(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        $role = self::resolved_role($user);
        $can_delete_others = current_user_can('delete_others_posts') || $role === 'content_writer_manager';
        $can_delete_published = current_user_can('delete_published_posts') || $role === 'content_writer_manager';
        $post_id = absint($req->get_param('id'));
        $existing = get_post($post_id);
        if (!$existing || $existing->post_type !== 'post') {
            return new WP_REST_Response(['message' => 'Article not found'], 404);
        }
        if ((int) $existing->post_author !== $user->ID && !$can_delete_others) {
            return new WP_REST_Response(['message' => 'Forbidden: cannot delete another author\'s article.'], 403);
        }
        if ($existing->post_status === 'publish' && !$can_delete_published) {
            return new WP_REST_Response(['message' => 'Forbidden: your role cannot delete published articles.'], 403);
        }
        $trashed = wp_trash_post($post_id);
        if (!$trashed) {
            return new WP_REST_Response(['message' => 'Failed to move article to Trash.'], 500);
        }
        self::append_audit($user->ID, 'trash_article', 'article', (string) $post_id, 'Moved post to Trash');
        return new WP_REST_Response(['trashed' => true, 'id' => $post_id], 200);
    }

    public static function review_article(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        $post_id = absint($req->get_param('id'));
        $post = get_post($post_id);
        if (!$post || $post->post_type !== 'post') {
            return new WP_REST_Response(['message' => 'Article not found'], 404);
        }

        $params = $req->get_json_params() ?: [];
        $decision = sanitize_key((string) ($params['decision'] ?? ''));

        if (!in_array($decision, ['approve', 'approve_publish', 'reject', 'needs_revision'], true)) {
            return new WP_REST_Response(['message' => 'decision must be approve, approve_publish, reject, or needs_revision'], 400);
        }

        $next_status = match ($decision) {
            'approve', 'approve_publish' => 'publish',
            'reject'                     => 'rejected',
            'needs_revision'             => 'draft',
        };

        $next_rev = $current_rev + 1;
        wp_update_post(['ID' => $post_id, 'post_status' => $next_status]);
        update_post_meta($post_id, '_shiva_article_revision', (string) $next_rev);
        update_post_meta($post_id, '_shiva_reviewed_by', (string) $user->ID);
        update_post_meta($post_id, '_shiva_reviewed_at', gmdate('c'));

        $author_id = (int) $post->post_author;
        $title = $post->post_title !== '' ? $post->post_title : "Article #{$post_id}";

        if ($next_status === 'publish') {
            delete_post_meta($post_id, '_shiva_rejection_reason');
            delete_post_meta($post_id, '_shiva_cms_rejection_reason');
            self::append_submission_history($post_id, 'approved', $user->ID, "Approved by {$user->display_name}", $next_rev, 'published');
            self::append_submission_history($post_id, 'published', $user->ID, 'Published live on Shiva Blog', $next_rev, 'published');
            self::record_cms_notification('approved', $author_id, 'author', $post_id, 'Article approved', "Your article \"{$title}\" was approved by {$user->display_name}.", $user->ID);
            self::record_cms_notification('published', $author_id, 'author', $post_id, 'Article published', "Your article \"{$title}\" is now live on Shiva Blog.", $user->ID);
            self::append_audit($user->ID, 'editorial_approve', 'article', (string) $post_id, "Editorial decision {$decision}");
            self::dispatch_fcm('new_posts', $post->post_title, 'Published on Shiva Blog', $post_id, get_permalink($post_id) ?: home_url('/'));

            $formatted = self::format_post(get_post($post_id));
            $formatted['reviewed'] = true;
            return new WP_REST_Response($formatted, 200);
        }

        $reason = sanitize_textarea_field((string) ($params['reason'] ?? 'Needs revision per editorial guidelines.'));
        update_post_meta($post_id, '_shiva_rejection_reason', $reason);
        update_post_meta($post_id, '_shiva_cms_rejection_reason', $reason);
        $hist_type = $decision === 'needs_revision' ? 'needs_revision' : 'rejected';
        $final_status = $decision === 'needs_revision' ? 'draft' : 'rejected';
        self::append_submission_history($post_id, $hist_type, $user->ID, $reason, $next_rev, $final_status);
        self::record_cms_notification(
            $hist_type,
            $author_id,
            'author',
            $post_id,
            $decision === 'needs_revision' ? 'Revision requested' : 'Article rejected',
            "Editorial feedback on \"{$title}\": {$reason}",
            $user->ID
        );
        self::append_audit($user->ID, "editorial_{$decision}", 'article', (string) $post_id, "Editorial decision {$decision}: {$reason}");

        $formatted = self::format_post(get_post($post_id));
        $formatted['reviewed'] = true;
        $formatted['status'] = $final_status;
        $formatted['reason'] = $reason;
        return new WP_REST_Response($formatted, 200);
    }

    private static function get_editorial_comments(int $post_id): array {
        $raw = (string) get_post_meta($post_id, '_shiva_editorial_comments', true);
        if ($raw === '') {
            return [];
        }
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? array_values($decoded) : [];
    }

    private static function get_submission_history(WP_Post $post): array {
        $raw = (string) get_post_meta($post->ID, '_shiva_submission_history', true);
        if ($raw !== '') {
            $decoded = json_decode($raw, true);
            if (is_array($decoded) && !empty($decoded)) {
                return array_values($decoded);
            }
        }
        $author_name = (string) get_the_author_meta('display_name', $post->post_author);
        $rev = max(1, (int) get_post_meta($post->ID, '_shiva_article_revision', true));
        $events = [
            [
                'id'        => 'init_' . $post->ID,
                'type'      => 'created',
                'actorName' => $author_name ?: 'Author',
                'actorRole' => 'author',
                'summary'   => 'Article draft initialized on WordPress',
                'status'    => 'draft',
                'revision'  => 1,
                'createdAt' => str_replace(' ', 'T', (string) ($post->post_date_gmt ?: $post->post_date)) . 'Z',
            ],
        ];
        if ($post->post_status === 'publish') {
            $events[] = [
                'id'        => 'pub_' . $post->ID,
                'type'      => 'published',
                'actorName' => $author_name ?: 'Editor',
                'actorRole' => 'editor',
                'summary'   => 'Published on Shiva Blog',
                'status'    => 'published',
                'revision'  => $rev,
                'createdAt' => str_replace(' ', 'T', (string) ($post->post_modified_gmt ?: $post->post_modified)) . 'Z',
            ];
        } elseif ($post->post_status === 'pending') {
            $events[] = [
                'id'        => 'pend_' . $post->ID,
                'type'      => 'submitted',
                'actorName' => $author_name ?: 'Author',
                'actorRole' => 'author',
                'summary'   => 'Submitted for editorial review',
                'status'    => 'pending',
                'revision'  => $rev,
                'createdAt' => str_replace(' ', 'T', (string) ($post->post_modified_gmt ?: $post->post_modified)) . 'Z',
            ];
        }
        $rej = (string) (get_post_meta($post->ID, '_shiva_rejection_reason', true) ?: get_post_meta($post->ID, '_shiva_cms_rejection_reason', true));
        if ($rej !== '') {
            $events[] = [
                'id'        => 'rev_' . $post->ID,
                'type'      => $post->post_status === 'draft' ? 'needs_revision' : 'rejected',
                'actorName' => 'Editorial Reviewer',
                'actorRole' => 'editor',
                'summary'   => $rej,
                'status'    => $post->post_status === 'draft' ? 'draft' : 'rejected',
                'revision'  => $rev,
                'createdAt' => (string) (get_post_meta($post->ID, '_shiva_reviewed_at', true) ?: gmdate('c')),
            ];
        }
        return $events;
    }

    private static function append_submission_history(int $post_id, string $type, int $actor_id, string $summary, ?int $revision = null, ?string $status = null): array {
        $post = get_post($post_id);
        $history = ($post instanceof WP_Post) ? self::get_submission_history($post) : [];
        $actor = get_userdata($actor_id);
        $entry = [
            'id'        => 'hist_' . wp_generate_password(8, false, false),
            'type'      => sanitize_key($type),
            'actorId'   => $actor_id,
            'actorName' => $actor ? (string) $actor->display_name : 'System',
            'actorRole' => $actor ? self::resolved_role($actor) : 'system',
            'summary'   => sanitize_textarea_field(substr($summary, 0, 500)),
            'status'    => $status ?: 'draft',
            'revision'  => $revision ?: max(1, (int) get_post_meta($post_id, '_shiva_article_revision', true)),
            'createdAt' => gmdate('c'),
        ];
        $history[] = $entry;
        if (count($history) > 50) {
            $history = array_slice($history, -50);
        }
        update_post_meta($post_id, '_shiva_submission_history', wp_json_encode($history, JSON_UNESCAPED_UNICODE));
        return $entry;
    }

    public static function get_article_editorial_comments(WP_REST_Request $req): WP_REST_Response {
        $post_id = absint($req->get_param('id'));
        $post = get_post($post_id);
        if (!$post || $post->post_type !== 'post') {
            return new WP_REST_Response(['message' => 'Article not found'], 404);
        }
        $user = wp_get_current_user();
        $is_reviewer = current_user_can('edit_others_posts') || self::resolved_role($user) === 'content_writer_manager';
        if ((int) $post->post_author !== $user->ID && !$is_reviewer) {
            return new WP_REST_Response(['message' => 'Forbidden: cannot inspect editorial comments for another author\'s article.'], 403);
        }
        return new WP_REST_Response([
            'comments'          => self::get_editorial_comments($post_id),
            'submissionHistory' => self::get_submission_history($post),
        ], 200);
    }

    public static function add_article_editorial_comment(WP_REST_Request $req): WP_REST_Response {
        $post_id = absint($req->get_param('id'));
        $post = get_post($post_id);
        if (!$post || $post->post_type !== 'post') {
            return new WP_REST_Response(['message' => 'Article not found'], 404);
        }
        $user = wp_get_current_user();
        $role = self::resolved_role($user);
        $is_reviewer = current_user_can('edit_others_posts') || $role === 'content_writer_manager';
        if ((int) $post->post_author !== $user->ID && !$is_reviewer) {
            return new WP_REST_Response(['message' => 'Forbidden: you can only comment on your own article or editorial reviews.'], 403);
        }

        $params = $req->get_json_params() ?: [];
        $message = trim(sanitize_textarea_field((string) ($params['message'] ?? ($params['comment'] ?? ''))));
        if (strlen($message) < 2 || strlen($message) > 1500) {
            return new WP_REST_Response(['message' => 'Editorial comment must be between 2 and 1500 characters.'], 400);
        }

        $comments = self::get_editorial_comments($post_id);
        $entry = [
            'id'         => 'ec_' . wp_generate_password(8, false, false),
            'authorId'   => (string) $user->ID,
            'authorName' => (string) ($user->display_name ?: $user->user_login),
            'authorRole' => $role,
            'message'    => $message,
            'createdAt'  => gmdate('c'),
        ];
        $comments[] = $entry;
        if (count($comments) > 80) {
            $comments = array_slice($comments, -80);
        }
        update_post_meta($post_id, '_shiva_editorial_comments', wp_json_encode($comments, JSON_UNESCAPED_UNICODE));

        self::append_submission_history($post_id, 'editorial_comment', $user->ID, $message);
        $author_id = (int) $post->post_author;
        $title = $post->post_title !== '' ? $post->post_title : "Article #{$post_id}";
        self::record_cms_notification(
            'editorial_comment',
            $author_id,
            $author_id === $user->ID ? 'reviewer' : 'author',
            $post_id,
            'New editorial comment',
            "{$user->display_name} commented on \"{$title}\": " . substr($message, 0, 140),
            $user->ID
        );
        self::append_audit($user->ID, 'editorial_comment', 'article', (string) $post_id, 'Added editorial comment');

        return new WP_REST_Response([
            'comment'           => $entry,
            'comments'          => $comments,
            'submissionHistory' => self::get_submission_history($post),
        ], 201);
    }

    private static function record_cms_notification(
        string $type,
        int $recipient_user_id,
        string $target_role,
        int $post_id,
        string $title,
        string $message,
        int $actor_id
    ): void {
        $items = get_option('shiva_cms_notifications', []);
        if (!is_array($items)) {
            $items = [];
        }
        array_unshift($items, [
            'id'              => 'ntf_' . wp_generate_password(10, false, false),
            'type'            => sanitize_key($type),
            'recipientUserId' => $recipient_user_id,
            'targetRole'      => sanitize_key($target_role),
            'actorId'         => $actor_id,
            'postId'          => $post_id,
            'articleId'       => "wp_{$post_id}",
            'title'           => sanitize_text_field(substr($title, 0, 140)),
            'message'         => sanitize_textarea_field(substr($message, 0, 320)),
            'createdAt'       => gmdate('c'),
            'readBy'          => [],
        ]);
        update_option('shiva_cms_notifications', array_slice($items, 0, 250), false);
    }

    private static function generate_draft_reminders_for_user(int $user_id): array {
        $cutoff_gmt = gmdate('Y-m-d H:i:s', time() - DAY_IN_SECONDS);
        $q = new WP_Query([
            'post_type'           => 'post',
            'post_status'         => ['draft'],
            'author'              => $user_id,
            'posts_per_page'      => 20,
            'suppress_filters'    => true,
            'ignore_sticky_posts' => true,
        ]);
        if (empty($q->posts)) {
            return [];
        }

        $items = get_option('shiva_cms_notifications', []);
        if (!is_array($items)) {
            $items = [];
        }

        $recent_cutoff = time() - DAY_IN_SECONDS;
        $already_reminded_posts = [];
        foreach ($items as $existing) {
            if (
                ($existing['type'] ?? '') === 'draft_reminder' &&
                (int) ($existing['recipientUserId'] ?? 0) === $user_id &&
                strtotime((string) ($existing['createdAt'] ?? '')) > $recent_cutoff
            ) {
                $already_reminded_posts[(int) ($existing['postId'] ?? 0)] = true;
            }
        }

        $created = [];
        foreach ($q->posts as $draft) {
            $mod = (string) ($draft->post_modified_gmt ?: $draft->post_date_gmt);
            if ($mod >= $cutoff_gmt) {
                continue;
            }
            if (!empty($already_reminded_posts[(int) $draft->ID])) {
                continue;
            }
            $title = $draft->post_title !== '' ? $draft->post_title : "Draft #{$draft->ID}";
            $notif = [
                'id'              => 'ntf_' . wp_generate_password(10, false, false),
                'type'            => 'draft_reminder',
                'recipientUserId' => $user_id,
                'targetRole'      => 'author',
                'actorId'         => $user_id,
                'postId'          => (int) $draft->ID,
                'articleId'       => "wp_{$draft->ID}",
                'title'           => 'Draft reminder',
                'message'         => "Draft \"{$title}\" has not been updated in over 24 hours. Ready to finish or submit?",
                'createdAt'       => gmdate('c'),
                'readBy'          => [],
            ];
            array_unshift($items, $notif);
            $created[] = $notif;
        }

        if (!empty($created)) {
            update_option('shiva_cms_notifications', array_slice($items, 0, 250), false);
        }
        return $created;
    }

    public static function list_cms_notifications(): WP_REST_Response {
        $user = wp_get_current_user();
        self::generate_draft_reminders_for_user((int) $user->ID);
        $is_reviewer = current_user_can('edit_others_posts') || self::resolved_role($user) === 'content_writer_manager';

        $items = get_option('shiva_cms_notifications', []);
        if (!is_array($items)) {
            $items = [];
        }

        $visible = [];
        foreach ($items as $n) {
            $recipient = (int) ($n['recipientUserId'] ?? 0);
            $target_role = (string) ($n['targetRole'] ?? '');
            $actor_id = (int) ($n['actorId'] ?? 0);
            $is_own = $recipient === (int) $user->ID;
            $is_for_reviewer = $is_reviewer && $target_role === 'reviewer' && $actor_id !== (int) $user->ID;
            if (!$is_own && !$is_for_reviewer) {
                continue;
            }
            $read_by = is_array($n['readBy'] ?? null) ? array_map('intval', $n['readBy']) : [];
            $visible[] = [
                'id'              => (string) ($n['id'] ?? ''),
                'type'            => (string) ($n['type'] ?? 'submitted'),
                'recipientUserId' => $recipient,
                'targetRole'      => $target_role,
                'postId'          => (int) ($n['postId'] ?? 0),
                'articleId'       => (string) ($n['articleId'] ?? ''),
                'title'           => (string) ($n['title'] ?? ''),
                'message'         => (string) ($n['message'] ?? ''),
                'createdAt'       => (string) ($n['createdAt'] ?? ''),
                'read'            => in_array((int) $user->ID, $read_by, true),
            ];
        }

        return new WP_REST_Response([
            'notifications' => array_slice($visible, 0, 80),
        ], 200);
    }

    public static function mark_cms_notification_read(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        $id = sanitize_text_field((string) $req->get_param('id'));
        $items = get_option('shiva_cms_notifications', []);
        if (!is_array($items)) {
            return new WP_REST_Response(['updated' => false], 404);
        }
        $found = false;
        foreach ($items as &$n) {
            if (($n['id'] ?? '') === $id) {
                $read_by = is_array($n['readBy'] ?? null) ? array_map('intval', $n['readBy']) : [];
                if (!in_array((int) $user->ID, $read_by, true)) {
                    $read_by[] = (int) $user->ID;
                }
                $n['readBy'] = $read_by;
                $found = true;
                break;
            }
        }
        unset($n);
        if (!$found) {
            return new WP_REST_Response(['updated' => false, 'message' => 'Notification not found'], 404);
        }
        update_option('shiva_cms_notifications', $items, false);
        return new WP_REST_Response(['updated' => true, 'id' => $id], 200);
    }

    public static function scan_draft_reminders(): WP_REST_Response {
        $user = wp_get_current_user();
        $created = self::generate_draft_reminders_for_user((int) $user->ID);
        return new WP_REST_Response([
            'createdCount' => count($created),
            'reminders'    => $created,
        ], 200);
    }

    public static function upload_media(WP_REST_Request $req): WP_REST_Response {
        $files = $req->get_file_params();
        if (empty($files['file'])) {
            return new WP_REST_Response(['message' => 'Missing image file', 'error' => 'Missing image file'], 400);
        }

        $file = $files['file'];
        if ((int) ($file['size'] ?? 0) > 5 * 1024 * 1024) {
            return new WP_REST_Response(['message' => 'Image exceeds 5 MB upload limit', 'error' => 'Image exceeds 5 MB upload limit'], 413);
        }

        $allowed_mimes = ['jpg|jpeg|jpe' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'gif' => 'image/gif'];
        $checked = wp_check_filetype_and_ext($file['tmp_name'], $file['name'], $allowed_mimes);
        if (empty($checked['type']) || !in_array($checked['type'], array_values($allowed_mimes), true)) {
            return new WP_REST_Response(['message' => 'Unsupported or unsafe file type. Only JPEG, PNG, WebP, and GIF images are allowed.'], 415);
        }

        if (function_exists('finfo_open') && !empty($file['tmp_name'])) {
            $finfo = finfo_open(FILEINFO_MIME_TYPE);
            $real_mime = $finfo ? finfo_file($finfo, $file['tmp_name']) : false;
            if ($finfo) {
                finfo_close($finfo);
            }
            if ($real_mime && !in_array($real_mime, array_values($allowed_mimes), true)) {
                return new WP_REST_Response(['message' => 'Rejected file whose binary signature does not match an allowed image format.'], 415);
            }
        }

        require_once ABSPATH . 'wp-admin/includes/image.php';
        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/media.php';

        $attachment_id = media_handle_sideload($file, 0, sanitize_text_field((string) $req->get_param('title')));
        if (is_wp_error($attachment_id)) {
            return new WP_REST_Response(['message' => $attachment_id->get_error_message()], 400);
        }

        $alt = sanitize_text_field((string) $req->get_param('altText'));
        $caption = sanitize_textarea_field((string) $req->get_param('caption'));
        if ($alt !== '') {
            update_post_meta($attachment_id, '_wp_attachment_image_alt', $alt);
        }
        if ($caption !== '') {
            wp_update_post(['ID' => $attachment_id, 'post_excerpt' => $caption]);
        }

        self::append_audit(get_current_user_id(), 'upload_media', 'media', (string) $attachment_id, 'Uploaded validated image asset');

        $att_url = wp_get_attachment_url($attachment_id);
        $https_url = is_string($att_url) && $att_url !== '' ? set_url_scheme($att_url, 'https') : '';

        return new WP_REST_Response([
            'id'         => (int) $attachment_id,
            'authorId'   => (int) get_current_user_id(),
            'authorName' => (string) wp_get_current_user()->display_name,
            'url'        => $https_url,
            'mimeType'   => $checked['type'],
            'altText'    => $alt,
            'caption'    => $caption,
        ], 201);
    }

    public static function list_media(WP_REST_Request $req): WP_REST_Response {
        $user = wp_get_current_user();
        $page = max(1, (int) $req->get_param('page'));
        $per_page = max(1, min(100, (int) ($req->get_param('per_page') ?: 50)));
        $is_reviewer = current_user_can('edit_others_posts') || self::resolved_role($user) === 'content_writer_manager';

        $args = [
            'post_type'        => 'attachment',
            'post_status'      => 'inherit',
            'post_mime_type'   => 'image',
            'paged'            => $page,
            'posts_per_page'   => $per_page,
            'orderby'          => 'date',
            'order'            => 'DESC',
            'suppress_filters' => true,
        ];
        if (!$is_reviewer) {
            $args['author'] = $user->ID;
        } elseif ($author_filter = absint($req->get_param('author'))) {
            $args['author'] = $author_filter;
        }
        if ($post_parent = absint($req->get_param('post_id'))) {
            $args['post_parent'] = $post_parent;
        }
        if ($search = sanitize_text_field((string) $req->get_param('search'))) {
            $args['s'] = $search;
        }

        $q = new WP_Query($args);
        $items = [];
        foreach ($q->posts as $att) {
            $file_path = get_attached_file($att->ID);
            $size_bytes = ($file_path && file_exists($file_path)) ? (int) filesize($file_path) : 0;
            $parent_id = (int) $att->post_parent;
            $items[] = [
                'id'         => (int) $att->ID,
                'wpMediaId'  => (int) $att->ID,
                'authorId'   => (int) $att->post_author,
                'authorName' => (string) get_the_author_meta('display_name', $att->post_author),
                'wpPostId'   => $parent_id > 0 ? $parent_id : null,
                'postTitle'  => $parent_id > 0 ? (string) get_the_title($parent_id) : '',
                'url'        => set_url_scheme((string) wp_get_attachment_url($att->ID), 'https'),
                'title'      => (string) ($att->post_title ?: "Media #{$att->ID}"),
                'altText'    => (string) get_post_meta($att->ID, '_wp_attachment_image_alt', true),
                'caption'    => (string) $att->post_excerpt,
                'mimeType'   => (string) ($att->post_mime_type ?: 'image/jpeg'),
                'sizeBytes'  => $size_bytes,
                'createdAt'  => $att->post_date_gmt ?: $att->post_date,
            ];
        }

        return new WP_REST_Response([
            'media'      => $items,
            'total'      => (int) $q->found_posts,
            'totalPages' => max(1, (int) $q->max_num_pages),
            'page'       => $page,
        ], 200);
    }

    private static function apply_taxonomies_and_seo(int $post_id, array $params): void {
        if (!empty($params['categoryIds']) && is_array($params['categoryIds'])) {
            wp_set_post_categories($post_id, array_slice(array_map('absint', $params['categoryIds']), 0, 10));
        }
        if (isset($params['tagNames']) && is_array($params['tagNames'])) {
            $tags = array_map('sanitize_text_field', array_slice($params['tagNames'], 0, 15));
            wp_set_post_tags($post_id, $tags, false);
        }
        if (!empty($params['featuredMediaId']) && is_numeric($params['featuredMediaId'])) {
            set_post_thumbnail($post_id, absint($params['featuredMediaId']));
        }

        $seo_map = [
            'seoTitle'       => 'rank_math_title',
            'seoDescription' => 'rank_math_description',
            'focusKeyword'   => 'rank_math_focus_keyword',
            'canonicalUrl'   => 'rank_math_canonical_url',
            'ogTitle'        => 'rank_math_facebook_title',
            'ogDescription'  => 'rank_math_facebook_description',
            'ogImageUrl'     => 'rank_math_facebook_image',
        ];
        foreach ($seo_map as $param_key => $meta_key) {
            if (isset($params[$param_key])) {
                $val = str_contains($param_key, 'Url')
                    ? esc_url_raw((string) $params[$param_key])
                    : sanitize_text_field((string) $params[$param_key]);
                update_post_meta($post_id, $meta_key, $val);
            }
        }
    }

    public static function list_cwm_users(): WP_REST_Response {
        global $wpdb;
        $users = get_users([
            'number'  => 150,
            'orderby' => 'registered',
            'order'   => 'DESC',
        ]);

        $post_counts = [];
        $media_counts = [];
        $post_rows = $wpdb->get_results(
            "SELECT post_author, COUNT(*) AS cnt FROM {$wpdb->posts} WHERE post_type = 'post' AND post_status IN ('publish','pending','draft','rejected','future','private') GROUP BY post_author",
            ARRAY_A
        );
        if (is_array($post_rows)) {
            foreach ($post_rows as $r) {
                $post_counts[(int) $r['post_author']] = (int) $r['cnt'];
            }
        }
        $media_rows = $wpdb->get_results(
            "SELECT post_author, COUNT(*) AS cnt FROM {$wpdb->posts} WHERE post_type = 'attachment' AND post_status = 'inherit' AND post_mime_type LIKE 'image/%' GROUP BY post_author",
            ARRAY_A
        );
        if (is_array($media_rows)) {
            foreach ($media_rows as $r) {
                $media_counts[(int) $r['post_author']] = (int) $r['cnt'];
            }
        }

        $items = [];
        foreach ($users as $u) {
            $writer_status = (string) get_user_meta($u->ID, 'cwm_writer_status', true);
            $user_status = self::is_suspended($u->ID) ? 'suspended' : ((string) get_user_meta($u->ID, 'cwm_user_status', true) ?: 'active');
            $role_meta = self::raw_role_meta($u);
            $online_summary = self::compute_user_online_summary((int) $u->ID);
            $items[] = [
                'id'                  => (int) $u->ID,
                'username'            => $u->user_login,
                'displayName'         => $u->display_name,
                'email'               => $u->user_email,
                'role'                => self::resolved_role($u),
                'wpRoleRaw'           => $role_meta['wpRoleRaw'],
                'wpRoleLabel'         => $role_meta['wpRoleLabel'],
                'wpRoles'             => array_values((array) $u->roles),
                'cwmWriterStatus'     => $writer_status ?: 'none',
                'cwmUserStatus'       => $user_status,
                'postCount'           => $post_counts[(int) $u->ID] ?? 0,
                'mediaCount'          => $media_counts[(int) $u->ID] ?? 0,
                'isOnline'            => $online_summary['isOnline'],
                'loginStatus'         => $online_summary['loginStatus'],
                'lastLoginAt'         => $online_summary['lastLoginAt'],
                'lastActivityAt'      => $online_summary['lastActivityAt'],
                'activeSessionsCount' => $online_summary['activeSessionsCount'],
                'activeSessions'      => $online_summary['activeSessions'],
                'fullName'            => (string) get_user_meta($u->ID, 'cwm_full_name', true),
                'phone'               => (string) get_user_meta($u->ID, 'cwm_phone', true),
                'location'            => (string) get_user_meta($u->ID, 'cwm_location', true),
                'articlesPerWeek'     => (string) get_user_meta($u->ID, 'cwm_articles_per_week', true),
                'workingHours'        => (string) get_user_meta($u->ID, 'cwm_working_hours', true),
                'employmentType'      => (string) get_user_meta($u->ID, 'cwm_employment_type', true),
                'experience'          => (string) get_user_meta($u->ID, 'cwm_experience', true),
                'samples'             => (string) get_user_meta($u->ID, 'cwm_samples', true),
                'applicationDate'     => (string) get_user_meta($u->ID, 'cwm_application_date', true),
                'rejectionType'       => (string) get_user_meta($u->ID, 'cwm_rejection_type', true) ?: null,
                'rejectionDays'       => (int) get_user_meta($u->ID, 'cwm_rejection_days', true) ?: null,
                'rejectionReason'     => (string) get_user_meta($u->ID, 'cwm_rejection_reason', true) ?: null,
            ];
        }
        return new WP_REST_Response(['users' => $items], 200);
    }

    private static function resolve_wp_role_slug(array $candidates, string $fallback = 'subscriber'): string {
        foreach ($candidates as $slug) {
            if (get_role($slug)) {
                return $slug;
            }
        }
        return $fallback;
    }

    public static function perform_cwm_action(WP_REST_Request $req): WP_REST_Response {
        $admin = wp_get_current_user();
        $is_wp_admin = user_can($admin, 'manage_options');
        $target_id = absint($req->get_param('id'));
        $target = get_userdata($target_id);
        if (!$target) {
            return new WP_REST_Response(['message' => 'User not found'], 404);
        }

        // Non-admin Content Writer Managers can never alter an Administrator account
        if (!$is_wp_admin && in_array('administrator', (array) $target->roles, true)) {
            return new WP_REST_Response(['message' => 'Forbidden: only an Administrator can modify administrator accounts.'], 403);
        }

        $params = $req->get_json_params() ?: [];
        $action = sanitize_key((string) ($params['action'] ?? ''));

        switch ($action) {
            case 'approve_writer':
                $note = sanitize_textarea_field((string) ($params['custom_note'] ?? ''));
                $target_role = sanitize_key((string) ($params['target_role'] ?? 'content_writer'));
                $role_to_assign = $target_role === 'author'
                    ? 'author'
                    : self::resolve_wp_role_slug(['content_writer', 'cwm_writer', 'cwm_content_writer'], 'author');
                update_user_meta($target_id, 'cwm_writer_status', 'approved');
                update_user_meta($target_id, 'cwm_approval_date', current_time('mysql'));
                if ($note !== '') update_user_meta($target_id, 'cwm_approval_note', $note);
                else delete_user_meta($target_id, 'cwm_approval_note');
                delete_user_meta($target_id, 'cwm_rejection_type');
                delete_user_meta($target_id, 'cwm_rejection_days');
                delete_user_meta($target_id, 'cwm_rejection_expires');
                delete_user_meta($target_id, 'cwm_rejection_reason');
                delete_user_meta($target_id, 'cwm_rejection_note');
                $target->set_role($role_to_assign);
                if (in_array($role_to_assign, ['content_writer', 'content_writer_manager'], true)) {
                    update_user_meta($target_id, '_shiva_preserve_cwm_role', $role_to_assign);
                } else {
                    delete_user_meta($target_id, '_shiva_preserve_cwm_role');
                }
                self::append_audit($admin->ID, 'cwm_approve_writer', 'user', (string) $target_id, "Approved CWM writer application ({$role_to_assign})");
                break;

            case 'reject_writer':
                $reason = sanitize_textarea_field((string) ($params['reason'] ?? ''));
                $note = sanitize_textarea_field((string) ($params['note'] ?? ''));
                $rej_type = sanitize_key((string) ($params['rejection_type'] ?? 'temporary'));
                if (!in_array($rej_type, ['temporary', 'permanent'], true)) $rej_type = 'temporary';
                $days = ($rej_type === 'temporary') ? max(1, min(365, (int) ($params['rejection_days'] ?? 30))) : 0;

                update_user_meta($target_id, 'cwm_writer_status', 'rejected');
                update_user_meta($target_id, 'cwm_rejection_date', current_time('mysql'));
                update_user_meta($target_id, 'cwm_rejection_reason', $reason);
                update_user_meta($target_id, 'cwm_rejection_note', $note);
                update_user_meta($target_id, 'cwm_rejection_type', $rej_type);
                update_user_meta($target_id, 'cwm_rejection_days', $days);
                if ($rej_type === 'permanent') {
                    delete_user_meta($target_id, 'cwm_rejection_expires');
                } else {
                    update_user_meta($target_id, 'cwm_rejection_expires', time() + ($days * DAY_IN_SECONDS));
                }
                delete_user_meta($target_id, '_shiva_preserve_cwm_role');
                if (array_intersect(['author', 'content_writer', 'cwm_writer', 'cwm_content_writer', 'content_writer_manager', 'cwm_manager', 'contributor', 'editor'], (array) $target->roles)) {
                    $target->set_role('subscriber');
                }
                self::append_audit($admin->ID, 'cwm_reject_writer', 'user', (string) $target_id, "Rejected CWM application ({$rej_type})");
                break;

            case 'remove_writer_role':
                update_user_meta($target_id, 'cwm_writer_status', 'removed');
                delete_user_meta($target_id, '_shiva_preserve_cwm_role');
                $target->set_role('subscriber');
                self::append_audit($admin->ID, 'cwm_remove_writer', 'user', (string) $target_id, 'Removed writer role');
                break;

            case 'make_writer':
                delete_user_meta($target_id, '_shiva_preserve_cwm_role');
                $target->set_role('author');
                update_user_meta($target_id, 'cwm_writer_status', 'approved');
                self::append_audit($admin->ID, 'cwm_make_writer', 'user', (string) $target_id, 'Promoted to author');
                break;

            case 'make_contributor':
                delete_user_meta($target_id, '_shiva_preserve_cwm_role');
                if (get_user_meta($target_id, 'cwm_writer_status', true) === 'approved') {
                    update_user_meta($target_id, 'cwm_writer_status', 'removed');
                }
                $target->set_role('contributor');
                self::append_audit($admin->ID, 'cwm_make_contributor', 'user', (string) $target_id, 'Set role to contributor');
                break;

            case 'make_content_writer':
                $role_to_set = self::resolve_wp_role_slug(['content_writer', 'cwm_writer', 'cwm_content_writer'], 'author');
                $target->set_role($role_to_set);
                if ($role_to_set === 'content_writer') {
                    update_user_meta($target_id, '_shiva_preserve_cwm_role', 'content_writer');
                }
                update_user_meta($target_id, 'cwm_writer_status', 'approved');
                self::append_audit($admin->ID, 'cwm_make_content_writer', 'user', (string) $target_id, "Set role to {$role_to_set}");
                break;

            case 'make_content_writer_manager':
                $role_to_set = self::resolve_wp_role_slug(['content_writer_manager', 'cwm_manager', 'writer_manager'], 'editor');
                $target->set_role($role_to_set);
                if ($role_to_set === 'content_writer_manager') {
                    update_user_meta($target_id, '_shiva_preserve_cwm_role', 'content_writer_manager');
                }
                update_user_meta($target_id, 'cwm_writer_status', 'approved');
                self::append_audit($admin->ID, 'cwm_make_content_writer_manager', 'user', (string) $target_id, "Set role to {$role_to_set}");
                break;

            case 'make_editor':
                delete_user_meta($target_id, '_shiva_preserve_cwm_role');
                $target->set_role('editor');
                update_user_meta($target_id, 'cwm_writer_status', 'approved');
                self::append_audit($admin->ID, 'cwm_make_editor', 'user', (string) $target_id, 'Promoted to editor');
                break;

            case 'make_subscriber':
                if ($target_id === $admin->ID) {
                    return new WP_REST_Response(['message' => 'Cannot downgrade yourself to subscriber.'], 400);
                }
                delete_user_meta($target_id, '_shiva_preserve_cwm_role');
                if (in_array((string) get_user_meta($target_id, 'cwm_writer_status', true), ['approved', 'pending'], true)) {
                    update_user_meta($target_id, 'cwm_writer_status', 'removed');
                }
                $target->set_role('subscriber');
                self::append_audit($admin->ID, 'cwm_make_subscriber', 'user', (string) $target_id, 'Downgraded to subscriber');
                break;

            case 'suspend_user':
                if ($target_id === $admin->ID || in_array('administrator', (array) $target->roles, true)) {
                    return new WP_REST_Response(['message' => 'Cannot suspend self or an administrator.'], 400);
                }
                $prev_role = !empty($target->roles[0]) ? $target->roles[0] : 'subscriber';
                update_user_meta($target_id, 'cwm_previous_role', $prev_role);
                $target->set_role('subscriber');
                update_user_meta($target_id, 'cwm_user_status', 'suspended');
                self::revoke_all_sessions($target_id);
                self::append_audit($admin->ID, 'cwm_suspend_user', 'user', (string) $target_id, 'Suspended user account');
                break;

            case 'unsuspend_user':
                $prev = (string) get_user_meta($target_id, 'cwm_previous_role', true);
                $restored = $prev ?: 'subscriber';
                $target->set_role($restored);
                if (in_array($restored, ['content_writer', 'content_writer_manager'], true)) {
                    update_user_meta($target_id, '_shiva_preserve_cwm_role', $restored);
                }
                delete_user_meta($target_id, 'cwm_user_status');
                delete_user_meta($target_id, 'cwm_account_status');
                delete_user_meta($target_id, 'cwm_suspended');
                delete_user_meta($target_id, 'cwm_previous_role');
                self::append_audit($admin->ID, 'cwm_unsuspend_user', 'user', (string) $target_id, 'Unsuspended user account');
                break;

            case 'force_logout_user':
                if ($target_id === $admin->ID) {
                    return new WP_REST_Response(['message' => 'Cannot force logout yourself from user management.'], 400);
                }
                $cleared = self::revoke_all_sessions($target_id);
                self::append_audit($admin->ID, 'cwm_force_logout_user', 'user', (string) $target_id, "Force logged out {$cleared} active session(s)");
                break;

            case 'terminate_session':
                $sid = sanitize_text_field((string) ($params['sid'] ?? ''));
                if ($sid === '') {
                    return new WP_REST_Response(['message' => 'Session ID is required.'], 400);
                }
                if (str_starts_with($sid, 'wp_')) {
                    self::revoke_wp_verifier($target_id, substr($sid, 3));
                } else {
                    self::revoke_single_session($target_id, $sid);
                }
                self::append_audit($admin->ID, 'cwm_terminate_session', 'user', (string) $target_id, "Terminated session {$sid}");
                break;

            default:
                return new WP_REST_Response(['message' => 'Unsupported CWM action.'], 400);
        }

        $refreshed = get_userdata($target_id);
        $role_meta = $refreshed ? self::raw_role_meta($refreshed) : ['wpRoleRaw' => 'subscriber', 'wpRoleLabel' => 'Subscriber'];
        $online_summary = self::compute_user_online_summary($target_id);
        return new WP_REST_Response([
            'updated'             => true,
            'id'                  => $target_id,
            'role'                => $refreshed ? self::resolved_role($refreshed) : 'subscriber',
            'wpRoleRaw'           => $role_meta['wpRoleRaw'],
            'wpRoleLabel'         => $role_meta['wpRoleLabel'],
            'cwmWriterStatus'     => (string) get_user_meta($target_id, 'cwm_writer_status', true) ?: 'none',
            'cwmUserStatus'       => ($refreshed && self::is_suspended($target_id)) ? 'suspended' : 'active',
            'isOnline'            => $online_summary['isOnline'],
            'loginStatus'         => $online_summary['loginStatus'],
            'lastLoginAt'         => $online_summary['lastLoginAt'],
            'lastActivityAt'      => $online_summary['lastActivityAt'],
            'activeSessionsCount' => $online_summary['activeSessionsCount'],
            'activeSessions'      => $online_summary['activeSessions'],
        ], 200);
    }

    public static function ajax_cwm_session_action(): void {
        if (!current_user_can('manage_options')) {
            wp_send_json_error('Unauthorized');
        }
        $nonce = sanitize_text_field((string) ($_POST['nonce'] ?? ''));
        if (!wp_verify_nonce($nonce, 'shiva_cwm_session_nonce') && !wp_verify_nonce($nonce, 'cwm_ajax_nonce')) {
            wp_send_json_error('Security verification failed');
        }
        $user_id = absint($_POST['user_id'] ?? 0);
        if (!$user_id || !get_userdata($user_id)) {
            wp_send_json_error('Invalid user');
        }
        $mode = sanitize_key((string) ($_POST['mode'] ?? 'force_logout'));
        if ($mode === 'terminate_one') {
            $sid = sanitize_text_field((string) ($_POST['sid'] ?? ''));
            if ($sid === '') {
                wp_send_json_error('Missing session ID');
            }
            if (str_starts_with($sid, 'wp_')) {
                self::revoke_wp_verifier($user_id, substr($sid, 3));
            } else {
                self::revoke_single_session($user_id, $sid);
            }
            self::append_audit(get_current_user_id(), 'cwm_admin_terminate_session', 'user', (string) $user_id, "Terminated session {$sid} from WP Admin");
            wp_send_json_success('Session terminated.');
        } else {
            if ($user_id === get_current_user_id()) {
                wp_send_json_error('Cannot force logout self.');
            }
            $cleared = self::revoke_all_sessions($user_id);
            self::append_audit(get_current_user_id(), 'cwm_admin_force_logout', 'user', (string) $user_id, "Force logged out {$cleared} session(s) from WP Admin");
            wp_send_json_success('User force logged out from all devices.');
        }
    }

    public static function render_enhanced_cwm_user_details(): void {
        if (!current_user_can('manage_options')) {
            wp_send_json_error('Unauthorized');
        }
        $nonce = sanitize_text_field((string) ($_POST['nonce'] ?? ''));
        if (!wp_verify_nonce($nonce, 'cwm_ajax_nonce')) {
            wp_send_json_error('Security failed');
        }
        $user_id = absint($_POST['user_id'] ?? 0);
        $user = $user_id ? get_userdata($user_id) : null;
        if (!$user) {
            wp_send_json_error('User not found');
        }

        global $wpdb;
        $table = $wpdb->prefix . 'writer_payments';
        $role = !empty($user->roles) ? $user->roles[0] : 'subscriber';
        $writer_status = (string) get_user_meta($user_id, 'cwm_writer_status', true);
        $posts = count_user_posts($user_id);
        $table_exists = $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $table)) === $table;
        $earnings = $table_exists ? (float) $wpdb->get_var($wpdb->prepare("SELECT COALESCE(SUM(amount),0) FROM {$table} WHERE writer_id=%d AND status='paid'", $user_id)) : 0.0;
        $pending = $table_exists ? (float) $wpdb->get_var($wpdb->prepare("SELECT COALESCE(SUM(amount),0) FROM {$table} WHERE writer_id=%d AND status='pending'", $user_id)) : 0.0;
        $phone = (string) get_user_meta($user_id, 'cwm_phone', true);
        $location = (string) get_user_meta($user_id, 'cwm_location', true);
        $email_verified = (string) get_user_meta($user_id, 'cwm_email_verified', true);

        $online_summary = self::compute_user_online_summary($user_id);
        $sessions = $online_summary['activeSessions'];
        $last_login_ts = $online_summary['lastLoginAt'] ? strtotime($online_summary['lastLoginAt']) : 0;
        $last_act_ts = $online_summary['lastActivityAt'] ? strtotime($online_summary['lastActivityAt']) : 0;
        $session_nonce = wp_create_nonce('shiva_cwm_session_nonce');

        ob_start(); ?>
        <div class="cwm-user-detail-header">
            <?php echo get_avatar($user_id, 64); ?>
            <div>
                <div class="cwm-user-detail-name"><?php echo esc_html($user->display_name); ?></div>
                <div class="cwm-user-detail-email"><?php echo esc_html($user->user_email); ?></div>
                <div style="margin-top:6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                    <span class="role-badge <?php echo esc_attr($role); ?>"><?php echo esc_html(ucfirst(str_replace('_', ' ', $role))); ?></span>
                    <span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;color:<?php echo $online_summary['isOnline'] ? '#15803d' : '#64748b'; ?>;">
                        <?php echo $online_summary['isOnline'] ? '🟢 Online' : '⚫ Offline'; ?>
                    </span>
                </div>
            </div>
        </div>

        <div class="cwm-user-detail-grid">
            <div class="cwm-detail-item"><div class="label">Username</div><div class="value">@<?php echo esc_html($user->user_login); ?></div></div>
            <div class="cwm-detail-item"><div class="label">User ID</div><div class="value">#<?php echo (int) $user_id; ?></div></div>
            <div class="cwm-detail-item"><div class="label">Registered</div><div class="value"><?php echo esc_html(wp_date('M j, Y', strtotime($user->user_registered))); ?></div></div>
            <div class="cwm-detail-item"><div class="label">Posts</div><div class="value"><?php echo (int) $posts; ?></div></div>
            <div class="cwm-detail-item"><div class="label">Writer Status</div><div class="value"><?php echo $writer_status ? esc_html(ucfirst($writer_status)) : 'Not Applied'; ?></div></div>
            <div class="cwm-detail-item"><div class="label">Email Verified</div><div class="value"><?php echo $email_verified === 'yes' ? '✅ Yes' : ($email_verified === 'no' ? '❌ No' : '—'); ?></div></div>
            <?php if ($role === 'author' || $role === 'content_writer' || $writer_status === 'approved'): ?>
                <div class="cwm-detail-item"><div class="label">Total Earned</div><div class="value" style="color:#27ae60;">Rs. <?php echo number_format($earnings, 2); ?></div></div>
                <div class="cwm-detail-item"><div class="label">Pending</div><div class="value" style="color:#f39c12;">Rs. <?php echo number_format($pending, 2); ?></div></div>
            <?php endif; ?>
            <?php if ($phone): ?><div class="cwm-detail-item"><div class="label">Phone</div><div class="value"><?php echo esc_html($phone); ?></div></div><?php endif; ?>
            <?php if ($location): ?><div class="cwm-detail-item"><div class="label">Location</div><div class="value"><?php echo esc_html($location); ?></div></div><?php endif; ?>
            <div class="cwm-detail-item"><div class="label">Login Status</div><div class="value"><?php echo $online_summary['isOnline'] ? '🟢 Online' : '⚫ Offline'; ?></div></div>
            <div class="cwm-detail-item"><div class="label">Active Sessions</div><div class="value"><?php echo (int) $online_summary['activeSessionsCount']; ?></div></div>
            <div class="cwm-detail-item">
                <div class="label">Last Activity</div>
                <div class="value"><?php echo $last_act_ts ? esc_html(human_time_diff($last_act_ts, time()) . ' ago (' . wp_date('M j, g:i A', $last_act_ts) . ')') : 'Never'; ?></div>
            </div>
            <div class="cwm-detail-item">
                <div class="label">Last Login</div>
                <div class="value"><?php echo $last_login_ts ? esc_html(wp_date('M j, Y g:i A', $last_login_ts)) : 'Never'; ?></div>
            </div>
        </div>

        <div style="margin-top:18px;border:1px solid #e2e8f0;border-radius:10px;padding:14px;background:#f8fafc;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
                <strong style="font-size:13px;color:#1e293b;">📱 Active Sessions (<?php echo (int) count($sessions); ?>)</strong>
                <?php if (!empty($sessions) && $user_id !== get_current_user_id()): ?>
                    <button type="button" class="cwm-btn cwm-btn-danger cwm-btn-sm shiva-cwm-force-logout-all" data-user-id="<?php echo (int) $user_id; ?>" data-nonce="<?php echo esc_attr($session_nonce); ?>">🚪 Force Logout All</button>
                <?php endif; ?>
            </div>
            <?php if (empty($sessions)): ?>
                <p style="margin:0;font-size:12px;color:#64748b;">No active app or web sessions.</p>
            <?php else: ?>
                <div style="display:flex;flex-direction:column;gap:8px;">
                    <?php foreach ($sessions as $s):
                        $created_ts = !empty($s['createdAt']) ? strtotime((string) $s['createdAt']) : 0;
                        $active_ts = !empty($s['lastActiveAt']) ? strtotime((string) $s['lastActiveAt']) : 0;
                    ?>
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;">
                            <div style="min-width:0;">
                                <div style="font-size:13px;font-weight:700;color:#1e293b;"><?php echo esc_html((string) $s['deviceName']); ?></div>
                                <div style="font-size:11px;color:#64748b;margin-top:2px;">
                                    <?php echo esc_html(strtoupper((string) $s['platform'])); ?> · <?php echo esc_html((string) $s['authMethod']); ?> · IP <?php echo esc_html((string) $s['ipMasked']); ?>
                                </div>
                                <div style="font-size:11px;color:#94a3b8;margin-top:2px;">
                                    Login: <?php echo $created_ts ? esc_html(wp_date('M j, g:i A', $created_ts)) : '—'; ?> · Active: <?php echo $active_ts ? esc_html(human_time_diff($active_ts, time()) . ' ago') : '—'; ?>
                                </div>
                            </div>
                            <button type="button" class="cwm-btn cwm-btn-outline cwm-btn-sm shiva-cwm-terminate-one" data-user-id="<?php echo (int) $user_id; ?>" data-sid="<?php echo esc_attr((string) $s['sid']); ?>" data-nonce="<?php echo esc_attr($session_nonce); ?>">Sign Out</button>
                        </div>
                    <?php endforeach; ?>
                </div>
            <?php endif; ?>
        </div>

        <script>
        (function($){
            $('.shiva-cwm-terminate-one').off('click').on('click', function(){
                var $btn = $(this).prop('disabled', true).text('...');
                $.post(ajaxurl, {
                    action: 'shiva_cwm_session_action',
                    mode: 'terminate_one',
                    user_id: $btn.data('user-id'),
                    sid: $btn.data('sid'),
                    nonce: $btn.data('nonce')
                }, function(res){
                    if (res && res.success) {
                        $('.cwm-view-user[data-user-id="' + $btn.data('user-id') + '"]').first().trigger('click');
                    } else {
                        $btn.prop('disabled', false).text('Sign Out');
                    }
                });
            });
            $('.shiva-cwm-force-logout-all').off('click').on('click', function(){
                var $btn = $(this).prop('disabled', true).text('Logging out...');
                $.post(ajaxurl, {
                    action: 'shiva_cwm_session_action',
                    mode: 'force_logout',
                    user_id: $btn.data('user-id'),
                    nonce: $btn.data('nonce')
                }, function(res){
                    if (res && res.success) {
                        location.reload();
                    } else {
                        $btn.prop('disabled', false).text('🚪 Force Logout All');
                    }
                });
            });
        })(jQuery);
        </script>

        <div style="margin-top:20px;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
            <a href="<?php echo esc_url(get_edit_user_link($user_id)); ?>" target="_blank" class="cwm-btn cwm-btn-outline cwm-btn-sm">✏️ Edit Profile</a>
            <button type="button" class="cwm-btn cwm-btn-outline cwm-btn-sm cwm-copy-btn" data-copy="<?php echo esc_attr($user->user_email); ?>">📋 Copy Email</button>
        </div>
        <?php
        wp_send_json_success(ob_get_clean());
    }

    public static function validate_upload_security(array $file): array {
        $allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        $finfo = function_exists('finfo_open') ? finfo_open(FILEINFO_MIME_TYPE) : false;
        $detected = ($finfo && !empty($file['tmp_name'])) ? finfo_file($finfo, $file['tmp_name']) : ($file['type'] ?? '');
        if ($finfo) {
            finfo_close($finfo);
        }

        if (!in_array($detected, $allowed, true)) {
            $file['error'] = 'Blocked unsafe upload: only JPEG, PNG, WebP, or GIF files are permitted.';
            return $file;
        }
        if ((int) ($file['size'] ?? 0) > 5 * 1024 * 1024) {
            $file['error'] = 'File exceeds 5 MB security limit.';
        }
        return $file;
    }

    private static function append_audit(int $actor_id, string $action, string $target_type, string $target_id, string $summary): void {
        $actor = get_userdata($actor_id);
        $logs = get_option('shiva_cms_audit_logs', []);
        if (!is_array($logs)) {
            $logs = [];
        }
        array_unshift($logs, [
            'actorId'   => $actor_id,
            'actorRole' => $actor ? self::resolved_role($actor) : 'system',
            'userId'    => $actor_id,
            'action'    => $action,
            'target'    => "{$target_type}:{$target_id}",
            'summary'   => $summary,
            'at'        => gmdate('c'),
        ]);
        update_option('shiva_cms_audit_logs', array_slice($logs, 0, 200), false);
    }

    public static function get_audit_logs(): WP_REST_Response {
        $logs = get_option('shiva_cms_audit_logs', []);
        return new WP_REST_Response(['logs' => is_array($logs) ? array_slice($logs, 0, 100) : []], 200);
    }

    private static function dispatch_fcm(string $topic, string $title, string $body, int $post_id, string $deep_link): void {
        $webhook_url = defined('SHIVA_FCM_WEBHOOK_URL') ? SHIVA_FCM_WEBHOOK_URL : '';
        $webhook_secret = defined('SHIVA_FCM_WEBHOOK_SECRET') ? SHIVA_FCM_WEBHOOK_SECRET : '';
        if (!$webhook_url || !$webhook_secret) {
            return;
        }
        wp_remote_post($webhook_url, [
            'timeout' => 5,
            'headers' => [
                'Content-Type'     => 'application/json',
                'X-Webhook-Secret' => $webhook_secret,
            ],
            'body' => wp_json_encode([
                'topic'    => $topic,
                'title'    => substr($title, 0, 140),
                'body'     => substr($body, 0, 280),
                'postId'   => $post_id,
                'deepLink' => $deep_link,
            ]),
        ]);
    }
}

Shiva_Blog_CMS_Connector::init();
