import { BlobPreconditionFailedError, get, put } from '@vercel/blob';

const pathname = id => 'workspaces/' + id + '.json';
const options = { access: 'private', addRandomSuffix: false, contentType: 'application/json' };

export const blobStore = {
  async create(id, value) {
    await put(pathname(id), JSON.stringify(value), { ...options, ttlDays: 7 });
  },
  async read(id) {
    const result = await get(pathname(id), { access: 'private', useCache: false });
    if (!result || result.statusCode !== 200) return null;
    return { value: await new Response(result.stream).json(), version: result.blob.etag };
  },
  async replace(id, value, version) {
    if (!version) throw new Error('Missing workspace version');
    const ttlDays = Math.max(1, Math.ceil((Date.parse(value.expiresAt) - Date.now()) / 86_400_000));
    try {
      await put(pathname(id), JSON.stringify(value), { ...options, allowOverwrite: true, ifMatch: version, ttlDays });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return false;
      throw error;
    }
  }
};
