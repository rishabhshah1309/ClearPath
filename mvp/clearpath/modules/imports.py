"""Read bounded, values-only spreadsheets. Preview and commit use the same validation."""
import base64
import csv
import hashlib
import io
import json
import re
import zipfile
from datetime import datetime, timedelta

from clearpath.common import AppError, read_text, timestamp
from clearpath.modules import assignment, intake, team
from clearpath.workflow import apply

FIELDS = {
    "title": ("Creative title", "title", "creative", "campaign", "campaign name", "asset"),
    "product": ("Product", "product type", "line of business"),
    "channel": ("Channel", "marketing channel", "platform"),
    "launch": ("Launch date", "target launch date", "launch", "go live", "go live date"),
    "copy": ("Creative copy", "copy", "ad copy", "exact creative copy", "text"),
    "evidence": ("Evidence", "terms", "offer terms", "supporting evidence", "offer evidence"),
    "partner": ("Partner", "affiliate partner", "affiliate", "publisher"),
    "url": ("Placement URL", "url", "link", "landing page"),
    "legacyId": ("Legacy ID", "id", "review id", "reference", "ticket"),
    "status": ("Prior status", "status", "review status", "decision"),
    "reviewer": ("Prior reviewer", "reviewer", "approved by"),
    "notes": ("Decision notes", "notes", "comments", "approval evidence"),
    "decisionDate": ("Decision date", "approved on", "approval date"),
}
REQUIRED = ("title", "product", "channel", "launch", "copy", "evidence")
LIMIT = 250


def template(now, sample):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    book = Workbook()
    sheet = book.active
    sheet.title = "Reviews"
    sheet.append([v[0] for v in FIELDS.values()])
    sheet.freeze_panes = "A2"
    for cell in sheet[1]:
        cell.font = Font(color="FFFFFF", bold=True)
        cell.fill = PatternFill("solid", fgColor="24574C")
        sheet.column_dimensions[cell.column_letter].width = 45 if cell.column in (5, 6) else 22
    if sample:
        launch = now.date() + timedelta(days=10)
        sheet.append(["Partner loan feature", "Personal loan", "Affiliate", launch,
                      "Payments from $199/month. We may earn a commission.", "PL-412 pricing sheet",
                      "RateBridge", "https://ratebridge.example/offer", "XL-201", "Pending"])
        sheet.append(["Card welcome series", "Credit card", "Email", launch, "Explore rewards.",
                      "CC-19 card terms", "", "", "XL-202", "Approved", "Sam Lee", "Email sign-off"])
        sheet.append(["Missing brief", "Mortgage", "Web", launch, "Check your eligibility."])
        sheet.append(["Duplicate example", "Credit card", "Email", launch, "Explore rewards.",
                      "CC-19 card terms", "", "", "XL-202"])
    data = io.BytesIO()
    book.save(data)
    return {"data": base64.b64encode(data.getvalue()).decode()}


def rows_from_file(command):
    name = read_text(command.get("filename"), "a file name", 180)
    try:
        raw = base64.b64decode(command.get("data"), validate=True)
        if not 0 < len(raw) <= 2_000_000:
            raise AppError(422, "Choose a nonempty file up to 2 MB.")
        header = command.get("header", 1)
        if type(header) is not int or not 1 <= header <= 30:
            raise AppError(422, "Choose a header row between 1 and 30.")
        if name.lower().endswith(".csv"):
            text = raw.decode("utf-8-sig")
            try:
                dialect = csv.Sniffer().sniff(text[:8192], delimiters=",;\t")
            except csv.Error:
                dialect = "excel"
            sheets = ["CSV"]
            rows = collect(csv.reader(io.StringIO(text), dialect, strict=True), header)
            sheet = "CSV"
        elif name.lower().endswith(".xlsx"):
            from openpyxl import load_workbook
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                parts = archive.infolist()
                if len(parts) > 300 or sum(p.file_size for p in parts) > 12_000_000:
                    raise AppError(422, "Workbook too large. Export one sheet as CSV.")
                for p in parts:
                    if p.filename.lower().endswith((".xml", ".rels")):
                        xml = archive.read(p).replace(b"\x00", b"").lower()
                        if b"<!doctype" in xml or b"<!entity" in xml:
                            raise ValueError
                    if p.filename.lower().endswith("vbaproject.bin"):
                        raise ValueError
            book = load_workbook(io.BytesIO(raw), read_only=True, keep_links=False, data_only=False)
            try:
                sheets = [s.title for s in book.worksheets if s.sheet_state == "visible"]
                sheet = command.get("sheet") or sheets[0]
                if sheet not in sheets:
                    raise ValueError
                ws = book[sheet]
                if (ws.max_column or 0) > 80:
                    raise AppError(422, "Export up to 80 columns.")
                ws.reset_dimensions()
                rows = collect(([None if c.data_type in ("f", "e") else c.value for c in row]
                                for row in ws.iter_rows(max_col=80)), header)
            finally:
                book.close()
        else:
            raise AppError(422, "Choose an Excel .xlsx or UTF-8 CSV file.")
    except AppError:
        raise
    except Exception:
        raise AppError(422, "Could not read this file. Use an unprotected .xlsx or UTF-8 CSV.") from None
    return name, hashlib.sha256(raw).hexdigest(), sheets, sheet, rows


def collect(reader, header):
    result = []
    size = 0
    for number, values in enumerate(reader, 1):
        if number < header:
            continue
        if number > header + LIMIT or len(values) > 80:
            raise AppError(422, "Import up to 250 rows and 80 columns per file.")
        cells = [v.date().isoformat() if isinstance(v, datetime) else str(v).strip() if v is not None else "" for v in values]
        size += sum(len(c.encode()) for c in cells)
        if size > 2_000_000:
            raise AppError(422, "Split the sheet into smaller batches.")
        if number == header or any(c != "" for c in cells):
            result.append((number, cells))
    return result


def norm(value):
    return re.sub(r"[^a-z0-9]", "", value.casefold())


def normalize(d):
    product = norm(d["product"])
    d["product"] = {"personalloans": "Personal loan", "personalloan": "Personal loan",
                    "creditcards": "Credit card", "creditcard": "Credit card", "mortgage": "Mortgage",
                    "mortgageprequalification": "Mortgage"}.get(product, d["product"])
    d["channel"] = {norm(c): c for c in intake.CHANNELS}.get(norm(d["channel"]), d["channel"])
    for fmt in ("%m/%d/%Y", "%Y/%m/%d"):
        try:
            d["launch"] = datetime.strptime(d["launch"], fmt).date().isoformat()
            break
        except ValueError:
            pass
    return d


def fingerprint(draft):
    values = [draft.get(k, "") for k in ("title", "product", "channel", "launch", "partner", "url", "copy")]
    return hashlib.sha256(json.dumps(values, ensure_ascii=False).encode()).hexdigest()


def process(workspace, user, command, now, commit=False):
    from clearpath.modules.preflight import version
    team.require(user, "import")
    if commit and command.get("policyVersion", version(workspace)) != version(workspace):
        raise AppError(409, "The published rules changed. Update the preview before importing.")
    name, checksum, sheets, sheet, rows = rows_from_file(command)
    headings = rows[0][1] if rows else []
    columns = {str(i): text[:100] for i, text in enumerate(headings) if text}
    mapping = command.get("mapping")
    if mapping is None:
        mapping = {field: next((i for i, label in columns.items() if norm(label) in map(norm, aliases)), "")
                   for field, aliases in FIELDS.items()}
    if not isinstance(mapping, dict) or any(k not in FIELDS or not isinstance(v, str) or
            (v and v not in columns) for k, v in mapping.items()):
        raise AppError(422, "Check column mapping.")
    mapped = [v for v in mapping.values() if v]
    error = ""
    if len(rows) < 2:
        error = "Choose a sheet and header with data below it."
    elif len(mapped) != len(set(mapped)):
        error = "Map each source column only once."
    elif any(not mapping.get(k) for k in REQUIRED):
        error = "Map all required columns to see the preview."
    response = dict(policyVersion=version(workspace), sheets=sheets, sheet=sheet, columns=columns, mapping=mapping, required=REQUIRED,
                    fields={k: v[0] for k, v in FIELDS.items()}, rows=[], issue=error)
    if error and not commit:
        return response
    if error:
        raise AppError(422, error)
    keys = {i.get("importKey") for i in workspace["submissions"]}
    prints = {i.get("fingerprint") for i in workspace["submissions"]}
    valid = {}
    for number, cells in rows[1:]:
        draft = normalize({k: cells[int(mapping[k])] if mapping.get(k) and int(mapping[k]) < len(cells) else ""
                           for k in FIELDS})
        info = {"row": number, "title": draft["title"][:140], "status": draft["status"][:64],
                "product": draft["product"][:40], "launch": draft["launch"][:20], "channel": draft["channel"][:40]}
        response["rows"].append(info)
        try:
            findings = intake.draft_preflight(user["role"], draft, workspace)
            if draft["product"] not in user["products"]:
                raise AppError(403, "Product outside your access.")
            source = {k: read_text(draft[k], FIELDS[k][0], 1000 if k == "notes" else 140, False)
                      for k in ("legacyId", "reviewer", "status", "notes", "decisionDate")}
            mark = fingerprint(draft)
            key = source["legacyId"].casefold() or mark
            if key in keys or mark in prints:
                info.update(issue="Duplicate ID or creative", duplicate=True)
                continue
            keys.add(key)
            prints.add(mark)
            info["findings"] = len(findings)
            source.update(filename=name, checksum=checksum, sheet=sheet, row=number,
                          importedBy=user["name"], importedAt=timestamp(now))
            valid[number] = draft, source, key, mark
        except AppError as exc:
            info["issue"] = str(exc)
    if not commit:
        return response
    selected = command.get("rows")
    if (not isinstance(selected, list) or not selected or any(type(n) is not int or n not in valid for n in selected)
            or len(selected) != len(set(selected))):
        raise AppError(409, "Rows changed or already imported. Preview the file again.")
    loads = assignment.workload(workspace)
    for number in selected:
        draft, source, key, mark = valid[number]
        apply(workspace, user["role"], {"action": "submit", **draft}, now, user, loads)
        item = workspace["submissions"][0]
        item.update(source=source, importKey=key, fingerprint=mark)
        item["activity"][0]["sourceRow"] = number
    return len(selected)
