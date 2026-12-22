import { getStore } from '@netlify/blobs';
import { runAnalysis } from '../lib/analyze-core.mjs';

function validJobId(value) {
  return /^[a-zA-Z0-9_-]{8,80}$/.test(String(value || ''));
}

export default async (req) => {
  console.log('analyze-background-start');
  let body;
  try {
    body = await req.json();
  } catch {
    console.log('analyze-background-bad-json');
    return;
  }

  const jobId = body?.jobId;
  if (!validJobId(jobId)) {
    console.log('analyze-background-bad-job');
    return;
  }

  const store = getStore({ name: 'pnima-analysis', consistency: 'strong' });
  try {
    const result = await runAnalysis(body);
    if (result?.body?.archetype) {
      await store.setJSON(jobId, { status: 'done', analysis: result.body });
      console.log('analyze-background-ok', jobId, result.body.model || '');
      return;
    }
    await store.setJSON(jobId, { status: 'failed', error: result?.body?.error || 'ai-failed' });
    console.log('analyze-background-fail', jobId, result?.body?.error || 'ai-failed');
  } catch (err) {
    await store.setJSON(jobId, { status: 'failed', error: 'ai-failed' });
    console.log('analyze-background-crash', jobId, String(err && err.message ? err.message : err).slice(0, 180));
  }
};

export const config = { background: true };
