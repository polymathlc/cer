'use strict';
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { getStorage } = require('firebase-admin/storage');
const { onRequest } = require('firebase-functions/v2/https');
const { onDocumentCreated, onDocumentWritten } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { createService, createHttp, hash } = require('./service');
const { createBookingService, BOOKING_SOURCE } = require('./booking');
const { createDiagnosticService } = require('./diagnostic');
const { createDiagnosticReportService } = require('./diagnostic-report');
const { createTrialService } = require('./trial');
const { createTrialStore } = require('./trial-store');
const { createRevisionService, REVISION_SOURCE } = require('./revision');
const { createRevisionStore } = require('./revision-store');
const { createRepository } = require('./repository');
const { createStripe } = require('./stripe');
const { createMapsService, createMapsStore, MAPS_SOURCE } = require('./maps');
const { createPapersPlan, createPapersStore } = require('./papers-plan');
const { createNotebookService } = require('./notebook');
const { createNotebookStore } = require('./notebook-store');
const { createSchoolResultsService, createSchoolResultsStore } = require('./school-results');
const { createDailyQuestionService } = require('./daily-question');
const { createDailyQuestionStore } = require('./daily-question-store');
const { createChungGpt } = require('./daily-question-ai');
const { createPsleService } = require('./psle');
const { createPsleStore } = require('./psle-store');
const { createScanReader } = require('./diagnostic-rapid');
const { createDiagnosticTestService } = require('./diagnostic-test');
const { createDiagnosticTestStore } = require('./diagnostic-test-store');
// The centre's OpenAI key, the existing Firebase secret the homework helper and the
// visualiser use. Only dailyQuestion (Chung GPT marks typed answers), pslePortal
// (CER marking and Study Buddy for PSLE paper buyers) and the /test diagnostic
// functions (marking a diagnostic test) are given it.
const openaiKey = defineSecret('OPENAI_API_KEY');
// Chung GPT's backup route (daily-question-ai.js): the GEMINI_API_KEY Rapid add already
// uses. Without it a refused OpenAI call (out of credit, rate limited) reached every
// /psle Study Buddy child as "busy".
const geminiKey = defineSecret('GEMINI_API_KEY');
const chungGpt = () => createChungGpt({ apiKey: () => openaiKey.value(), geminiKey: () => geminiKey.value() });
initializeApp();
// Both keys arrive as environment variables written at deploy time from the GitHub
// repository secrets STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET (see
// tools/shop-deploy-setup.mjs). Without the secret key the page is told card
// payments are off and offers PayNow; without the webhook secret, payments are
// still recorded when the parent comes back from Stripe.
const repository = createRepository(getFirestore(), Timestamp);
const stripe = createStripe({ secretKey: process.env.STRIPE_SECRET_KEY });
const report = code => logger.warn(code);
// Trial lessons and enrolments on /schedule, paid by card with the same account.
const bookings = createBookingService({ repository, stripe, http: createHttp(report), hashIp: hash, report });
// Free diagnostic tests on /diagnostic, at the Master Class sessions on /schedule.
const diagnostics = createDiagnosticService({ repository, http: createHttp(report), hashIp: hash, report });
// The parent's diagnostic report page (/diagnostic/report/), read with the key in their emailed link.
const diagnosticReports = createDiagnosticReportService({ repository, http: createHttp(report) });
// Online trial lessons on /trial: one-time codes, class links, live Zoom link and worksheets.
const trials = createTrialService({
  store: createTrialStore(getFirestore(), Timestamp, { bucket: getStorage().bucket('mathgen--app.firebasestorage.app') }),
  http: createHttp(report), hashIp: hash, verifyIdToken: token => getAuth().verifyIdToken(token), report
});
// Exam countdown revision packs on /revision (and listed on /products): card or PayNow,
// then an access code by email. Kept under trialSettings/revisionPacks (see revision.js).
const revision = createRevisionService({
  store: createRevisionStore(getFirestore(), Timestamp, { bucket: getStorage().bucket('mathgen--app.firebasestorage.app') }),
  stripe, http: createHttp(report), hashIp: hash, verifyIdToken: token => getAuth().verifyIdToken(token),
  cardConfigured: !!process.env.STRIPE_SECRET_KEY, report
});
// Mr Chung's Maps library on /maps: the monthly subscription for people outside the centre.
const maps = createMapsService({
  store: createMapsStore(getFirestore(), Timestamp), stripe, http: createHttp(report),
  verifyIdToken: token => getAuth().verifyIdToken(token), report
});
// Polymath Papers on /papers: 7 days free, then a monthly plan; free for approved students.
const papers = createPapersPlan({
  store: createPapersStore(getFirestore()), stripe, http: createHttp(report), configured: !!process.env.STRIPE_SECRET_KEY,
  verifyIdToken: token => getAuth().verifyIdToken(token), report
});
// The mistake notebook on /notebook: every wrong worksheet and live-lesson question, and the weekly redo quiz.
const notebook = createNotebookService({
  store: createNotebookStore(getFirestore(), { bucket: getStorage().bucket('mathgen--app.firebasestorage.app') }),
  http: createHttp(report), verifyIdToken: token => getAuth().verifyIdToken(token), report
});
// School results on /results: parents add each school test and exam result with their family's link.
const schoolResults = createSchoolResultsService({ store: createSchoolResultsStore(getFirestore()), http: createHttp(report), report });
// The Free Question of the Day on /question and the home page: the questions, sign-ups
// (double opt-in), unsubscribes and the admin list. The morning emails are sent from
// GitHub Actions (tools/daily-question-send.mjs).
const dailyQuestions = createDailyQuestionService({
  store: createDailyQuestionStore(getFirestore(), Timestamp), http: createHttp(report), hashIp: hash,
  verifyIdToken: token => getAuth().verifyIdToken(token), report,
  ai: chungGpt()
});
// The PSLE papers buyers' portal on /psle: access codes made on /psle/#admin, the real
// PSLE Science papers, answer keys, videos, CER marking and Study Buddy, and nothing
// else of CER (buyers get no Firebase account; see psle.js).
const psle = createPsleService({
  store: createPsleStore(getFirestore(), Timestamp, { uidForEmail: async email => (await getAuth().getUserByEmail(email)).uid,
    bucket: getStorage().bucket('mathgen--app.firebasestorage.app') }),
  http: createHttp(report), hashIp: hash, verifyIdToken: token => getAuth().verifyIdToken(token), report,
  seed: require('./psle-seed.json'), concepts: require('./psle-seed-concepts.json'),
  ai: chungGpt()
});
// The /test diagnostic test site: the teacher sets up a test from the /math and /cer
// banks, the student sits it with a test code (no account), Chung GPT marks it the
// way Study Buddy does, and the report goes by topic and learning objective (see
// diagnostic-test.js).
const diagnosticTests = createDiagnosticTestService({
  scanReader: createScanReader({ apiKey: () => openaiKey.value(), geminiKey: () => geminiKey.value() }),
  store: createDiagnosticTestStore(getFirestore(), Timestamp, { uidForEmail: async email => (await getAuth().getUserByEmail(email)).uid,
    bucket: getStorage().bucket('mathgen--app.firebasestorage.app') }),
  http: createHttp(report), hashIp: hash, verifyIdToken: token => getAuth().verifyIdToken(token), report,
  ai: chungGpt()
});
const service = createService({
  repository, stripe,
  webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
  paidSessionHandlers: { [BOOKING_SOURCE]: bookings.handlePaidSession, [REVISION_SOURCE]: revision.handlePaidSession, [MAPS_SOURCE]: maps.handlePaidSession },
  planEvents: papers.planEvents,
  // The admin's Google sign-in on the products page, for sendShopReceipt.
  verifyIdToken: token => getAuth().verifyIdToken(token),
  report
});
const web = { region: 'us-central1', invoker: 'public', timeoutSeconds: 30, maxInstances: 3, concurrency: 20, memory: '256MiB' };
exports.createShopCheckout = onRequest(web, service.createCheckout);
exports.shopCheckoutStatus = onRequest(web, service.checkoutStatus);
exports.stripeShopWebhook = onRequest(web, service.webhook);
exports.sendShopReceipt = onRequest(web, service.sendReceipt);
// 🔔 Emails the centre about every new order on /products, card or PayNow (order-alert.js).
// Started by the order itself appearing, so it works even if the buyer closes the page.
// retry: a failed run is tried again; the fixed mail id means one email per order.
exports.shopOrderAlert = onDocumentCreated({ document: 'shop_orders/{code}', region: 'us-central1', timeoutSeconds: 60,
  memory: '256MiB', maxInstances: 3, retry: true }, async event => {
  if (event.data) await service.orderPlaced(event.params.code, event.data.data());
});
exports.createScheduleCheckout = onRequest(web, bookings.createCheckout);
exports.scheduleCheckoutStatus = onRequest(web, bookings.checkoutStatus);
exports.bookDiagnostic = onRequest(web, diagnostics.bookDiagnostic);
exports.diagnosticReport = onRequest(web, diagnosticReports.diagnosticReport);
exports.trialBooking = onRequest(web, trials.trialBooking);
exports.trialAdmin = onRequest(web, trials.trialAdmin);
exports.trialMaterial = onRequest(Object.assign({}, web, { timeoutSeconds: 120, concurrency: 10 }), trials.trialMaterial);
exports.revisionPack = onRequest(Object.assign({}, web, { timeoutSeconds: 120, concurrency: 10 }), revision.revisionPack);
exports.revisionPackAdmin = onRequest(web, revision.revisionPackAdmin);
exports.mapsLibrary = onRequest(web, maps.mapsLibrary);
exports.papersPlan = onRequest(web, papers.papersPlan);
// 📚 The centre approves a family that pays for Papers: their plan is set to end, so an
// approved student is never charged again, whether or not they open the page.
exports.papersApproval = onDocumentWritten({ document: 'studentAccess/{uid}', region: 'us-central1', timeoutSeconds: 60,
  memory: '256MiB', maxInstances: 3, retry: true }, async event => {
  const after = event.data && event.data.after;
  if (after && after.exists) await papers.accessChanged(event.params.uid, after.data());
});
exports.mistakeNotebook = onRequest(Object.assign({}, web, { timeoutSeconds: 60, memory: '512MiB' }), notebook.mistakeNotebook);
exports.schoolResults = onRequest(web, schoolResults.schoolResults);
exports.dailyQuestion = onRequest(Object.assign({}, web, { timeoutSeconds: 60, memory: '512MiB', secrets: [openaiKey, geminiKey] }), dailyQuestions.dailyQuestion);
// 120 s: Study Buddy's page help may try Chung GPT twice (psle.js sheetAsk).
exports.pslePortal = onRequest(Object.assign({}, web, { timeoutSeconds: 120, memory: '512MiB', secrets: [openaiKey, geminiKey] }), psle.pslePortal);
exports.psleAdmin = onRequest(web, psle.psleAdmin);
// Marking a whole test reads every answer's handwriting with Chung GPT, a few at a time.
exports.diagnosticTest = onRequest(Object.assign({}, web, { timeoutSeconds: 300, memory: '1GiB', concurrency: 10, secrets: [openaiKey, geminiKey] }), diagnosticTests.diagnosticTest);
exports.diagnosticTestAdmin = onRequest(Object.assign({}, web, { timeoutSeconds: 300, memory: '1GiB', concurrency: 10, secrets: [openaiKey, geminiKey] }), diagnosticTests.diagnosticTestAdmin);
// ☁️ /test scans read and marked in the cloud, one step per write of the job document,
// so closing the browser stops nothing (diagnostic-test.js scanStep). retry: a step whose
// run died is tried again once it is stale; a busy step throws so its event comes back.
exports.diagnosticScanStep = onDocumentWritten({ document: 'trialSettings/diagnosticTests/scanJobs/{code}', region: 'us-central1', timeoutSeconds: 540,
  memory: '1GiB', maxInstances: 4, retry: true, secrets: [openaiKey, geminiKey] }, async event => {
  const job = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null;
  if (!job || job.state !== 'queued') return;
  await diagnosticTests.scanStep(event.params.code, job.seq);
});
