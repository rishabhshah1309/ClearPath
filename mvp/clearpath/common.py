from datetime import datetime, timezone
from urllib.parse import quote, urlsplit, urlunsplit


class AppError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def utc_now():
    return datetime.now(timezone.utc)


def timestamp(instant):
    return instant.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def read_text(value, label, limit, required=True):
    if value is None and not required:
        return ""
    if not isinstance(value, str):
        raise AppError(422, f"Enter {label}.")
    text = value.strip()
    if required and not text:
        raise AppError(422, f"Enter {label}.")
    try:
        length = len(text.encode("utf-16-le")) // 2
    except UnicodeEncodeError:
        raise AppError(422, f"Enter valid text for {label}.") from None
    if length > limit:
        raise AppError(422, f"{label[0].upper() + label[1:]} can be at most {limit} characters.")
    return text


def require_role(actual, expected):
    if actual != expected:
        raise AppError(403, f"This action is available to {expected} only.")


def require_status(item, *allowed):
    if item["status"] not in allowed:
        raise AppError(409, "This submission is no longer at the required review stage.")


def append_event(item, action, actor, version, at, **details):
    event = {"type": action, "role": actor, "version": version, "at": at, **details}
    item["activity"].append(event)
    item["updatedAt"] = at
    return event


def placement_url(value, required):
    text = read_text(value, "a placement URL", 400, required)
    if not text:
        return ""
    try:
        parsed = urlsplit(text)
        scheme = parsed.scheme.lower()
        if (scheme not in ("http", "https") or not parsed.hostname
                or parsed.username is not None or parsed.password is not None
                or any(character.isspace() or character in "\\%" for character in parsed.hostname)):
            raise ValueError
        hostname = parsed.hostname.encode("idna").decode("ascii").lower()
        host = f"[{hostname}]" if ":" in hostname else hostname
        port = parsed.port
        if port is not None and (scheme, port) not in (("http", 80), ("https", 443)):
            host += f":{port}"
        path = quote(parsed.path or "/", safe="/%:@!$&'()*+,;=-._~")
        query = quote(parsed.query, safe="/%:@!?$&'()*+,;=-._~")
        fragment = quote(parsed.fragment, safe="/%:@!?$&'()*+,;=-._~")
        return urlunsplit((scheme, host, path, query, fragment))
    except (ValueError, UnicodeError):
        raise AppError(422, "Enter a valid http or https placement URL.") from None
