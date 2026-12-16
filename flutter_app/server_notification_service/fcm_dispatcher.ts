/**
 * Server-Side Firebase Cloud Messaging Dispatcher (Run ONLY on your backend server / Cloud Run).
 * Never bundle Firebase Admin credentials or service accounts inside the Flutter app.
 */
import crypto from 'crypto';
import express from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';

const ALLOWED_TOPICS = new Set(['new_posts', 'vacancies', 'see_neb_results', 'exam_routines']);

// Uses Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS) on the server
const adminApp = getApps().length > 0 ? getApp() : initializeApp();
const messaging = getMessaging(adminApp);

const app = express();
app.use(express.json({ limit: '32kb' }));

app.post('/webhook/wordpress-publish', async (req, res) => {
  const secret = process.env.WP_NOTIFICATION_WEBHOOK_SECRET || '';
  const headerSecret = String(req.headers['x-webhook-secret'] || '');
  if (!secret || secret.length < 16) {
    res.status(503).json({ error: 'Server webhook secret missing' });
    return;
  }

  const a = Buffer.from(secret);
  const b = Buffer.from(headerSecret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({ error: 'Unauthorized webhook caller' });
    return;
  }

  const { topic, title, body, postId, deepLink } = req.body || {};
  if (!ALLOWED_TOPICS.has(topic) || typeof title !== 'string' || typeof body !== 'string') {
    res.status(400).json({ error: 'Invalid notification payload' });
    return;
  }
  if (typeof postId !== 'number' || !Number.isInteger(postId) || postId <= 0) {
    res.status(400).json({ error: 'Invalid postId' });
    return;
  }
  if (typeof deepLink !== 'string' || !/^https:\/\/(www\.)?shivapaswan\.com\.np\/.+$/.test(deepLink)) {
    res.status(400).json({ error: 'Deep link must use HTTPS on shivapaswan.com.np' });
    return;
  }

  const messageId = await messaging.send({
    topic,
    notification: {
      title: title.slice(0, 120),
      body: body.slice(0, 240),
    },
    data: {
      topic,
      post_id: String(postId),
      deep_link: deepLink,
    },
    android: {
      priority: 'high',
      notification: { channelId: 'shiva_blog_alerts', color: '#EA580C' },
    },
    apns: {
      payload: { aps: { sound: 'default', badge: 1 } },
    },
  });

  res.json({ dispatched: true, messageId });
});

app.listen(Number(process.env.PORT || 8080));
