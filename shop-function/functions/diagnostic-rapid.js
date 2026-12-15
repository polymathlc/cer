'use strict';

// Firebase only packages the functions directory. The predeploy hook stages the
// same CER reader and review formatter used in the repository and browser.
const { existsSync } = require('node:fs');
const { createChungGpt, GEMINI_DEFAULT_MODEL } = require('./daily-question-ai');
const scanReview = require(existsSync(__dirname + '/scan-review.js') ? './scan-review.js' : '../../test/scan-review.js');

function createScanReader({ apiKey, geminiKey, fetchImpl = fetch }) {
  const backup = createChungGpt({ apiKey: '', geminiKey, fetchImpl });
  return async function read(prompt, image) {
    const { createRapidAiRouter, RAPID_PLUS_OPENAI_MODEL } = await import(
      existsSync(__dirname + '/rapid-ai-routing.mjs') ? './rapid-ai-routing.mjs' : '../../rapid-import/functions/ai-routing.js'
    );
    const route = createRapidAiRouter({
      openaiKey: apiKey, fetchImpl,
      // Only the two providers already configured for /test receive scans.
      getKimiKey: async () => '',
      generateGemini: async (text, images, timeoutMs) => {
        const value = await backup.ask(text, { images: images.map(data => ({ mimeType: 'image/jpeg', data })),
          json: true, effort: 'medium', maxTokens: 10000, timeoutMs });
        return { text: JSON.stringify(value), candidates: [{ finishReason: 'STOP' }] };
      }
    });
    const result = await route(prompt, [image], { plusRead: true }, response => {
      const data = JSON.parse(response.text);
      if (!data.kind || !Array.isArray(data.questions) ||
          (['questions', 'both'].includes(data.kind) && !data.questions.some(q => q && q.text))) {
        throw new Error('Incomplete scan reading');
      }
    });
    return { page: JSON.parse(result.text), rapidPlus: { asked: RAPID_PLUS_OPENAI_MODEL, engine: result.engine,
      model: result.engine === 'openai' ? RAPID_PLUS_OPENAI_MODEL : GEMINI_DEFAULT_MODEL } };
  };
}

module.exports = { createScanReader, scanReview };
