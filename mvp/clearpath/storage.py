import base64
import json
import zlib
import math
import os
import re
from copy import deepcopy
from datetime import datetime
from threading import Lock
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4

from clearpath.common import AppError, utc_now

BLOB_API = "https://vercel.com/api/blob"
MISSING_CODES = {"not_found", "blob_not_found"}


def encode_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def pack_directory(value):
    """Keep auth and generation readable without inflating the queue on unchanged polls."""
    if value.get("mode") != "live" or len(value.get("submissions", ())) < 25:
        return value
    packed = dict(value)
    fields = {k: packed.pop(k) for k in ("submissions", "operations", "teamLog")}
    packed["directoryV1"] = base64.b64encode(zlib.compress(encode_json(fields), 3)).decode()
    return packed


def unpack_directory(value):
    if value and "directoryV1" in value:
        payload = base64.b64decode(value.pop("directoryV1"))
        value.update(json.loads(zlib.decompress(payload)))
    return value


def days_left(expires_at):
    if expires_at is None:
        return None
    remaining = datetime.fromisoformat(expires_at) - utc_now()
    return max(1, math.ceil(remaining.total_seconds() / 86400))


class MemoryStore:
    def __init__(self):
        self._workspaces = {}
        self._proofs = {}
        self._records = {}
        self._lock = Lock()

    def create_budget(self, identifier, value):
        with self._lock:
            if identifier in self._workspaces:
                return False
            self._workspaces[identifier] = (deepcopy(value), 1)
            return True

    def create(self, identifier, value):
        with self._lock:
            self._workspaces[identifier] = (deepcopy(value), 1)

    def read(self, identifier, for_update=False):
        with self._lock:
            return deepcopy(self._workspaces.get(identifier))

    def replace(self, identifier, value, version):
        with self._lock:
            entry = self._workspaces.get(identifier)
            if entry is None or entry[1] != version:
                return False
            self._workspaces[identifier] = (deepcopy(value), version + 1)
            return True

    def create_proof(self, identifier, proof, expires_at):
        with self._lock:
            self._proofs[identifier, proof["id"]] = deepcopy(proof)

    def read_proof(self, identifier, proof_id):
        with self._lock:
            return deepcopy(self._proofs.get((identifier, proof_id)))

    def read_upload(self, identifier, proof_id):
        return self.read_proof(identifier, proof_id)

    def retain_proof(self, identifier, proof):
        # This local store retains uploads in memory for the life of the process.
        return None


    def write_records(self, identifier, batch, records, expires_at):
        with self._lock:
            self._records[identifier, batch] = deepcopy(records)

    def read_records(self, identifier, batch):
        with self._lock:
            return deepcopy(self._records.get((identifier, batch)))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class BlobStorageError(Exception):
    def __init__(self, status, code):
        super().__init__(f"Blob provider returned {status} ({code})")
        self.status, self.code = status, code


class BlobStore:
    """Private Vercel Blob storage scoped to a workspace environment."""

    def __init__(self, *, live=False):
        self._prefix = "live/" if live else ""
        self._live = live
        self._http = build_opener(NoRedirect())

    def _auth(self):
        token = os.getenv("BLOB_READ_WRITE_TOKEN", "")
        parts = token.split("_", 4)
        store_id = parts[3] if len(parts) == 5 else ""
        if not re.fullmatch("[A-Za-z0-9]+", store_id):
            raise RuntimeError("Private Blob store credentials are unavailable")
        return token, store_id

    def _request(self, url, method="GET", body=None, write_headers=None, control=False):
        token, store_id = self._auth()
        headers = {"Authorization": f"Bearer {token}", "Accept-Encoding": "identity"}
        if control:
            headers.update({"x-api-version": "13", "x-vercel-blob-store-id": store_id,
                            "x-api-blob-request-id": str(uuid4()), "x-api-blob-request-attempt": "0"})
        headers.update(write_headers or {})
        request = Request(url, data=body, headers=headers, method=method)
        try:
            with self._http.open(request, timeout=4) as response:
                return json.load(response), response.headers.get("ETag")
        except HTTPError as error:
            status = error.code
            with error:
                try:
                    error_payload = json.load(error)
                    code = (error_payload.get("error") or {}).get("code", "unknown")
                except (ValueError, AttributeError):
                    code = "unknown"
            if status == 404 or code in MISSING_CODES:
                return None, None
            raise BlobStorageError(status, code) from None

    def _meta(self, path):
        result, _ = self._request(BLOB_API + "?" + urlencode({"url": path}), control=True)
        return result["etag"] if result else None

    def _get(self, path):
        _, store_id = self._auth()
        url = f"https://{store_id}.private.blob.vercel-storage.com/{quote(path, safe='/')}?cache=0"
        return self._request(url)

    def _put(self, path, value, ttl=None, version=None, *, overwrite=False):
        headers = {"Content-Type": "application/json", "x-content-type": "application/json",
                   "x-vercel-blob-access": "private", "x-add-random-suffix": "0"}
        if ttl is not None:
            headers["x-ttl-days"] = str(ttl)
        if overwrite or version is not None:
            headers["x-allow-overwrite"] = "1"
        if version is not None:
            headers["x-if-match"] = version
        result, _ = self._request(BLOB_API + "/?" + urlencode({"pathname": path}), "PUT",
                                  encode_json(value), headers, control=True)
        if result is None:
            raise BlobStorageError(404, "store_unavailable")

    def create_budget(self, identifier, value):
        # Private create-only write. Concurrent initializers must read the winner.
        try:
            self._put(f"{self._prefix}workspaces/{identifier}.json", value, 2)
            return True
        except BlobStorageError as error:
            if error.status in (400, 409, 412):
                return False
            raise

    def create(self, identifier, value):
        self._put(f"{self._prefix}workspaces/{identifier}.json", value, None if self._live else 7)

    def read(self, identifier, for_update=False):
        path = f"{self._prefix}workspaces/{identifier}.json"
        if not for_update:
            value, _ = self._get(path)
            return (value, None) if value is not None else None
        for _ in range(3):
            before = self._meta(path)
            if before is None:
                return None
            value, download_version = self._get(path)
            if value is None:
                return None
            # Use the object ETag, which can differ from the download representation.
            if download_version == before or self._meta(path) == before:
                return unpack_directory(value), before
        raise AppError(409, "Other changes are being saved. Refresh and try again.")

    def replace(self, identifier, value, version):
        if not version:
            raise RuntimeError("Workspace conditional write requires an ETag")
        try:
            self._put(f"{self._prefix}workspaces/{identifier}.json", pack_directory(value), days_left(value["expiresAt"]), version)
        except BlobStorageError as error:
            if error.status == 412 or error.code == "precondition_failed":
                return False
            raise
        return True

    def create_proof(self, identifier, proof, expires_at):
        prefix = "live/uploads/" if self._live else "proofs/"
        ttl = 1 if self._live else days_left(expires_at)
        self._put(f"{prefix}{identifier}/{proof['id']}.json", proof, ttl)

    def read_upload(self, identifier, proof_id):
        if self._live:
            value, _ = self._get(f"live/uploads/{identifier}/{proof_id}.json")
            if value is not None:
                return value
        return self.read_proof(identifier, proof_id)

    def retain_proof(self, identifier, proof):
        if self._live:
            # A UUID identifies immutable uploaded bytes. Rewriting the same proof is safe on retry.
            self._put(f"live/proofs/{identifier}/{proof['id']}.json", proof, overwrite=True)

    def read_proof(self, identifier, proof_id):
        value, _ = self._get(f"{self._prefix}proofs/{identifier}/{proof_id}.json")
        return value

    def write_records(self, identifier, batch, records, expires_at):
        self._put(f"{self._prefix}reviews/{identifier}/{batch}.json", records, days_left(expires_at))

    def read_records(self, identifier, batch):
        return self._get(f"{self._prefix}reviews/{identifier}/{batch}.json")[0]
