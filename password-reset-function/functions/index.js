'use strict';
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { createService } = require('./service');
const { createRepository, createAuthAdapter } = require('./repository');

initializeApp();
const service = createService({
  store: createRepository(getFirestore(), Timestamp),
  auth: createAuthAdapter(getAuth()),
  report: code => logger.info(code)
});

// https://us-central1-mathgen--app.cloudfunctions.net/polymathPasswordReset
exports.polymathPasswordReset = onRequest({
  region: 'us-central1', invoker: 'public', timeoutSeconds: 30,
  maxInstances: 3, concurrency: 20, memory: '256MiB'
}, service.handler);

// 🎁 Free trial links: every 30 minutes, each approved trial whose 10 days are over is
// turned into "revoked" (trialEnded) and its Polymath Online row is closed. See trial.js.
exports.polymathTrialExpiry = onSchedule({
  region: 'us-central1', schedule: 'every 30 minutes', timeZone: 'Asia/Singapore',
  timeoutSeconds: 120, maxInstances: 1, memory: '256MiB', retryCount: 1
}, async () => { await service.trial.sweep(); });
