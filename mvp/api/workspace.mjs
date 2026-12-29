import { makeHandler } from '../lib/server.mjs';
import { blobStore } from '../lib/blob-store.mjs';

const handle = makeHandler(blobStore);
export const GET = handle;
export const POST = handle;
