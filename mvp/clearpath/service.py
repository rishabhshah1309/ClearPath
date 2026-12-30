import base64
import binascii
import hashlib
import json
import logging
import re
import secrets
from datetime import datetime, timedelta
from http import HTTPStatus
from urllib.parse import parse_qs
from uuid import uuid4

from clearpath import index
from clearpath.modules import ai_preflight, ai_review, imports, revision_comparison, team, lifecycle, notifications, bulk, rules
from clearpath.common import AppError, read_text, require_role, timestamp, utc_now
from clearpath.storage import encode_json, unpack_directory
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


def user_for(workspace, mode, key, now):
    expires_at = workspace.get("expiresAt") if workspace else None
    if not workspace or workspace.get("mode", "demo") != mode or (expires_at and datetime.fromisoformat(expires_at) <= now):
        raise AppError(401, "This workspace is unavailable or has expired.")
    workspace.setdefault("mode", mode)
    workspace.setdefault("name", "Demo workspace")
    workspace.setdefault("generation", 1)
    return team.authenticate(workspace, digest(key))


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
    if data.get("action") == "ai_review" and len(raw) > 48000:
        raise AppError(413, "AI request is too large.")
    if data.get("action") == "test_rule" and len(raw) <= 48000:
        return data
    if len(raw) > 16000 and data.get("action") not in ("attach_proof", "preview_import", "import_reviews", "ai_review"):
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
    cases = [case for decision in [submission, *submission.get("pastDecisions", [])]
             for case in decision.get("placement", {}).get("followups", [])]
    return any((version.get("proof") or {}).get("id") == proof_id for version in versions) or any(
        (correction.get("proof") or {}).get("id") == proof_id
        for case in cases for correction in case.get("corrections", [])
    )


class WorkspaceService:
    def __init__(self, demo_store, live_store, clock=utc_now):
        self.stores = {"demo": demo_store, "live": live_store}
        self.clock = clock

    def handle(self, environ):
        method = environ.get("REQUEST_METHOD")
        now = self.clock()
        if method == "GET":
            store, workspace, user = self.read_session(environ, now, lazy=True)
            query = {k: v[0] for k, v in parse_qs(environ.get("QUERY_STRING", "")).items()}
            proof_id = query.get("proof")
            if not proof_id:
                if query.get("since") == str(workspace["generation"]) and query.get("day", lifecycle.today(now)) == lifecycle.today(now):
                    return {"unchanged": True}, 200
                unpack_directory(workspace)
                record = index.load(store, workspace, user, query["review"]) if query.get("review") else None
                return index.view(workspace, user, now, record, query), 200
            unpack_directory(workspace)
            if not UUID.fullmatch(proof_id) or not any(
                item["product"] in user["products"] and
                (proof_id in item["proofIds"] if "_batch" in item else linked_proof(item, proof_id))
                for item in workspace["submissions"]
            ):
                raise AppError(404, "Creative proof unavailable.")
            proof = store.read_proof(workspace["id"], proof_id)
            if not proof:
                raise AppError(404, "Creative proof unavailable.")
            return {k: v for k, v in proof.items() if k != "uploadedBy"}, 200
        if method != "POST":
            raise AppError(405, "Method not allowed.")
        verify_origin(environ)
        command = request_data(environ)
        action = command.get("action")
        if action == "create":
            return self.create(command, now), 201
        if action == "compare_revision":
            store, workspace, user = self.read_session(environ, now)
            return revision_comparison.on_demand(store, self.stores["demo"], workspace, user, command, now), 200
        if action == "ai_review":
            store, workspace, user = self.read_session(environ, now)
            result = ai_review.review(store, self.stores["demo"], workspace, user, command, now)
            ai_preflight.stage_answer(store, workspace, user, command, now, result)
            return result, 200
        if action in ("preflight", "attach_proof", "preview_import", "template"):
            store, workspace, user = self.read_session(environ, now)
            role = user["role"]
            if action == "preview_import":
                return imports.process(workspace, user, command, now), 200
            if action == "template":
                team.require(user, "import")
                return imports.template(now, workspace["mode"] == "demo" and command.get("sample") is True), 200
            if action == "preflight":
                return ai_preflight.prepare(store, self.stores["demo"], workspace, user, command, now), 200
            require_role(role, "marketing")
            proof = validate_proof(command)
            proof["uploadedBy"] = user["id"]
            store.create_proof(workspace["id"], proof, workspace["expiresAt"])
            return proof_metadata(proof), 201
        return self.update(environ, command, now), 200

    def read_session(self, environ, now, lazy=False):
        mode, identifier, key = session_parts(environ)
        store = self.stores[mode]
        stored = store.read(identifier)
        workspace = stored[0] if stored else None
        user = user_for(workspace, mode, key, now)
        return store, workspace if lazy else unpack_directory(workspace), user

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
        team.ensure_team(workspace, {"marketing": command.get("marketer"), "compliance": command.get("reviewer")})
        if workspace["members"][0]["name"].casefold() == workspace["members"][1]["name"].casefold():
            raise AppError(422, "Choose two distinct names for Marketing and Compliance.")
        for row in workspace["submissions"]:
            notifications.emit(workspace, row, "submit" if row["status"] != "approved" else "approve", row["updatedAt"])
        workspace["generation"] = 1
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
            user = user_for(workspace, mode, key, now)
            role = user["role"]
            action = command.get("action")
            view_options = {"page": "1"}
            if action in rules.ACTIONS:
                rules.authorize(user)
                view_options["list"] = "rules"
            operations = workspace["operations"]
            replay = next((operation for operation in operations if operation["id"] == request_id and operation.get("actor", operation["role"]) == user["id"]), None)
            if replay:
                if replay["hash"] != command_hash:
                    raise AppError(409, "This request ID was used for a different action.")
                selected = index.load(store, workspace, user, replay["selectedId"]) if replay.get("selectedId") else None
                if action in team.ACTIONS:
                    raise AppError(409, "Already saved. Refresh and replace the member’s link if needed.")
                result = index.view(workspace, user, now, selected, view_options)
                if action in rules.ACTIONS:
                    result["ruleId"] = replay.get("ruleId")
                return {**result, "imported": replay.get("imported")}
            proof_id = command.get("proofId")
            if proof_id and uploaded is None and command.get("action") in ("submit", "revise", "submit_correction"):
                require_role(role, "marketing")
                if not isinstance(proof_id, str) or not UUID.fullmatch(proof_id):
                    raise AppError(422, "Choose a valid creative proof.")
                uploaded = store.read_upload(identifier, proof_id)
                if not uploaded or uploaded.get("uploadedBy", user["id"]) != user["id"]:
                    raise AppError(422, "This creative proof is unavailable. Choose the file again.")
            proof = proof_metadata(uploaded) if uploaded else None
            selected, extra = None, {}
            if action == "acknowledge":
                rows = [r for r in workspace["submissions"] if r["product"] in user["products"]]
                for row in rows:
                    lifecycle.expire(row, now)
                notifications.acknowledge(workspace, user, rows, lifecycle.today(now), command)
            elif action in rules.ACTIONS:
                extra = rules.change(workspace, user, command, timestamp(now), store)
            elif action == "bulk":
                bulk.execute(store, workspace, user, command, now)
            elif action in team.ACTIONS:
                extra = team.configure(workspace, user, command, timestamp(now))
            elif action == "import_reviews":
                extra["imported"] = imports.process(workspace, user, command, now, commit=True)
            else:
                if action != "submit":
                    index.load(store, workspace, user, command.get("id"))
                identifier_selected = apply(workspace, role, {**command, "proof": proof}, now, user)
                selected = index.load(store, workspace, user, identifier_selected)
                if action in ("submit", "revise"):
                    ai_preflight.attach(store, workspace, user, command, selected, now)
                if action == "request_changes" and ("aiFindingIds" in command or "aiTicket" in command):
                    ai_preflight.cite(store, workspace, user, command, selected, now)
                if action == "submit":
                    selected["fingerprint"] = imports.fingerprint(command)
                notifications.emit(workspace, selected, action, timestamp(now))
            if action == "import_reviews":
                for row in workspace["submissions"][:extra["imported"]]:
                    notifications.emit(workspace, row, "submit", timestamp(now))
            if uploaded and not retained:
                store.retain_proof(identifier, uploaded)
                retained = True
            operations.append({"id": request_id, "role": role, "actor": user["id"], "hash": command_hash,
                               "selectedId": selected["id"] if selected else None, "imported": extra.get("imported")})
            if action in rules.ACTIONS:
                operations[-1]["ruleId"] = extra["ruleId"]
            workspace["generation"] += 1
            index.persist(store, workspace)
            del operations[:-750]
            if store.replace(identifier, workspace, tag):
                return {**index.view(workspace, user, now, selected, view_options), **extra}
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
