"""The HTTP app: the API under /v1, the workers' tools at /mcp and the built screen (frontend/dist)
at /. Written as annotation's agent_app/app.py."""

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import Headers
from starlette.routing import Route

from . import errors, estimates, progress, shelf
from .agent_answer import Answers
from .agent_chat import router as agent_chat_router
from .agents import router as agents_router
from .config import APP, UI_DIST, VAR
from .db import Database
from .handoff import router as handoff_router
from .jobs import JobQueue
from .jobs import router as jobs_router
from .mcp_worker import create_mcp_app
from .notes import router as notes_router
from .object_types import router as objects_router
from .papers import router as papers_router
from .proposals import router as proposals_router
from .proposals import settle, settle_applying
from .questions import router as questions_router
from .routes import router
from .settings import router as settings_router
from .thoughts import router as thoughts_router
from .training import Training
from .turns import router as turns_router

# Module scripts must load even when the host maps .js to text/plain.
_SCREEN_TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".png": "image/png",
}


class ScreenAssets(StaticFiles):
    def file_response(self, full_path, stat_result, scope, status_code=200):
        response = super().file_response(full_path, stat_result, scope, status_code)
        media_type = _SCREEN_TYPES.get(Path(full_path).suffix.lower())
        if media_type and isinstance(response, FileResponse):
            response.headers["content-type"] = media_type
        return response


def _names_this_machine(place):
    try:
        return urlsplit(f"//{place}").hostname in ("127.0.0.1", "localhost", "::1")
    except ValueError:
        return False


class OnlyThisMachine:

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = Headers(scope=scope)
        origin = headers.get("origin")
        if not _names_this_machine(headers.get("host", "")):
            refused = (421, "not_this_machine", "This app answers only on this machine")
        elif origin and not (
            origin.startswith("http://")
            and _names_this_machine(origin[len("http://") :])
        ):
            refused = (403, "not_this_machine", "This app answers only its own pages")
        else:
            await self.app(scope, receive, send)
            return
        status, code, message = refused
        await JSONResponse(errors.body(code, message), status)(scope, receive, send)


class SettleAfterWrites:
    """After every write under /v1 that succeeded, before its answer goes: the waiting boxes
    whose ground it moved are withdrawn (proposals.settle). A person's press, a worker's tool and
    the outer MCP all write through /v1, so none is missed; reads write nothing."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if (
            scope["type"] != "http"
            or scope["method"] in ("GET", "HEAD", "OPTIONS")
            or not scope["path"].startswith("/v1/")
        ):
            return await self.app(scope, receive, send)
        status = 500

        async def sending(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            elif (
                message["type"] == "http.response.body"
                and not message.get("more_body")
                and status < 400
            ):
                settle(scope["app"].state.db)
            await send(message)

        await self.app(scope, receive, sending)


def create_app(db_path=None, backbones=None):
    """The app; backbones: the shelf's models whose weights a run's box gets (a test's none)."""

    @asynccontextmanager
    async def lifespan(app):
        app.state.db = db = Database(db_path)
        settle_applying(db)
        # The shelf as the app first had it, into new records (definition 3, shelf.py).
        shelf.seed(db)
        # The line of work: the workers' answers and the training runs start by their turn.
        answers = Answers(db, None)
        app.state.training = training = (
            Training(db, VAR) if backbones is None else Training(db, VAR, backbones)
        )
        app.state.jobs = jobs = JobQueue(
            db,
            {
                "answer_heavy": answers.heavy,
                "run": training.run,
                "shelf_check": shelf.Checker(db, VAR).run,
                estimates.KIND: estimates.Measurer(db, VAR).run,
            },
        )
        answers.jobs = training.jobs = jobs
        # An answer ending may make it the steward's turn: it is woken then (definition 9; a
        # run's end wakes at the run's end, training._end).
        jobs.on_end = lambda row, state: progress.job_ended(db, VAR, jobs, row, state)
        # What the server stopped in the middle is said where it was asked, as when it ends
        # (annotation's app.py): a run cut off ends as interrupted, an answer cut off says so.
        for job in jobs.restarted:
            if job["kind"] == "answer_heavy":
                answers.cut_off(job)
        training.interrupted(jobs.restarted)
        shelf.recheck(db, jobs, jobs.restarted)
        estimates.recheck(db, jobs, jobs.restarted)
        # Then the steward is woken where it is its turn and it is not woken (definition 9):
        # the server stopped as a run ended or as the steward answered.
        progress.wake_all(db, VAR, jobs)
        jobs.kick()
        try:
            async with mcp_app.router.lifespan_context(mcp_app):
                yield
        finally:
            await jobs.close()
            db.close()

    app = FastAPI(title="modelloop", lifespan=lifespan)
    app.add_middleware(SettleAfterWrites)
    app.add_middleware(OnlyThisMachine)
    errors.install(app)
    for each in (
        router,
        objects_router,
        proposals_router,
        agents_router,
        handoff_router,
        agent_chat_router,
        questions_router,
        jobs_router,
        notes_router,
        papers_router,
        thoughts_router,
        settings_router,
        shelf.router,
        turns_router,
    ):
        app.include_router(each)
    mcp_app = create_mcp_app(app)
    app.router.routes.append(Route("/mcp", mcp_app, methods=["GET", "POST", "DELETE"]))

    @app.post("/v1/quit", status_code=202)
    async def quit_app(request: Request):
        """The app ends from its screen; the answer goes out before it ends. A server not
        started by __main__ (a test's) has no quit."""
        if not hasattr(request.app.state, "quit"):
            raise errors.ApiError(
                409, "quit_not_here", "This server is not quit from its screen"
            )
        request.app.state.quitting = True
        asyncio.get_running_loop().call_later(0.5, request.app.state.quit)
        return {"quitting": True}

    @app.get("/health")
    def health(request: Request):
        # The folder, so a launcher knows its own app from another's on the port. Once told to
        # quit it is not up any more.
        if getattr(request.app.state, "quitting", False):
            return JSONResponse({"ok": False, "quitting": True}, 503)
        return {"ok": True, "app": "modelloop", "folder": str(APP)}

    if (UI_DIST / "index.html").is_file():
        app.mount("/assets", ScreenAssets(directory=UI_DIST / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def serve_screen(path: str):
            # The screen routes itself; every non-API path gets the same page.
            if path.startswith(("v1/", "mcp")):
                return JSONResponse(errors.body("not_found", "No such endpoint"), 404)
            # A file of the built screen's top (the page's mark), never one outside it.
            found = (UI_DIST / path).resolve()
            if found.parent != UI_DIST.resolve() or not found.is_file():
                found = UI_DIST / "index.html"
            return FileResponse(
                found, media_type=_SCREEN_TYPES.get(found.suffix.lower())
            )
    else:

        @app.get("/", include_in_schema=False)
        def no_screen():
            return PlainTextResponse(
                "The screen is not built. Run: npm ci, then npm run build",
                status_code=503,
            )

    return app
