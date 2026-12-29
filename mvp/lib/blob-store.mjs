import { BlobNotFoundError, BlobPreconditionFailedError, get, head, put } from '@vercel/blob';
import { AppError } from './domain.mjs';

const pathname = id => 'workspaces/' + id + '.json';
const proofPath = (id, fileId) => 'proofs/' + id + '/' + fileId + '.json';
const options = { access: 'private', addRandomSuffix: false, contentType: 'application/json' };
const readOptions = { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } };
const daysLeft = expiresAt => Math.max(1, Math.ceil((Date.parse(expiresAt) - Date.now()) / 86_400_000));

async function metadata(path) {
  try { return await head(path); }
  catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
}

export const blobStore = {
  async create(id, value) {
    await put(pathname(id), JSON.stringify(value), { ...options, ttlDays: 7 });
  },
  async createProof(id, proof, expiresAt) {
    await put(proofPath(id, proof.id), JSON.stringify(proof), { ...options, ttlDays: daysLeft(expiresAt) });
  },
  async readProof(id, fileId) {
    const blob = await get(proofPath(id, fileId), readOptions);
    return blob?.statusCode === 200 ? new Response(blob.stream).json() : null;
  },
  async read(id, forUpdate = false) {
    const path = pathname(id);
    if (!forUpdate) {
      const blob = await get(path, readOptions);
      return blob?.statusCode === 200 ? { value: await new Response(blob.stream).json() } : null;
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = await metadata(path);
      if (!before) return null;
      const blob = await get(path, readOptions);
      if (blob?.statusCode !== 200) return null;
      const value = await new Response(blob.stream).json();
      // The download representation can have a different ETag from the storage object.
      // If it does, confirm the underlying object stayed unchanged during the consistent read.
      const stable = blob.blob.etag === before.etag || (await metadata(path))?.etag === before.etag;
      if (stable) return { value, version: before.etag };
    }
    throw new AppError(409, 'Other changes are being saved. Refresh and try again.');
  },
  async replace(id, value, version) {
    if (!version) throw new Error('Missing workspace version');
    const ttlDays = daysLeft(value.expiresAt);
    try {
      await put(pathname(id), JSON.stringify(value), { ...options, allowOverwrite: true, ifMatch: version, ttlDays });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return false;
      throw error;
    }
  }
};
