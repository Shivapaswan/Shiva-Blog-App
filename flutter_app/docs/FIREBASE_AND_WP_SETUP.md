# Firebase & WordPress REST API Integration Guide

## 1. WordPress REST API (HTTPS Only — XML-RPC Disabled)
Shiva Blog communicates exclusively with the WordPress REST API v2 over HTTPS:
- Base URL: `https://www.shivapaswan.com.np/wp-json/wp/v2`
- Endpoints used:
  - `GET /posts?page=1&per_page=15&_embed=1`
  - `GET /posts?categories=<id>&_embed=1`
  - `GET /posts?search=<query>&_embed=1`
  - `GET /categories?per_page=100`

### Category IDs Mapped from shivapaswan.com.np
| Feature Category | WordPress Category ID |
|---|---|
| Lok Sewa | `8` |
| Bank Jobs | `4` |
| Nepal Govt Jobs / Vacancy | `12` |
| NEB | `505` |
| SEE | `564` |
| Education News | `513` |
| Exam Notices | `7` |
| Career Guidance | `331` |
| Result | `11` |
| Trending / Popular | `473` |

### Server-Side Security Checklist (WordPress Host)
1. **Disable XML-RPC** completely in `.htaccess` or Nginx (`deny all` on `/xmlrpc.php`).
2. **Never store WordPress administrator credentials** inside the mobile or web app.
3. **Apply Rate Limiting** (Cloudflare WAF or Nginx `limit_req_zone` — e.g. 90 requests/min per IP on `/wp-json/wp/v2/*`).
4. **Enforce HTTPS + HSTS** across `www.shivapaswan.com.np`.

## 2. Firebase Configuration (External Credentials Required)
To activate Firebase Cloud Messaging (FCM), Auth, and Firestore sync in the native Flutter build:
1. Create or open your project in the Firebase Console (`hale-badge-g6t0w` or your production project).
2. Register Android app (`np.com.shivapaswan.blog`) and download `google-services.json` into `android/app/google-services.json`.
3. Register iOS app (`np.com.shivapaswan.blog`) and download `GoogleService-Info.plist` into `ios/Runner/GoogleService-Info.plist`.
4. Run `flutterfire configure` to generate `lib/firebase_options.dart`.
5. Upload your Apple APNs Auth Key (`.p8`) under Firebase Console -> Project Settings -> Cloud Messaging for iOS push delivery.
6. Configure a WordPress webhook or Cloud Function (using Firebase Admin SDK on your server—never inside the app) to publish topic messages when new posts are published:
   - `new_posts`
   - `vacancies`
   - `see_neb_results`
   - `exam_routines`
