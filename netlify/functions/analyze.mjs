import { getStore } from '@netlify/blobs';
import { analysisReady } from '../lib/analyze-core.mjs';

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

function analysisStore() {
  return getStore({ name: 'pnima-analysis', consistency: 'strong' });
}

function validJobId(value) {
  return /^[a-zA-Z0-9_-]{8,80}$/.test(String(value || ''));
}

export default async (req) => {
  const { ready, paths } = analysisReady();
  const url = new URL(req.url);

  if (req.method === 'GET') {
    const jobId = url.searchParams.get('job');
    if (!jobId) return json(200, { ready, paths });
    if (!validJobId(jobId)) return json(400, { error: 'bad-job' });
    const entry = await analysisStore().get(jobId, { type: 'json' });
    if (!entry) return json(200, { status: 'pending' });
    return json(200, entry);
  }

  if (req.method !== 'POST') return json(405, { error: 'method' });
  if (!ready) return json(503, { error: 'ai-unavailable' });

  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'bad-json' });
  }

  const jobId = validJobId(body?.jobId) ? body.jobId : crypto.randomUUID();
  await analysisStore().setJSON(jobId, { status: 'pending' });

  const backgroundUrl = new URL('/.netlify/functions/analyze-background', url.origin);
  const started = await fetch(backgroundUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, jobId })
  });
  if (!started.ok && started.status !== 202) {
    await analysisStore().setJSON(jobId, { status: 'failed', error: 'start-failed' });
    return json(502, { error: 'ai-failed' });
  }

  return json(202, { jobId, status: 'pending' });
};
