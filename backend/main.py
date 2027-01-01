from __future__ import annotations

import re
import time
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from collections.abc import AsyncGenerator

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import get_settings
from app.constants import API_PREFIX, Tables
from app.core.db_timing import start_request
from app.core.dedupe import prevent_double_saves
from app.core.database import supabase
from app.core.logging import configure_logging, get_logger
from app.core.security import add_security_headers, limit_body_size, rate_limit
from app.routers import admin, admin_content, admin_media, admin_reminders, announcements, badges, calendar, changelog, cosplays, discord_interactions, expenses, feedback, link_preview, meal_categories, meals, meetings, parking, push, ride_costs, rides, settlements, stories, ticket_polls, users, weather
from app.services.avatar_refresh import refresh_discord_avatars
from app.services.impersonation_log import record_changes
from app.services.notification_service import send_waiting
from app.services.reminder_scheduler import (
    check_and_send_reminders,
    check_and_send_ride_reminders,
    check_and_send_ticket_reminders,
)

configure_logging()
logger = get_logger(__name__)

# Single source of truth for the app version — backend/VERSION (kept inside
# backend/ rather than the repo root so it's always included in the Docker
# build context, whether that context is the repo root or backend/ itself).
# Bump it there only; the frontend reads the same file at build time (see
# frontend/vite.config.ts).
APP_VERSION = (Path(__file__).parent / "VERSION").read_text().strip()

_scheduler = AsyncIOScheduler(timezone="Europe/Amsterdam")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Verify Supabase connectivity on startup, then start the reminder scheduler."""
    try:
        supabase.table(Tables.PROFILES).select("name").limit(1).execute()
        logger.info("Supabase connection established")
    except Exception as e:
        logger.warning("Supabase warmup failed — check credentials in .env: %s", e)
    if not get_settings().supabase_jwt_secret:
        # Otherwise the first sign is a 503 on the admin "log in as" button.
        logger.warning("SUPABASE_JWT_SECRET is empty — admin 'log in as' and the calendar feed link will not work")

    _scheduler.add_job(check_and_send_reminders, "cron", hour=8, minute=0)
    # And once after a start: a server that was down at 08:00 still sends it that day. What was sent is not sent again.
    _scheduler.add_job(check_and_send_reminders, "date", run_date=datetime.now(UTC) + timedelta(seconds=45))
    # Ticket-sale timing needs finer granularity than a daily check — sale_start
    # carries an exact time, not just a date.
    _scheduler.add_job(check_and_send_ticket_reminders, "interval", minutes=15)
    _scheduler.add_job(check_and_send_ride_reminders, "interval", minutes=5)
    _scheduler.add_job(send_waiting, "interval", minutes=5)
    # Not async, so it runs in a thread and a slow Discord holds up nothing. Also once after a start,
    # so a picture that broke does not wait for the night.
    _scheduler.add_job(refresh_discord_avatars, "cron", hour=5, minute=0)
    _scheduler.add_job(refresh_discord_avatars, "date", run_date=datetime.now(UTC) + timedelta(seconds=30))
    _scheduler.start()
    logger.info("Reminder scheduler started (daily 08:00, rides every 5 min, ticket sales every 15 min, Europe/Amsterdam)")

    yield

    _scheduler.shutdown(wait=False)
    logger.info("Reminder scheduler stopped")


settings = get_settings()

app = FastAPI(
    title="Ankerd Con API",
    version=APP_VERSION,
    docs_url=f"{API_PREFIX}/docs" if settings.api_docs_enabled else None,
    redoc_url=f"{API_PREFIX}/redoc" if settings.api_docs_enabled else None,
    openapi_url=f"{API_PREFIX}/openapi.json" if settings.api_docs_enabled else None,
    lifespan=lifespan,
)

# Order matters: the last one added runs first. The headers middleware wraps
# the others, so even a 413 or 429 gets the security headers.
app.middleware("http")(record_changes())
app.middleware("http")(prevent_double_saves())
app.middleware("http")(rate_limit(settings))
app.middleware("http")(limit_body_size())
app.middleware("http")(add_security_headers(settings))


# A request that takes this long is worth a line in the log. The site feeling slow
# comes and goes, and when it happens the question is always the same: was it the
# database, the photo storage, or the network in front of the app? This says which
# request, how long, and how many others were in progress at the time.
_SLOW_REQUEST_SECONDS = 1.5
_in_flight = 0


@app.middleware("http")
async def time_requests(request: Request, call_next):
    """Logs slow requests and puts the time in a Server-Timing header (shown under
    Timing in the browser's network tab). Added last, so it runs first and times
    everything else, middleware included."""
    global _in_flight
    started = time.perf_counter()
    db = start_request()
    _in_flight += 1
    try:
        response = await call_next(request)
    finally:
        _in_flight -= 1
    elapsed = time.perf_counter() - started
    if request.url.path.startswith(API_PREFIX):
        response.headers["Server-Timing"] = f"app;dur={elapsed * 1000:.0f}"
    if elapsed >= _SLOW_REQUEST_SECONDS:
        logger.warning(
            "Slow request: %s %s took %.1fs (status %s, %d database calls in %.1fs, %d other requests in progress)",
            request.method, request.url.path, elapsed, response.status_code, db.calls, db.seconds, _in_flight,
        )
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Access"],
)


# Vite names its build output like `index-8998340c.js` — the hash is the file's
# content, so such a URL can never mean anything else. Files we ship by hand
# (public/assets/images/…, public/icons/…) keep their name across builds and
# must NOT be treated that way.
_HASHED_ASSET = re.compile(r"-[0-9a-f]{8,}\.[a-z0-9]+$")


@app.middleware("http")
async def cache_static_assets(request: Request, call_next):
    """Tells browsers what they may keep and for how long.

    Content-hashed build output is immutable and cached for a year: a returning
    visitor reads the bundle from disk instead of the network.

    Everything else gets `no-cache`, which still allows a cached copy but forces
    a revalidation first. That matters most for index.html: it is the one file
    that names the current bundle, and without a Cache-Control header browsers
    fall back to heuristic caching and may hold on to it for hours. After a
    deploy, such a stale index.html asks for chunk filenames the new build no
    longer has, and the app fails to start until its storage is cleared — which
    is exactly what a returning visitor is least equipped to do.
    """
    response = await call_next(request)
    path = request.url.path
    if path.startswith(API_PREFIX):
        return response
    if path.startswith("/assets/") and _HASHED_ASSET.search(path):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    else:
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> Response:
    """Pass through HTTPExceptions as clean JSON — no tracebacks.

    One exception: StaticFiles(html=True) only serves index.html for an
    exact directory match, not for arbitrary client-routed paths — so a
    404 for a path with no file extension (i.e. not a missing asset) is
    someone reloading on a page other than the root, and should hand back
    the SPA shell so React Router can handle it, not a raw JSON error.
    """
    path = request.url.path
    if (
        exc.status_code == 404
        and _dist.exists()
        and not path.startswith(API_PREFIX)
        and "." not in path.rsplit("/", 1)[-1]
    ):
        return HTMLResponse((_dist / "index.html").read_text(encoding="utf-8"))
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=getattr(exc, "headers", None),
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    """A Dutch message: our own validators' when one of those refused it, else a general one."""
    own = next((e["ctx"]["error"] for e in exc.errors() if e.get("type") == "value_error" and "error" in (e.get("ctx") or {})), None)
    logger.warning(
        "Validation error on %s %s: %s",
        request.method,
        request.url.path,
        exc.errors(),
    )
    return JSONResponse(
        status_code=422,
        content={"detail": str(own) if own else "Ongeldige invoer. Controleer je gegevens en probeer het opnieuw."},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Catch-all — ensures no raw tracebacks ever reach the client."""
    logger.error(
        "Unhandled exception on %s %s",
        request.method,
        request.url.path,
        exc_info=True,
    )
    return JSONResponse(
        status_code=500,
        content={"detail": "Er is een onverwachte fout opgetreden. Probeer het opnieuw."},
    )


# ── API routers ────────────────────────────────────────────────────
app.include_router(users.router,    prefix=API_PREFIX)
app.include_router(rides.router,    prefix=API_PREFIX)
app.include_router(meals.router,    prefix=API_PREFIX)
app.include_router(meal_categories.router, prefix=API_PREFIX)
app.include_router(ride_costs.router, prefix=API_PREFIX)
app.include_router(ticket_polls.router, prefix=API_PREFIX)
app.include_router(discord_interactions.router, prefix=API_PREFIX)
app.include_router(calendar.router, prefix=API_PREFIX)
app.include_router(badges.router,    prefix=API_PREFIX)
app.include_router(announcements.router, prefix=API_PREFIX)
app.include_router(changelog.router,    prefix=API_PREFIX)
app.include_router(feedback.router,     prefix=API_PREFIX)
app.include_router(push.router,         prefix=API_PREFIX)
app.include_router(cosplays.router,  prefix=API_PREFIX)
app.include_router(expenses.router,  prefix=API_PREFIX)
app.include_router(settlements.router, prefix=API_PREFIX)
app.include_router(stories.router,   prefix=API_PREFIX)
app.include_router(admin.router,     prefix=API_PREFIX)
app.include_router(admin_content.router, prefix=API_PREFIX)
app.include_router(admin_media.router, prefix=API_PREFIX)
app.include_router(admin_reminders.router, prefix=API_PREFIX)
app.include_router(weather.router,   prefix=API_PREFIX)
app.include_router(parking.router,   prefix=API_PREFIX)
app.include_router(meetings.router,  prefix=API_PREFIX)


@app.get(f"{API_PREFIX}/health", tags=["meta"])
def health() -> dict:
    return {"status": "ok", "service": "ankerd-con-api"}


# ── Serve React frontend (only present after `npm run build`) ──────
_dist = Path(__file__).parent / "dist"
if _dist.exists():
    # Link-embed previews for crawlers (Discord, Slack, ...) — registered
    # before the SPA catch-all so it can intercept /events/{id} first.
    app.include_router(link_preview.router)
    app.mount("/", StaticFiles(directory=str(_dist), html=True), name="frontend")
