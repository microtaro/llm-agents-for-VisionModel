"""Shared, append-only local reading library (definition 38)."""

import base64
import binascii
import hashlib
import io
import re
import sqlite3
import unicodedata
from contextlib import closing
from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import Field, model_validator

from . import agent_calls
from .db import now
from .errors import ApiError, Model, invalid, not_found

router = APIRouter(prefix="/v1/library")
LIMIT = 20
KEY = r"^[a-f0-9]{64}$"


class Document(Model):
    title: str = Field(min_length=1, max_length=240)
    source: str = Field(min_length=1, max_length=1000)
    keywords: str = Field("", max_length=500)
    kind: Literal["paper", "memo"] = "paper"
    text: str | None = Field(None, max_length=2_000_000)
    pdf: str | None = Field(None, max_length=32 * 1024 * 1024)

    @model_validator(mode="after")
    def valid(self):
        if (
            not self.title.strip()
            or not self.source.strip()
            or (self.text is None) == (self.pdf is None)
        ):
            raise ValueError("Give a title, a source and exactly one text or PDF")
        return self


class Where(Model):
    q: str | None = Field(None, max_length=160)
    paper_id: str | None = Field(None, pattern=KEY)
    part: int | None = Field(None, ge=1, le=2_000_000)
    offset: int | None = Field(None, ge=0, le=10**8)

    @model_validator(mode="after")
    def exact(self):
        if self.part is not None and (not self.paper_id or self.q or self.offset):
            raise ValueError("Open one passage with paper_id and part only")
        return self


class Citation(Model):
    paper_id: str = Field(pattern=KEY)
    part: int = Field(ge=1)
    reason: str = Field(
        min_length=1,
        max_length=300,
        pattern=r"\S",
        description="Why this passage matters here and what may differ from this experiment.",
    )


def _path(db):
    return db.path.parent / "papers.sqlite3"


def _norm(text):
    return re.sub(r"[\s‐‑–—_-]+", "", unicodedata.normalize("NFKC", text).casefold())


def _parts(pages):
    chunks = []
    total = skipped = 0
    for page, text in pages:
        text = text.replace("\r\n", "\n").replace("\r", "\n").strip()
        if not text:
            skipped += 1
            continue
        total += len(text)
        if total > 2_000_000:
            raise ApiError(422, "paper_size", "Too much extracted text")
        for i in range(0, len(text), 1800):
            chunk = text[i : i + 1800].strip()
            if chunk:
                chunks.append((page, chunk))
    return chunks, skipped


def _extract(raw):
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(raw))
        if reader.is_encrypted or len(reader.pages) > 500:
            raise ApiError(422, "paper_pdf", "Use an unlocked PDF of at most 500 pages")
        for n, p in enumerate(reader.pages, 1):
            yield n, p.extract_text().replace("\x00", "")
    except ApiError:
        raise
    except Exception as exc:
        raise ApiError(422, "paper_pdf", "Unable to extract PDF text") from exc


def add(db, doc):
    if doc.pdf is None:
        raw = doc.text.strip().replace("\r\n", "\n").encode()
    else:
        try:
            raw = base64.b64decode(doc.pdf, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise ApiError(422, "paper_pdf", "Invalid PDF data") from exc
        if not raw.startswith(b"%PDF-"):
            raise ApiError(422, "paper_pdf", "Invalid PDF header")
    key = hashlib.sha256(raw).hexdigest()
    old = read(db, None, Where(paper_id=key))
    if old:
        return {"created": False, "paper": old[0]}
    pages = _extract(raw) if doc.pdf is not None else [(None, doc.text)]
    chunks, skipped = _parts(pages)
    if not chunks or any("\x00" in s for _, s in chunks):
        raise ApiError(
            422, "paper_empty", "No usable text. Supply searchable text or OCR first."
        )
    with closing(sqlite3.connect(_path(db))) as con, con:
        con.executescript("""
        BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS originals(paper_id TEXT PRIMARY KEY,pdf BLOB);
        CREATE TABLE IF NOT EXISTS papers(
         paper_id TEXT PRIMARY KEY,title TEXT,source TEXT,keywords TEXT,kind TEXT,
         parts INTEGER, skipped INTEGER,added TEXT, terms TEXT);
        CREATE TABLE IF NOT EXISTS passages(
         paper_id TEXT,part INTEGER,page INTEGER,body TEXT,terms TEXT,
         PRIMARY KEY(paper_id,part));
        """)
        created = con.execute(
            "INSERT OR IGNORE INTO papers VALUES (?,?,?,?,?,?,?,?,?)",
            (
                key,
                doc.title.strip(),
                doc.source.strip(),
                doc.keywords.strip(),
                doc.kind,
                len(chunks),
                skipped,
                now(),
                _norm(doc.title + " " + doc.keywords + " " + doc.source),
            ),
        ).rowcount
        if created:
            if doc.pdf is not None:
                con.execute("INSERT INTO originals VALUES(?,?)", (key, raw))
            con.executemany(
                "INSERT INTO passages VALUES(?,?,?,?,?)",
                ((key, i, page, s, _norm(s)) for i, (page, s) in enumerate(chunks, 1)),
            )
    return {"created": bool(created), "paper": read(db, None, Where(paper_id=key))[0]}


@router.post("/papers")
def register(request: Request, body: Document):
    return add(request.app.state.db, body)


def _ready(con):
    # Another thread may be writing the very first paper, before the schema commits.
    return (
        con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='papers'"
        ).fetchone()
        is not None
    )


@router.get("/papers/{paper_id}/pdf")
def original(request: Request, paper_id: str):
    db = request.app.state.db
    if re.fullmatch(KEY, paper_id) and _path(db).exists():
        with closing(sqlite3.connect(_path(db))) as con:
            if not _ready(con):
                raise not_found("PDF")
            row = con.execute(
                "SELECT pdf FROM originals WHERE paper_id=?", (paper_id,)
            ).fetchone()
        if row:
            return Response(
                row[0],
                media_type="application/pdf",
                headers={
                    "Content-Disposition": f'inline; filename="{paper_id}.pdf"',
                    "X-Content-Type-Options": "nosniff",
                    "Cache-Control": "private, no-store",
                },
            )
    raise not_found("PDF")


def count(db):
    if not _path(db).exists():
        return 0
    with closing(sqlite3.connect(_path(db))) as con:
        return (
            con.execute("SELECT count(*) FROM papers").fetchone()[0]
            if _ready(con)
            else 0
        )


def read(db, _experiment_id, w: Where):
    """Search stored text. A result preview is never a citable read."""
    if not _path(db).exists():
        return []
    terms = list(dict.fromkeys(t for x in (w.q or "").split() if (t := _norm(x))))
    filters = []
    args = []
    if w.paper_id:
        filters.append("p.paper_id=?")
        args.append(w.paper_id)
    if not terms and not w.part:
        filters.append("s.part=1")
    if w.part:
        filters.append("s.part=?")
        args.append(w.part)
    for term in terms:
        filters.append("(instr(p.terms,?) OR instr(s.terms,?))")
        args.extend([term, term])
    # Match all words, preferring passages that actually contain the query.
    rank = " + ".join(["(instr(s.terms,?)>0)"] * len(terms) or ["0"])
    grouped = (
        "1"
        if w.paper_id or not terms
        else "row_number() OVER (PARTITION BY paper_id ORDER BY relevance DESC,part)"
    )
    sql = f"""WITH hits AS (
        SELECT p.paper_id,title,source,keywords,kind,parts,skipped,added,part,page,
               {rank} AS relevance
        FROM papers p JOIN passages s USING(paper_id)
        WHERE {" AND ".join(filters) or "1"}
    ), ranked AS (SELECT *,{grouped} AS pos FROM hits)
    SELECT ranked.*,s.body,count(*) OVER () AS total FROM ranked JOIN passages s USING(paper_id,part)
    WHERE pos=1 ORDER BY relevance DESC,added DESC,paper_id,part LIMIT ? OFFSET ?"""
    with closing(sqlite3.connect(_path(db))) as con:
        if not _ready(con):
            return []
        con.row_factory = sqlite3.Row
        rows = con.execute(sql, [*terms, *args, LIMIT, w.offset or 0]).fetchall()
    out = []
    for row in rows:
        item = dict(row)
        item.pop("pos")
        item.pop("relevance")
        body = item.pop("body")
        if w.part:
            item["text"] = body
        else:
            flat = " ".join(body.split())
            at = min(
                (
                    pos
                    for x in (w.q or "").split()
                    if (pos := flat.casefold().find(x.casefold())) >= 0
                ),
                default=0,
            )
            start = max(0, at - 45)
            item["preview"] = (
                ("…" if start else "")
                + flat[start : start + 165]
                + ("…" if len(flat) > start + 165 else "")
            )
        out.append(item)
    return out


def citations(db, experiment, job, refs):
    """Resolve only explicitly opened passages from this answer's successful reads."""
    if not job:
        raise invalid("Read the paper passage in this answer before citing it")
    reads = {}
    for call in agent_calls.calls(db, experiment, job, "read"):
        if not call["ok"] or call["arguments"].get("type") != "paper":
            continue
        record = agent_calls.given(db, call["id"], experiment) or {}
        data = (record.get("given") or {}).get("data") or {}
        for item in data.get("items", [data]):
            if item.get("text"):
                reads.setdefault((item["paper_id"], item["part"]), (call["id"], item))
    result = []
    for ref in refs:
        matched = reads.pop((ref.paper_id, ref.part), None)
        if not matched:
            raise invalid(
                "Cite each passage only once after read type paper and where={paper_id,part} in this answer",
                paper_id=ref.paper_id,
                part=ref.part,
            )
        call, item = matched
        result.append(
            {
                **ref.model_dump(),
                "call": call,
                **{k: item[k] for k in ("title", "source", "page", "kind")},
            }
        )
    return result
