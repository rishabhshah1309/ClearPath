"""Workspace identities. Only digests of individual access links are persisted."""
import hashlib
import hmac
import secrets
from uuid import uuid4

from clearpath.common import AppError, read_text
from clearpath.modules.intake import PRODUCTS

ACTIONS = ("add_member", "edit_member", "rotate_member", "revoke_member")
PERMISSIONS = {"marketing": ("import",), "compliance": ("approve", "assign", "release", "manage", "rules")}


def ensure_team(workspace, names=None):
    if "members" in workspace:
        # Existing workspaces predate delegated policy access.
        lead = next((m for m in workspace["members"] if m["id"] == "compliance"), None)
        if lead and "rules" not in lead["permissions"]:
            lead["permissions"].append("rules")
        return
    names = names or {}
    workspace["members"] = [
        {"id": role, "role": role, "name": read_text(names.get(role) or default, "a team member name", 64),
         "permissions": list(PERMISSIONS[role]), "products": list(PRODUCTS), "active": True,
         "available": True, "key": key}
        for role, default in (("marketing", "Maya Chen" if workspace["mode"] == "demo" else "Marketing lead"),
                              ("compliance", "Alex Morgan" if workspace["mode"] == "demo" else "Compliance lead"))
        for key in [workspace["keys"][role]]
    ]
    del workspace["keys"]
    workspace.update(teamLog=[], teamRevision=1)
    for item in workspace["submissions"]:
        item.update(authors=["marketing"], reviewer="compliance")


def authenticate(workspace, key_hash):
    ensure_team(workspace)
    for user in workspace["members"]:
        if user["active"] and hmac.compare_digest(user["key"], key_hash):
            return user
    raise AppError(401, "Access has expired or been revoked. Ask your workspace lead for a new link.")


def public(user):
    return {k: v for k, v in user.items() if k != "key"}


def require(user, permission):
    if permission not in user["permissions"]:
        raise AppError(403, "Your account does not have permission for this action.")


def configure(workspace, actor, command, at):
    require(actor, "manage")
    if command.get("teamRevision") != workspace["teamRevision"]:
        raise AppError(409, "Team settings changed. Refresh before saving.")
    action = command["action"]
    members = workspace["members"]
    if action == "add_member":
        member = {"id": str(uuid4())}
        members.append(member)
    else:
        member = next((m for m in members if m["id"] == command.get("memberId")), None)
        if not member:
            raise AppError(404, "Member unavailable.")
        if member["id"] == actor["id"] and action == "revoke_member":
            raise AppError(409, "You cannot revoke your own access.")
        if member["id"] == "compliance" and actor["id"] != "compliance":
            raise AppError(403, "Only the workspace lead can change their access.")
    prior = public(member)
    if action in ("add_member", "edit_member"):
        role = command.get("role")
        if role not in ("marketing", "compliance"):
            raise AppError(422, "Choose Marketing or Compliance.")
        name = read_text(command.get("name"), "a member name", 64)
        if any(m is not member and m["name"].casefold() == name.casefold() for m in members):
            raise AppError(422, "Choose a unique member name.")
        products, permissions = command.get("products"), command.get("permissions")
        if not isinstance(products, list) or not products or any(p not in PRODUCTS for p in products):
            raise AppError(422, "Select at least one product.")
        if not isinstance(permissions, list) or any(p not in PERMISSIONS[role] for p in permissions):
            raise AppError(422, "Choose valid permissions for this role.")
        if member["id"] == "compliance" and (role != "compliance" or "manage" not in permissions):
            raise AppError(422, "The workspace lead must retain Compliance and team management.")
        if member is actor and role != actor["role"]:
            raise AppError(422, "Ask another lead to change your role.")
        if member["id"] == "compliance" and "rules" not in permissions:
            permissions = [*permissions, "rules"]
        member.update(name=name, role=role, products=list(dict.fromkeys(products)),
                      permissions=list(dict.fromkeys(permissions)), available=command.get("available", True) is True)
    result = {}
    if action == "revoke_member":
        member.update(active=False, key="")
    elif action != "edit_member" or member["role"] != prior["role"]:
        key = secrets.token_urlsafe(32)
        member.update(active=True, key=hashlib.sha256(key.encode()).hexdigest())
        prefix = "live." if workspace["mode"] == "live" else ""
        result = {"token": prefix + workspace["id"] + "." + key, "user": public(member)}
    # Invalidate affected assignments permanently, even if access is later restored.
    for item in workspace["submissions"]:
        if item.get("reviewer") != member["id"]:
            continue
        if member["active"] and member["role"] == "compliance" and item["product"] in member["products"]:
            continue
        event = {"type": "Assignment cleared after access change", "at": at, "role": actor["role"],
                 "actor": actor["name"], "actorId": actor["id"], "previousReviewer": member["id"],
                 "version": item["versions"][-1]["number"]}
        item["reviewer"] = None
        item["revision"] += 1
        if "_batch" in item:
            item.setdefault("_pending", []).append(event)
        else:
            item["activity"].append(event)
            item["updatedAt"] = at
    workspace["teamRevision"] += 1
    workspace["teamLog"].append({"at": at, "by": actor["name"], "action": action,
                                 "before": prior, "after": public(member)})
    return result
