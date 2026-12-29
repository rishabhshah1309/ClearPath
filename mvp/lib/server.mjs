import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError, apply, preflightDraft } from './domain.mjs';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const hash = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const requestIdPattern = /^[0-9a-f-]{36}$/i;

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

async function input(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new AppError(415, 'Send a JSON request.');
  }
  if (Number(request.headers.get('content-length')) > 16000) throw new AppError(413, 'Request is too large.');
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 16000) throw new AppError(413, 'Request is too large.');
  try {
    const data = JSON.parse(raw);
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error();
    return data;
  } catch { throw new AppError(400, 'Request must be a JSON object.'); }
}

function workspaceId(token) {
  const match = /^Bearer ([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(token ?? '');
  if (!match) throw new AppError(401, 'Open a valid session link.');
  return { id: match[1], key: match[2] };
}

function authorizedRole(workspace, key, now) {
  if (!workspace || workspace.expiresAt <= now.toISOString()) throw new AppError(401, 'This workspace is unavailable or has expired.');
  const keyHash = Buffer.from(hash(key), 'hex');
  const role = ['marketing', 'compliance'].find(name => timingSafeEqual(keyHash, Buffer.from(workspace.keys[name], 'hex')));
  if (!role) throw new AppError(401, 'Open a valid session link.');
  return role;
}

function view(workspace, role, selectedId) {
  return { workspace: workspace.id.slice(0, 8), expiresAt: workspace.expiresAt, role, submissions: workspace.submissions, selectedId };
}

export function makeHandler(store, clock = () => new Date()) {
  return async function handle(request) {
    try {
      const now = clock();
      const auth = request.headers.get('authorization');
      if (request.method === 'GET') {
        const { id, key } = workspaceId(auth);
        const stored = await store.read(id);
        return json(view(stored?.value, authorizedRole(stored?.value, key, now)));
      }
      if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
      const origin = request.headers.get('origin');
      if (origin && origin !== new URL(request.url).origin) throw new AppError(403, 'Requests must come from the ClearPath app.');
      const command = await input(request);
      if (command.action === 'create') {
        const id = randomBytes(16).toString('hex');
        const marketing = secret();
        const compliance = secret();
        const value = {
          id, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + WEEK_MS).toISOString(),
          keys: { marketing: hash(marketing), compliance: hash(compliance) }, submissions: [], operations: []
        };
        await store.create(id, value);
        return json({ marketing: id + '.' + marketing, compliance: id + '.' + compliance, expiresAt: value.expiresAt }, 201);
      }
      const { id, key } = workspaceId(auth);
      if (command.action === 'preflight') {
        const stored = await store.read(id);
        const role = authorizedRole(stored?.value, key, now);
        return json({ findings: preflightDraft(role, command) });
      }
      if (!requestIdPattern.test(command.requestId ?? '')) throw new AppError(400, 'A valid request ID is required.');
      const commandHash = hash(JSON.stringify(command));
      for (let attempt = 0; attempt < 4; attempt++) {
        const stored = await store.read(id, true);
        const role = authorizedRole(stored?.value, key, now);
        const workspace = stored.value;
        const replay = workspace.operations.find(operation => operation.id === command.requestId && operation.role === role);
        if (replay) {
          if (replay.hash !== commandHash) throw new AppError(409, 'This request ID was used for a different action.');
          return json(view(workspace, role, replay.selectedId));
        }
        const selectedId = apply(workspace, role, command, now);
        workspace.operations.push({ id: command.requestId, role, hash: commandHash, selectedId });
        if (workspace.operations.length > 750) workspace.operations.shift();
        if (await store.replace(id, workspace, stored.version)) return json(view(workspace, role, selectedId));
      }
      throw new AppError(409, 'Other changes are being saved. Refresh and try again.');
    } catch (error) {
      if (error instanceof AppError) return json({ error: error.message }, error.status);
      console.error('ClearPath workspace operation failed', error?.name, error?.code);
      return json({ error: 'The workspace is temporarily unavailable. Try again shortly.' }, 503);
    }
  };
}

export function memoryStore() {
  const map = new Map();
  return {
    async create(id, value) { map.set(id, { value: structuredClone(value), version: 1 }); },
    async read(id) { return structuredClone(map.get(id)); },
    async replace(id, value, version) {
      if (map.get(id)?.version !== version) return false;
      map.set(id, { value: structuredClone(value), version: version + 1 });
      return true;
    }
  };
}
