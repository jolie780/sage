import { getGeminiApiKey, sendJson } from './_lib/dataset.js';
import { guardApiRequest } from './_lib/security.js';

export default async function handler(req, res) {
  if (!guardApiRequest(req, res, {
    methods: ['GET'],
    bucket: 'health',
    maxPerMin: 60,
    maxPerHour: 600,
    requirePasscode: false
  })) {
    return;
  }

  const aiConfigured = Boolean(getGeminiApiKey());
  const passcodeRequired = Boolean(
    typeof process.env.SAGE_ACCESS_CODE === 'string' && process.env.SAGE_ACCESS_CODE.trim()
  );

  return sendJson(res, 200, {
    ok: true,
    aiConfigured,
    passcodeRequired
  });
}
