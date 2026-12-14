'use strict';
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { onRequest } = require('firebase-functions/v2/https');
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
