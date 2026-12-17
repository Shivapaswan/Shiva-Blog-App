import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  BlogArticle,
  NotificationPreferences,
  ThemeMode,
  UserProfileData,
} from '../types/blog';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

const pendingDisplayNames = new Map<string, string>();
let wpAppBearerToken: string | null = null;

export function setWpAppBearerToken(token: string | null): void {
  wpAppBearerToken = token && token.trim() ? token.trim() : null;
}

export function getWpAppBearerToken(): string | null {
  return wpAppBearerToken;
}

export function mapFirebaseAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please switch to Login.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 6 characters.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    case 'auth/operation-not-allowed':
      return 'Email & Password sign-in is not yet enabled in Firebase Authentication Console (enable Email/Password under Authentication -> Sign-in method).';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing login.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed. Please try again.';
  }
}

export async function signInWithGoogleAccount(): Promise<User> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error) {
    throw new Error(mapFirebaseAuthError(error));
  }
}

export async function signInWithEmailPassword(email: string, password: string): Promise<User> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!password || password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  try {
    const result = await signInWithEmailAndPassword(auth, cleanEmail, password);
    return result.user;
  } catch (error) {
    throw new Error(mapFirebaseAuthError(error));
  }
}

export async function registerWithEmailUsernamePassword(
  email: string,
  username: string,
  password: string
): Promise<User> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanUsername = username.trim().replace(/\s+/g, ' ');

  if (!cleanUsername || cleanUsername.length < 2 || cleanUsername.length > 40) {
    throw new Error('Username must be between 2 and 40 characters.');
  }
  if (!cleanEmail || cleanEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!password || password.length < 6 || password.length > 128) {
    throw new Error('Password must be between 6 and 128 characters.');
  }

  pendingDisplayNames.set(cleanEmail, cleanUsername);
  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    await updateProfile(cred.user, { displayName: cleanUsername });
    await cred.user.reload().catch(() => {});
    // Send verification email in background so Bootstrap/verified status can be completed
    sendEmailVerification(cred.user).catch(() => {});
    return auth.currentUser || cred.user;
  } catch (error) {
    throw new Error(mapFirebaseAuthError(error));
  } finally {
    setTimeout(() => pendingDisplayNames.delete(cleanEmail), 10_000);
  }
}

export async function sendResetPassword(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter your account email first to receive a password reset link.');
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (error) {
    throw new Error(mapFirebaseAuthError(error));
  }
}

export function getClientDeviceHeaders(): Record<string, string> {
  if (typeof navigator === 'undefined') {
    return { 'X-Device-Name': 'Web Browser', 'X-Device-Platform': 'web' };
  }
  const ua = navigator.userAgent || '';
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';

  let os = 'Web';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return {
    'X-Device-Name': `${browser} on ${os}`,
    'X-Device-Platform': 'web',
  };
}

export async function signOutAccount(): Promise<void> {
  try {
    if (wpAppBearerToken) {
      await fetch('/api/auth/wp/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${wpAppBearerToken}` },
      });
    } else {
      const token = await auth.currentUser?.getIdToken();
      if (token) {
        await fetch('/api/auth/wp/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
        await fetch('/api/auth/revoke', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    }
  } catch {
    // Proceed with client signOut even if offline
  } finally {
    wpAppBearerToken = null;
  }
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export async function authorizedServerFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const user = auth.currentUser;
  let token = wpAppBearerToken || (user ? await user.getIdToken() : null);
  if (!token) throw new Error('Not signed in');

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const deviceHeaders = getClientDeviceHeaders();
  if (!headers.has('X-Device-Name')) {
    headers.set('X-Device-Name', deviceHeaders['X-Device-Name']);
  }
  if (!headers.has('X-Device-Platform')) {
    headers.set('X-Device-Platform', deviceHeaders['X-Device-Platform']);
  }
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  let res = await fetch(input, { ...init, headers });
  if (res.status === 401) {
    const body = (await res.clone().json().catch(() => ({}))) as { code?: string };
    if (user && !wpAppBearerToken && body.code === 'TOKEN_EXPIRED') {
      token = await user.getIdToken(true);
      headers.set('Authorization', `Bearer ${token}`);
      res = await fetch(input, { ...init, headers });
    } else if (body.code === 'TOKEN_REVOKED' || body.code === 'SESSION_EXPIRED') {
      wpAppBearerToken = null;
      if (user) await signOut(auth);
      throw new Error('Your session expired or was revoked. Please sign in again.');
    }
  }
  return res;
}

export async function ensureUserProfile(
  user: User,
  defaults: { themePreference: ThemeMode; prefs: NotificationPreferences }
): Promise<UserProfileData> {
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: String(data.uid),
        displayName: String(data.displayName || user.displayName || 'Reader'),
        email: String(data.email || user.email || ''),
        photoURL: data.photoURL ? String(data.photoURL) : user.photoURL || undefined,
        themePreference: (data.themePreference as ThemeMode) || defaults.themePreference,
        notifyNewPosts: Boolean(data.notifyNewPosts ?? defaults.prefs.notifyNewPosts),
        notifyVacancies: Boolean(data.notifyVacancies ?? defaults.prefs.notifyVacancies),
        notifyResults: Boolean(data.notifyResults ?? defaults.prefs.notifyResults),
        notifyExamRoutines: Boolean(data.notifyExamRoutines ?? defaults.prefs.notifyExamRoutines),
      };
    }

    const pendingName = user.email
      ? pendingDisplayNames.get(user.email.trim().toLowerCase())
      : undefined;
    const displayName = (pendingName || user.displayName || 'Shiva Blog Reader').slice(0, 100);
    const email = (user.email || '').slice(0, 160);
    const payload: Record<string, unknown> = {
      uid: user.uid,
      displayName,
      email,
      themePreference: defaults.themePreference,
      notifyNewPosts: defaults.prefs.notifyNewPosts,
      notifyVacancies: defaults.prefs.notifyVacancies,
      notifyResults: defaults.prefs.notifyResults,
      notifyExamRoutines: defaults.prefs.notifyExamRoutines,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.photoURL) {
      payload.photoURL = user.photoURL.slice(0, 500);
    }

    await setDoc(ref, payload);
    return {
      uid: user.uid,
      displayName,
      email,
      photoURL: user.photoURL || undefined,
      themePreference: defaults.themePreference,
      ...defaults.prefs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function updateFirebaseAuthUserProfile(updates: {
  displayName?: string;
  photoURL?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const payload: { displayName?: string; photoURL?: string | null } = {};
  if (typeof updates.displayName === 'string' && updates.displayName.trim()) {
    payload.displayName = updates.displayName.trim().slice(0, 100);
  }
  if (typeof updates.photoURL === 'string') {
    if (updates.photoURL.startsWith('https://') && updates.photoURL.length <= 500) {
      payload.photoURL = updates.photoURL;
    } else if (updates.photoURL === '') {
      payload.photoURL = null;
    }
  }
  if (Object.keys(payload).length > 0) {
    await updateProfile(user, payload).catch(() => {});
  }
}

export async function updateCloudPreferences(
  uid: string,
  updates: {
    displayName?: string;
    photoURL?: string;
    themePreference?: ThemeMode;
    notifyNewPosts?: boolean;
    notifyVacancies?: boolean;
    notifyResults?: boolean;
    notifyExamRoutines?: boolean;
  }
): Promise<void> {
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.isAnonymous || activeUser.uid !== uid || !/^[a-zA-Z0-9_-]+$/.test(uid)) {
    return;
  }
  const userPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const existing = snap.data();

    const nextDoc: Record<string, unknown> = {
      uid: existing.uid,
      displayName: (updates.displayName ?? existing.displayName ?? 'Reader').slice(0, 100),
      email: existing.email,
      themePreference: updates.themePreference ?? existing.themePreference ?? 'system',
      notifyNewPosts: updates.notifyNewPosts ?? existing.notifyNewPosts ?? true,
      notifyVacancies: updates.notifyVacancies ?? existing.notifyVacancies ?? true,
      notifyResults: updates.notifyResults ?? existing.notifyResults ?? true,
      notifyExamRoutines: updates.notifyExamRoutines ?? existing.notifyExamRoutines ?? true,
      createdAt: existing.createdAt,
      updatedAt: serverTimestamp(),
    };
    if (updates.photoURL !== undefined) {
      const cleanPhoto = updates.photoURL.trim();
      if (cleanPhoto && cleanPhoto.length <= 500) {
        nextDoc.photoURL = cleanPhoto;
      }
    } else if (existing.photoURL) {
      nextDoc.photoURL = existing.photoURL;
    }

    await setDoc(ref, nextDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function fetchCloudBookmarks(uid: string): Promise<
  Array<{
    postId: number;
    title: string;
    slug: string;
    link: string;
    excerpt: string;
    categoryName: string;
    publishedDate: string;
    featuredImage: string;
  }>
> {
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.isAnonymous || activeUser.uid !== uid || !/^[a-zA-Z0-9_-]+$/.test(uid)) {
    return [];
  }
  const path = `users/${uid}/bookmarks`;
  try {
    const q = query(
      collection(db, 'users', uid, 'bookmarks'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        postId: Number(data.postId),
        title: String(data.title),
        slug: String(data.slug),
        link: String(data.link),
        excerpt: String(data.excerpt || ''),
        categoryName: String(data.categoryName || 'News'),
        publishedDate: String(data.publishedDate),
        featuredImage: String(data.featuredImage || ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudBookmark(uid: string, article: BlogArticle): Promise<void> {
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.isAnonymous || activeUser.uid !== uid || !/^[a-zA-Z0-9_-]+$/.test(uid)) {
    return;
  }
  const bookmarkId = String(article.id);
  const path = `users/${uid}/bookmarks/${bookmarkId}`;
  try {
    const ref = doc(db, 'users', uid, 'bookmarks', bookmarkId);
    const safeLink = article.link.startsWith('https://')
      ? article.link.slice(0, 500)
      : `https://www.shivapaswan.com.np/${article.slug}`;

    const payload: Record<string, unknown> = {
      ownerId: uid,
      postId: bookmarkId,
      title: (article.title || 'Saved Notice').slice(0, 300),
      slug: (article.slug || `post-${article.id}`).slice(0, 240),
      link: safeLink,
      excerpt: (article.excerpt || '').slice(0, 1000),
      categoryName: (article.categories[0]?.name || 'Education News').slice(0, 80),
      publishedDate: (article.date || new Date().toISOString()).slice(0, 40),
      createdAt: serverTimestamp(),
    };
    if (article.featuredImage && article.featuredImage.length <= 500) {
      payload.featuredImage = article.featuredImage;
    }

    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeCloudBookmark(uid: string, postId: number): Promise<void> {
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.isAnonymous || activeUser.uid !== uid || !/^[a-zA-Z0-9_-]+$/.test(uid)) {
    return;
  }
  const bookmarkId = String(postId);
  const path = `users/${uid}/bookmarks/${bookmarkId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', bookmarkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
