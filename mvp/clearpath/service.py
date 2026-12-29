import base64
import binascii
import hashlib
import hmac
import json
import logging
import re
import secrets
from datetime import datetime, timedelta
from http import HTTPStatus
from urllib.parse import parse_qs
from uuid import uuid4

from clearpath.common import AppError, read_text, require_role, timestamp, utc_now
from clearpath.modules.intake import draft_preflight
from clearpath.storage import encode_json
from clearpath.workflow import apply, build_sample

SESSION = re.compile(r"Bearer (live\.)?([a-f0-9]{32})\.([A-Za-z0-9_-]{43})")
UUID = re.compile(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}")
MAX_PROOF = 2 * 1024 * 1024
MAX_BODY = 2_800_000
FORMATS = (
    (b"%PDF-", "application/pdf", ".pdf"),
    (b"\x89PNG\r\n\x1a\n", "image/png", ".png"),
    (b"\xff\xd8\xff", "image/jpeg", ".jpg"),
)


def digest(value):
    return hashlib.sha256(value if isinstance(value, bytes) else value.encode()).hexdigest()


def session_parts(environ):
    match = SESSION.fullmatch(environ.get("HTTP_AUTHORIZATION", ""))
    if not match:
        raise AppError(401, "Open a valid session link.")
    prefix, identifier, key = match.groups()
    return ("live" if prefix else "demo"), identifier, key


def role_for(workspace, mode, key, now):
    expires_at = workspace.get("expiresAt") if workspace else None
    if not workspace or workspace.get("mode", "demo") != mode or (expires_at and datetime.fromisoformat(expires_at) <= now):
        raise AppError(401, "This workspace is unavailable or has expired.")
    key_hash = digest(key)
    for role in ("marketing", "compliance"):
        if hmac.compare_digest(key_hash, workspace["keys"][role]):
            return role
    raise AppError(401, "Open a valid session link.")


def request_data(environ):
    if not environ.get("CONTENT_TYPE", "").lower().startswith("application/json"):
        raise AppError(415, "Send a JSON request.")
    try:
        size = int(environ.get("CONTENT_LENGTH") or "0")
    except ValueError:
        raise AppError(400, "Invalid request length.") from None
    if size < 0 or size > MAX_BODY:
        raise AppError(413, "Request is too large.")
    stream = environ["wsgi.input"]
    raw = stream.read(MAX_BODY + 1) if environ.get("wsgi.input_terminated") else stream.read(size)
    if len(raw) > MAX_BODY:
        raise AppError(413, "Request is too large.")
    try:
        data = json.loads(raw)
    except (ValueError, UnicodeError, RecursionError):
        raise AppError(400, "Request must be a JSON object.") from None
    if not isinstance(data, dict):
        raise AppError(400, "Request must be a JSON object.")
    if len(raw) > 16000 and data.get("action") != "attach_proof":
        raise AppError(413, "Request is too large.")
    return data


def verify_origin(environ):
    origin = environ.get("HTTP_ORIGIN")
    host = environ.get("HTTP_X_FORWARDED_HOST") or environ.get("HTTP_HOST")
    scheme = environ.get("HTTP_X_FORWARDED_PROTO") or environ.get("wsgi.url_scheme", "https")
    if origin and origin != f"{scheme}://{host}":
        raise AppError(403, "Requests must come from the ClearPath app.")


def proof_metadata(proof):
    return {field: proof[field] for field in ("id", "name", "type", "size")}


def validate_proof(command):
    try:
        data = base64.b64decode(command.get("data"), validate=True)
    except (TypeError, ValueError, binascii.Error):
        raise AppError(422, "Choose a PDF, PNG, or JPEG proof.") from None
    if len(data) > MAX_PROOF:
        raise AppError(413, "Creative proofs may be up to 2 MB.")
    for magic, media_type, extension in FORMATS:
        if data.startswith(magic):
            name = command.get("name")
            stem = re.sub(r"\.[^.]+$", "", name) if isinstance(name, str) else ""
            stem = re.sub(r"[^A-Za-z0-9 _.-]", "", stem).strip()[:80]
            return {"id": str(uuid4()), "name": (stem or "creative-proof") + extension,
                    "type": media_type, "size": len(data), "data": base64.b64encode(data).decode("ascii")}
    raise AppError(422, "Choose a PDF, PNG, or JPEG proof.")


def linked_proof(submission, proof_id):
    versions = submission["versions"]
    cases = (submission.get("placement") or {}).get("followups", [])
    return any((version.get("proof") or {}).get("id") == proof_id for version in versions) or any(
        (correction.get("proof") or {}).get("id") == proof_id
        for case in cases for correction in case.get("corrections", [])
    )


def view(workspace, role, selected_id=None):
    mode = workspace.get("mode", "demo")
    result = {"workspace": workspace["id"][:8], "expiresAt": workspace["expiresAt"], "mode": mode,
              "name": workspace.get("name", "Demo workspace"), "role": role, "submissions": workspace["submissions"]}
    if "demoId" in workspace:
        result["demoId"] = workspace["demoId"]
    if selected_id is not None:
        result["selectedId"] = selected_id
    return result


class WorkspaceService:
    def __init__(self, demo_store, live_store, clock=utc_now):
        self.stores = {"demo": demo_store, "live": live_store}
        self.clock = clock

    def handle(self, environ):
        method = environ.get("REQUEST_METHOD")
        now = self.clock()
        if method == "GET":
            store, workspace, role = self.read_session(environ, now)
            proof_id = parse_qs(environ.get("QUERY_STRING", "")).get("proof", [""])[0]
            if not proof_id:
                return view(workspace, role), 200
            if not UUID.fullmatch(proof_id) or not any(linked_proof(item, proof_id) for item in workspace["submissions"]):
                raise AppError(404, "Creative proof unavailable.")
            proof = store.read_proof(workspace["id"], proof_id)
            if not proof:
                raise AppError(404, "Creative proof unavailable.")
            return proof, 200
        if method != "POST":
            raise AppError(405, "Method not allowed.")
        verify_origin(environ)
        command = request_data(environ)
        action = command.get("action")
        if action == "create":
            return self.create(command, now), 201
        if action in ("preflight", "attach_proof"):
            store, workspace, role = self.read_session(environ, now)
            if action == "preflight":
                return {"findings": draft_preflight(role, command)}, 200
            require_role(role, "marketing")
            proof = validate_proof(command)
            store.create_proof(workspace["id"], proof, workspace["expiresAt"])
            return proof_metadata(proof), 201
        return self.update(environ, command, now), 200

    def read_session(self, environ, now):
        mode, identifier, key = session_parts(environ)
        store = self.stores[mode]
        stored = store.read(identifier)
        workspace = stored[0] if stored else None
        return store, workspace, role_for(workspace, mode, key, now)

    def create(self, command, now):
        mode = command.get("mode", "demo")
        if mode not in ("demo", "live"):
            raise AppError(400, "Choose a demo or live workspace.")
        if mode == "live" and command.get("sample") is True:
            raise AppError(422, "Sample records are available in the demo workspace.")
        name = read_text(command.get("name"), "a workspace name", 80) if mode == "live" else "Demo workspace"
        identifier = secrets.token_hex(16)
        keys = {role: secrets.token_urlsafe(32) for role in ("marketing", "compliance")}
        expires_at = timestamp(now + timedelta(days=7)) if mode == "demo" else None
        workspace = {"id": identifier, "createdAt": timestamp(now), "expiresAt": expires_at, "mode": mode, "name": name,
                     "keys": {role: digest(key) for role, key in keys.items()}, "submissions": [], "operations": []}
        if command.get("sample") is True:
            build_sample(workspace, now)
        self.stores[mode].create(identifier, workspace)
        prefix = "live." if mode == "live" else ""
        return {**{role: f"{prefix}{identifier}.{key}" for role, key in keys.items()},
                "id": identifier, "mode": mode, "name": name, "expiresAt": expires_at}

    def update(self, environ, command, now):
        mode, identifier, key = session_parts(environ)
        store = self.stores[mode]
        request_id = command.get("requestId")
        if not isinstance(request_id, str) or not UUID.fullmatch(request_id):
            raise AppError(400, "A valid request ID is required.")
        try:
            command_hash = digest(encode_json(command))
        except (ValueError, UnicodeError, RecursionError):
            raise AppError(400, "Invalid request content.") from None
        uploaded = None
        retained = False
        for _ in range(4):
            stored = store.read(identifier, for_update=True)
            workspace, tag = stored or (None, None)
            role = role_for(workspace, mode, key, now)
            operations = workspace["operations"]
            replay = next((operation for operation in operations if operation["id"] == request_id and operation["role"] == role), None)
            if replay:
                if replay["hash"] != command_hash:
                    raise AppError(409, "This request ID was used for a different action.")
                return view(workspace, role, replay["selectedId"])
            proof_id = command.get("proofId")
            if proof_id and uploaded is None and command.get("action") in ("submit", "revise", "submit_correction"):
                require_role(role, "marketing")
                if not isinstance(proof_id, str) or not UUID.fullmatch(proof_id):
                    raise AppError(422, "Choose a valid creative proof.")
                uploaded = store.read_upload(identifier, proof_id)
                if not uploaded:
                    raise AppError(422, "This creative proof is unavailable. Choose the file again.")
            proof = proof_metadata(uploaded) if uploaded else None
            selected = apply(workspace, role, {**command, "proof": proof}, now)
            if uploaded and not retained:
                store.retain_proof(identifier, uploaded)
                retained = True
            operations.append({"id": request_id, "role": role, "hash": command_hash, "selectedId": selected})
            del operations[:-750]
            if store.replace(identifier, workspace, tag):
                return view(workspace, role, selected)
        raise AppError(409, "Other changes are being saved. Refresh and try again.")


def create_app(demo_store, clock=utc_now, *, live_store):
    service = WorkspaceService(demo_store, live_store, clock)

    def app(environ, start_response):
        try:
            payload, status = service.handle(environ)
        except AppError as error:
            payload, status = {"error": str(error)}, error.status
        except Exception as error:
            logging.error("ClearPath workspace operation failed: %s (%s)", type(error).__name__, getattr(error, "code", None))
            payload, status = {"error": "The workspace is temporarily unavailable. Try again shortly."}, 503
        body = encode_json(payload)
        start_response(f"{status} {HTTPStatus(status).phrase}", [
            ("Content-Type", "application/json"), ("Cache-Control", "no-store"),
            ("Content-Length", str(len(body))),
        ])
        return [body]

    return app
