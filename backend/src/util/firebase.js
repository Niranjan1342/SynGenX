import fs from 'fs';
import admin from 'firebase-admin';
import { env } from './env.js';

let app;

export function getFirebaseApp() {
  if (app) return app;
  const configSource = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!configSource) return null;

  let config;
  try {
    // Try to parse as JSON string first.
    config = JSON.parse(configSource);
  } catch {
    // Otherwise treat as path to JSON file.
    try {
      const raw = fs.readFileSync(configSource, 'utf8');
      config = JSON.parse(raw);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Failed to read Firebase service account JSON', err);
      return null;
    }
  }

  app = admin.initializeApp({
    credential: admin.credential.cert(config),
  });
  return app;
}

export function getFirestore() {
  const a = getFirebaseApp();
  if (!a) return null;
  return admin.firestore();
}

