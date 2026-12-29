import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError, apply, preflightDraft } from './domain.mjs';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const hash = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const requestIdPattern = /^[0-9a-f-]{36}$/i;
const proofIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const MAX_PROOF_BYTES = 2 * 1024 * 1024;
const MAX_REQUEST_BYTES = 2_800_000;

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

async function input(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new AppError(415, 'Send a JSON request.');
  }
  if (Number(request.headers.get('content-length')) > MAX_REQUEST_BYTES) throw new AppError(413, 'Request is too large.');
  const raw = await request.text();
  const size = Buffer.byteLength(raw);
  if (size > MAX_REQUEST_BYTES) throw new AppError(413, 'Request is too large.');
  let data;
  try {
    data = JSON.parse(raw);
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error();
  } catch { throw new AppError(400, 'Request must be a JSON object.'); }
  if (size > 16000 && data.action !== 'attach_proof') throw new AppError(413, 'Request is too large.');
  return data;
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
  return { workspace: workspace.id.slice(0, 8), expiresAt: workspace.expiresAt, role,
    submissions: workspace.submissions, demoId: workspace.demoId, selectedId };
}

function buildSample(workspace, now) {
  const date = days => new Date(now.getTime() + days * 86_400_000);
  const submit = (fields, ago) => {
    const id = apply(workspace, 'marketing', { action: 'submit', ...fields }, date(-ago));
    return workspace.submissions.find(item => item.id === id);
  };
  const loan = submit({
    title: 'Personal loan landing page', product: 'Personal loan', channel: 'Affiliate',
    partner: 'RateBridge', url: 'https://ratebridge.example/clearpath-personal-loan', launch: date(3).toISOString().slice(0, 10),
    copy: 'Payments from $199/month.\nExplore personal loans with ClearPath.\nWe may earn a commission if you apply through links on this page.',
    evidence: 'Demo offer brief PL-104. Pricing approved general eligibility copy. The monthly payment claim needs support from complete offer terms.'
  }, 1);
  const card = submit({
    title: 'Rewards card welcome email', product: 'Credit card', channel: 'Email', launch: date(6).toISOString().slice(0, 10),
    copy: 'Earn rewards on eligible purchases. No annual fee. See your card terms for details.',
    evidence: 'Demo offer brief CC-203. Confirm the fee and accompanying offer terms.'
  }, 0.5);
  apply(workspace, 'compliance', { action: 'claim', id: card.id, revision: card.revision, version: 1 }, date(-0.25));
  const mortgage = submit({
    title: 'Mortgage prequalification guide', product: 'Mortgage', channel: 'Web', launch: date(5).toISOString().slice(0, 10),
    url: 'https://clearpath.example/mortgage-guide',
    copy: 'Explore mortgage prequalification. This is an estimate and does not guarantee loan approval.',
    evidence: 'Demo product brief MP-018. Prequalification is an estimate based on the information the applicant provides.'
  }, 2);
  apply(workspace, 'compliance', { action: 'claim', id: mortgage.id, revision: mortgage.revision, version: 1 }, date(-1.5));
  apply(workspace, 'compliance', {
    action: 'approve', id: mortgage.id, revision: mortgage.revision, version: 1,
    note: 'Approved the demo guide’s prequalification statement against MP-018.', confirmed: true
  }, date(-1));
  workspace.demoId = loan.id;
}

function validateProof(command) {
  if (typeof command.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(command.data)) throw new AppError(422, 'Choose a PDF, PNG, or JPEG proof.');
  const bytes = Buffer.from(command.data, 'base64');
  if (bytes.length > MAX_PROOF_BYTES) throw new AppError(413, 'Creative proofs may be up to 2 MB.');
  const formats = [
    ['application/pdf', '.pdf', '255044462d'],
    ['image/png', '.png', '89504e470d0a1a0a'],
    ['image/jpeg', '.jpg', 'ffd8ff']
  ];
  const format = formats.find(([, , prefix]) => bytes.subarray(0, 8).toString('hex').startsWith(prefix));
  if (!format) throw new AppError(422, 'Choose a PDF, PNG, or JPEG proof.');
  const [type, extension] = format;
  const stem = (typeof command.name === 'string' ? command.name : '').replace(/\.[^.]+$/, '').replace(/[^a-z0-9 _.-]/gi, '').trim().slice(0, 80);
  return { id: randomUUID(), name: (stem || 'creative-proof') + extension, type, size: bytes.length, data: bytes.toString('base64') };
}

function proofMetadata(proof) {
  return { id: proof.id, name: proof.name, type: proof.type, size: proof.size };
}

export function makeHandler(store, clock = () => new Date()) {
  return async function handle(request) {
    try {
      const now = clock();
      const auth = request.headers.get('authorization');
      if (request.method === 'GET') {
        const { id, key } = workspaceId(auth);
        const stored = await store.read(id);
        const workspace = stored?.value;
        const role = authorizedRole(workspace, key, now);
        const proofId = new URL(request.url).searchParams.get('proof');
        if (proofId) {
          const linked = workspace.submissions.some(item => item.versions.some(version => version.proof?.id === proofId) ||
            item.placement?.followups.some(followup => followup.corrections?.some(correction => correction.proof?.id === proofId)));
          if (!proofIdPattern.test(proofId) || !linked) {
            throw new AppError(404, 'Creative proof unavailable.');
          }
          const proof = await store.readProof(id, proofId);
          if (!proof) throw new AppError(404, 'Creative proof unavailable.');
          return json(proof);
        }
        return json(view(workspace, role));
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
        if (command.sample === true) buildSample(value, now);
        await store.create(id, value);
        return json({ marketing: id + '.' + marketing, compliance: id + '.' + compliance, expiresAt: value.expiresAt }, 201);
      }
      const { id, key } = workspaceId(auth);
      if (['preflight', 'attach_proof'].includes(command.action)) {
        const stored = await store.read(id);
        const role = authorizedRole(stored?.value, key, now);
        if (command.action === 'preflight') return json({ findings: preflightDraft(role, command) });
        if (role !== 'marketing') throw new AppError(403, 'Marketing can attach creative proofs.');
        const proof = validateProof(command);
        await store.createProof(id, proof, stored.value.expiresAt);
        return json(proofMetadata(proof), 201);
      }
      if (!requestIdPattern.test(command.requestId ?? '')) throw new AppError(400, 'A valid request ID is required.');
      const commandHash = hash(JSON.stringify(command));
      let proof = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const stored = await store.read(id, true);
        const role = authorizedRole(stored?.value, key, now);
        const workspace = stored.value;
        const replay = workspace.operations.find(operation => operation.id === command.requestId && operation.role === role);
        if (replay) {
          if (replay.hash !== commandHash) throw new AppError(409, 'This request ID was used for a different action.');
          return json(view(workspace, role, replay.selectedId));
        }
        if (command.proofId && !proof && ['submit', 'revise', 'submit_correction'].includes(command.action)) {
          if (role !== 'marketing') throw new AppError(403, 'Marketing can attach creative proofs.');
          if (typeof command.proofId !== 'string' || !proofIdPattern.test(command.proofId)) throw new AppError(422, 'Choose a valid creative proof.');
          const uploaded = await store.readProof(id, command.proofId);
          if (!uploaded) throw new AppError(422, 'This creative proof is unavailable. Choose the file again.');
          proof = proofMetadata(uploaded);
        }
        const selectedId = apply(workspace, role, { ...command, proof }, now);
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
  const proofs = new Map();
  return {
    async create(id, value) { map.set(id, { value: structuredClone(value), version: 1 }); },
    async read(id) { return structuredClone(map.get(id)); },
    async createProof(id, proof) { proofs.set(id + '/' + proof.id, structuredClone(proof)); },
    async readProof(id, proofId) { return structuredClone(proofs.get(id + '/' + proofId)); },
    async replace(id, value, version) {
      if (map.get(id)?.version !== version) return false;
      map.set(id, { value: structuredClone(value), version: version + 1 });
      return true;
    }
  };
}
