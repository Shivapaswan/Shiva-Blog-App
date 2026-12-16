=== Shiva Blog CMS Connector ===
Contributors: shivapaswan
Requires at least: 6.2
Tested up to: 6.7
Requires PHP: 8.0
Stable tag: 2.6.0
License: GPLv2 or later

Secure WordPress REST API bridge for the Shiva Blog Mobile & Web CMS with Content Writer Manager (CWM) role enforcement, profile & avatar management, and authenticated article comments.

== Installation ==
1. Upload `shiva-blog-cms-connector.zip` via **Plugins -> Add New -> Upload Plugin** in WordPress Admin.
2. Activate the plugin **Shiva Blog CMS Connector**.
3. Open **Settings -> Shiva Blog CMS** to verify XML-RPC is disabled, CWM role endpoints are active, and Rank Math SEO integration is enabled.
4. New registrations start strictly as **Subscriber** and can apply via `writer-apply` (`/wp-json/shiva-cms/v1/writer-apply` or `[shiva_writer_apply]`).
5. Administrators and **Content Writer Manager** users manage writer applications, promotions, and suspensions from WordPress or the CMS Studio.
6. Signed-in users and writers can update their profile & avatar via `/wp-json/shiva-cms/v1/profile` and `/wp-json/shiva-cms/v1/profile/avatar`, and post comments via `/wp-json/shiva-cms/v1/posts/<id>/comments`.
