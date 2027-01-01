"""FastAPI dependency providers shared across routers."""
from __future__ import annotations

import re
import threading
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, UTC
from typing import Any
from collections.abc import Callable
from zoneinfo import ZoneInfo

import httpx
from gotrue.errors import AuthRetryableError
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt

from app.config import Settings, get_settings
from app.constants import Tables
from app.core import impersonation
from app.core.names import RESERVED, clean_name, name_key
from app.core.database import supabase
from app.core.logging import get_logger
from app.services import discord_bot, notification_service

logger = get_logger(__name__)

_bearer = HTTPBearer()

_JWT_AUDIENCE = "authenticated"

# Two kinds of token arrive here. Supabase signs real logins with the project's
# asymmetric signing key (ES256 for this project; RS256 is the other kind
# Supabase issues) and publishes the public half as a key set. "Log in as"
# tokens are minted by this backend itself with the shared HS256 secret (see
# routers/admin.py). Each is only ever checked against its own kind of key.
_HS256 = "HS256"
_ASYMMETRIC_ALGORITHMS = frozenset({"ES256", "RS256"})

# Supabase caches its published key set for 10 minutes, so there's no point in
# holding it longer. A key we haven't seen (a rotation) triggers an immediate
# refetch either way.
_JWKS_CACHE_SECONDS = 600
_JWKS_TIMEOUT_SECONDS = 5

# Tolerates a server clock a little off from Supabase's, which would otherwise
# reject a token issued a second "in the future" or expired a second early.
_CLOCK_LEEWAY_SECONDS = 30

_AUTH_FAILED = "Authenticatie mislukt."
_ACCESS_DENIED = "Toegang geweigerd. Neem contact op met een beheerder."
_ACCESS_DENIED_EMAIL = (
    "Dit Google-account is niet gekoppeld aan een profiel. Heb je je eerder met Discord aangemeld? "
    "Log dan daarmee in. Anders: neem contact op met een beheerder."
)
_DEACTIVATED = "Je account is gedeactiveerd. Neem contact op met een beheerder."

# Sent with the 403 that means "this account may not use the app at all" (not on
# the whitelist, deactivated). The frontend shows its "Geen toegang" screen only
# for these; any other 403 ("not your meal", "admins only") is an ordinary error.
ACCESS_DENIED_HEADER = {"X-Access": "denied"}


def _no_access(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail, headers=ACCESS_DENIED_HEADER)
_TRY_AGAIN = "Kon niet controleren of je toegang hebt. Probeer het opnieuw."
_NOT_YOURSELF = "Je kunt dit alleen voor jezelf doen."

# How long a user's verified identities (see _verified_identity) are reused
# before Supabase is asked again. Identities only change when someone links
# or unlinks a provider, so a few minutes of staleness costs nothing.
_IDENTITY_TTL_SECONDS = 600
_IDENTITY_MISS_TTL_SECONDS = 60

# A stored avatar_url is otherwise never revisited once set (see
# _finalize_returning_user) — if Discord or Google ever stops serving that
# exact image (an old avatar hash, a removed picture), the app would show a
# broken image forever. Re-checked at most this often per profile instead.
_AVATAR_RESYNC_SECONDS = 24 * 60 * 60


def _avatar_stale(profile_row: dict) -> bool:
    synced_at = profile_row.get("avatar_synced_at")
    if not synced_at:
        return True
    try:
        synced = datetime.fromisoformat(str(synced_at).replace("Z", "+00:00"))
    except ValueError:
        return True
    return datetime.now(UTC) - synced > timedelta(seconds=_AVATAR_RESYNC_SECONDS)


def _login_avatar_is_news(profile_row: dict, signed_in_at: datetime | None) -> bool:
    """Whether the picture Supabase has may replace the stored one. Supabase's is from the last login with
    that provider; a picture checked since then (services/avatar_refresh.py asks Discord itself) is newer, and
    putting the login's back would bring back an address that no longer exists."""
    if profile_row.get("avatar_custom"):
        return False
    if not signed_in_at or not profile_row.get("avatar_synced_at"):
        return True
    try:
        synced = datetime.fromisoformat(str(profile_row["avatar_synced_at"]).replace("Z", "+00:00"))
        return signed_in_at > synced
    except (TypeError, ValueError):
        return True


def _strip_discriminator(name: str | None) -> str | None:
    """Discord retired the old username#discriminator format, but every migrated
    account was assigned discriminator "0" for backwards compatibility — the OAuth
    API still returns it literally as e.g. "someuser#0". Strip that trailing
    artifact so display names read clean."""
    if name and name.endswith("#0"):
        return name[:-2]
    return name


_jwks_client: jwt.PyJWKClient | None = None
_jwks_lock = threading.Lock()
_logged_local_check = False
_logged_local_fallback = False


def _jwks(supabase_url: str) -> jwt.PyJWKClient:
    """The project's published signing keys, fetched lazily and cached."""
    global _jwks_client
    if _jwks_client is None:
        with _jwks_lock:
            if _jwks_client is None:
                _jwks_client = jwt.PyJWKClient(
                    f"{supabase_url}/auth/v1/.well-known/jwks.json",
                    cache_jwk_set=True,
                    lifespan=_JWKS_CACHE_SECONDS,
                    timeout=_JWKS_TIMEOUT_SECONDS,
                )
    return _jwks_client


def _decode_token(token: str, settings: Settings) -> dict[str, Any] | None:
    """Verify and decode a Supabase JWT locally — no HTTP call to Supabase Auth.

    Returns the payload on success.
    Raises HTTP 401 if the token is definitively expired.
    Returns None when it can't be checked here — an unfamiliar algorithm, no key
    configured for it, the key set unreachable, a bad signature — so the caller
    falls back to asking Supabase.

    Without the asymmetric branch every real login fails this check (Supabase
    signs them ES256, not HS256), so every API request made an extra round trip
    to Supabase Auth — slower everywhere, and one dropped connection failed a
    whole burst of requests at once.
    """
    global _logged_local_check, _logged_local_fallback
    supabase_url = settings.supabase_url.rstrip("/")
    try:
        algorithm = jwt.get_unverified_header(token).get("alg")
        options: dict[str, Any] = {"require": ["exp", "sub"]}
        if algorithm == _HS256:
            # The only HS256 token trusted here is our own "log in as" one. Anything else is for Supabase to judge,
            # so a leaked JWT secret is worth nothing once it has been revoked there.
            key = impersonation.signing_key(settings)
            if not key or jwt.decode(token, options={"verify_signature": False}).get("iss") != impersonation.ISSUER:
                return None
            return jwt.decode(
                token,
                key,
                algorithms=[_HS256],
                audience=_JWT_AUDIENCE,
                leeway=_CLOCK_LEEWAY_SECONDS,
                options=options,
            )
        if algorithm in _ASYMMETRIC_ALGORITHMS and supabase_url:
            signing_key = _jwks(supabase_url).get_signing_key_from_jwt(token)
            payload = jwt.decode(
                token,
                signing_key.key,
                # The key's own algorithm, not the one the token claims: a token
                # can't pick how it gets checked.
                algorithms=[signing_key.algorithm_name],
                audience=_JWT_AUDIENCE,
                issuer=f"{supabase_url}/auth/v1",
                leeway=_CLOCK_LEEWAY_SECONDS,
                options=options,
            )
            if not _logged_local_check:
                _logged_local_check = True
                logger.info("Auth: verifying logins locally with the project's %s signing key", signing_key.algorithm_name)
            return payload
        return None
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Ongeldige of verlopen sessie. Log opnieuw in.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.PyJWTError as e:
        # Includes a key set that couldn't be fetched. Said once at warning
        # level: if this keeps happening for real logins, the local check isn't
        # working (a missing `cryptography`, a changed issuer) and every request
        # is quietly back to asking Supabase.
        if not _logged_local_fallback:
            _logged_local_fallback = True
            logger.warning("Auth: local token check failed, asking Supabase instead: %s", e)
        else:
            logger.debug("Local JWT decode failed, falling back to Supabase API: %s", e)
        return None


# ── Verified identities ───────────────────────────────────────────────────────
#
# A token's user_metadata must never decide who someone is: the signed-in user
# can rewrite it at will with supabase.auth.updateUser({ data: {...} }), and
# the next token they get carries whatever they wrote — a victim's Discord id
# as provider_id, for instance. The only trustworthy parts of a token are its
# signature and its `sub`. Everything else about the person (Discord id, email,
# names, avatar) is read from the identities Supabase itself recorded during
# the OAuth flow, via the admin API.

@dataclass(frozen=True)
class VerifiedIdentity:
    discord_id: str | None = None
    discord_username: str | None = None
    discord_display_name: str | None = None
    discord_avatar: str | None = None
    discord_signed_in_at: datetime | None = None  # how old discord_avatar is
    email: str | None = None  # only set once Supabase has confirmed it
    email_display_name: str | None = None
    email_avatar: str | None = None
    email_signed_in_at: datetime | None = None


_identity_cache: dict[str, tuple[float, VerifiedIdentity | None]] = {}
_identity_lock = threading.Lock()


def _verified_identity(user_id: str) -> VerifiedIdentity | None:
    """Everything Supabase verified about this auth user, or None when there is
    no such auth user (an impersonation token for a guest profile) or Supabase
    couldn't be reached."""
    now = time.monotonic()
    with _identity_lock:
        hit = _identity_cache.get(user_id)
    if hit and now < hit[0]:
        return hit[1]

    try:
        user = supabase.auth.admin.get_user_by_id(user_id).user
    except Exception as e:
        # Also what an impersonated guest profile (no auth user at all) ends
        # up here with — remember the miss briefly so its every request
        # doesn't ask Supabase again.
        logger.warning("Auth: could not fetch verified identities: %s", e)
        with _identity_lock:
            _identity_cache[user_id] = (now + _IDENTITY_MISS_TTL_SECONDS, None)
        return None

    identity: VerifiedIdentity | None = None
    if user:
        identities = user.identities or []
        discord = next((i for i in identities if i.provider == "discord"), None)
        other = next((i for i in identities if i.provider != "discord"), None)
        discord_data = (discord.identity_data or {}) if discord else {}
        other_data = (other.identity_data or {}) if other else {}
        identity = VerifiedIdentity(
            discord_id=(discord_data.get("provider_id") or discord.id) if discord else None,
            discord_username=_strip_discriminator(discord_data.get("preferred_username") or discord_data.get("name")),
            discord_display_name=discord_data.get("full_name") or discord_data.get("name"),
            discord_avatar=discord_data.get("avatar_url") or discord_data.get("picture"),
            discord_signed_in_at=getattr(discord, "last_sign_in_at", None),
            email=user.email.lower() if user.email and user.email_confirmed_at else None,
            email_display_name=other_data.get("full_name") or other_data.get("name"),
            email_avatar=other_data.get("avatar_url") or other_data.get("picture"),
            email_signed_in_at=getattr(other, "last_sign_in_at", None),
        )

    with _identity_lock:
        _identity_cache[user_id] = (now + _IDENTITY_TTL_SECONDS, identity)
    return identity


def _names_left_on_records() -> set[str]:
    """Names (as `name_key`) on expenses (payer, shares) and rides (driver); a failed lookup only skips this extra check."""
    found: set[str] = set()
    for table, column in (
        (Tables.EXPENSES, "paid_by"), (Tables.EXPENSE_SHARES, "participant"), (Tables.RIDES, "driver"),
    ):
        try:
            rows = supabase.table(table).select(column).execute().data or []
        except Exception as e:
            logger.warning("Could not read %s.%s to protect names: %s", table, column, e)
            continue
        found.update(name_key(str(r[column])) for r in rows if r.get(column))
    return found


MAX_NAME = 40


def _unique_profile_name(candidate: str, *, by_admin: bool = False) -> str:
    """A name for a new profile that nobody uses yet — not as their current
    name and not as a former one (alias), ignoring case. Rides, meals and
    trips record people by name, so a clash would hand the newcomer someone
    else's sign-ups. Discord usernames are unique on Discord, but not against
    Google display names or names people picked themselves here. Nor one a deleted member left on expenses or
    rides: with it would come their debts. An admin may use such a name on purpose, to give it back (`by_admin`)."""
    rows = supabase.table("profiles").select("name, aliases").execute().data or []
    taken = {name_key(n) for r in rows for n in [r.get("name"), *(r.get("aliases") or [])] if n} | RESERVED
    if not by_admin:
        taken |= _names_left_on_records()
    # A Google display name can hold anything: no commas or slashes, which the app uses itself.
    candidate = clean_name(re.sub(r"[,/\\]", " ", candidate))[:MAX_NAME] or "Nieuw lid"
    if name_key(candidate) not in taken:
        return candidate
    for suffix in range(2, 100):
        attempt = f"{candidate}{suffix}"
        if name_key(attempt) not in taken:
            return attempt
    return f"{candidate}-{uuid.uuid4().hex[:6]}"


# ── Read-only members ("kijkers") ─────────────────────────────────────────────
#
# A member flagged `is_viewer` can look at everything and change nothing. It is enforced here, for every
# route at once, because every route authenticates through get_current_user: any request that is not a
# plain read is refused for a viewer, except the few that are about their own account or that merely
# looking records. An admin is never read-only, whatever the flag says.

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
_THEIRS_ALONE = (
    "Dit kan alleen {name} zelf doen. Je bent als {name} ingelogd: "
    "betalingen, naam, koppelingen en het beheer werken dan niet."
)
_READ_ONLY = "Je account is alleen-lezen: je kunt de app bekijken, maar niets aanpassen."

_VIEWER_WRITABLE: tuple[tuple[frozenset[str], re.Pattern[str]], ...] = tuple(
    (frozenset(methods.split("|")), re.compile(pattern))
    for methods, pattern in (
        ("PUT", r"^/api/users/preferences$"),                # their own settings, incl. notifications
        ("POST", r"^/api/users/me/onboarding$"),
        ("POST", r"^/api/users/me/test-notification$"),
        ("POST|DELETE", r"^/api/users/(avatar|banner)$"),    # their own picture
        ("POST", r"^/api/users/me/link-discord$"),
        ("DELETE", r"^/api/users/me/discord$"),
        ("POST", r"^/api/users/me/deletion-request$"),        # they may still ask for their account to go
        ("POST|DELETE", r"^/api/push/subscribe$"),
        ("DELETE", r"^/api/push/subscriptions$"),            # switching push off everywhere
        ("POST", r"^/api/feedback/?$"),                      # they may still say what is wrong
        ("PUT", r"^/api/stories/[^/]+/seen$"),               # watching a story marks it seen
    )
)


def viewer_may_write(method: str, path: str) -> bool:
    """Whether a read-only member may make this request."""
    return method in _SAFE_METHODS or any(method in methods and rx.match(path) for methods, rx in _VIEWER_WRITABLE)


_VIEWER_TTL_SECONDS = 30
_viewer_cache: dict[str, tuple[float, bool]] = {}


def _is_viewer(name: str) -> bool:
    """Whether the member is read-only. Looked up only for requests that would change something, and
    remembered briefly. A database without the column yet (the migration has not run) counts as "no
    one is read-only" rather than as an error, so it can never lock anyone out."""
    now = time.monotonic()
    hit = _viewer_cache.get(name)
    if hit and hit[0] > now:
        return hit[1]
    try:
        rows = supabase.table("profiles").select("is_viewer, is_admin").eq("name", name).execute().data
    except Exception as e:
        logger.warning("Read-only check failed for %s (has the is_viewer migration run?): %s", name, e)
        return False
    viewer = bool(rows and rows[0].get("is_viewer") and not rows[0].get("is_admin"))
    _viewer_cache[name] = (now + _VIEWER_TTL_SECONDS, viewer)
    return viewer


def forget_viewer(name: str) -> None:
    """Drops the remembered answer, after an admin changed it."""
    _viewer_cache.pop(name, None)


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(_bearer),
    settings: Settings = Depends(get_settings),
) -> str:
    """The signed-in member's display name (see `_authenticate`), refused for a read-only member
    when the request would change something, and for an admin logged in as a member when it is
    something only that member may do."""
    name = _authenticate(credentials, settings)
    admin = impersonation.acting_admin(credentials.credentials)
    if admin:
        # The token cannot be taken back, so whoever is no longer an admin is stopped here.
        if not _is_admin(admin):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail=_AUTH_FAILED, headers={"WWW-Authenticate": "Bearer"},
            )
        if impersonation.is_theirs_alone(request.method, request.url.path):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=_THEIRS_ALONE.format(name=name))
        if request.method not in _SAFE_METHODS:
            # Everything is stored under the member's name: this line and the Logboek (services/impersonation_log.py,
            # which reads the note once the request went through) say who did it.
            logger.warning("Impersonation: admin %s as %s: %s %s", admin, name, request.method, request.url.path)
            request.state.impersonation = (admin, name)
    if not viewer_may_write(request.method, request.url.path) and _is_viewer(name):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=_READ_ONLY)
    return name


def _authenticate(
    credentials: HTTPAuthorizationCredentials,
    settings: Settings,
) -> str:
    """Validate the Supabase JWT, enforce the allowlist, and return the user's display name.

    Discord logins are identified by discord_id; every other provider (currently
    just Google) has no such stable Discord identity, so those are identified by
    email instead. Both paths enforce the same whitelist-gated auto-create flow.
    """
    token = credentials.credentials

    try:
        # Prefer local JWT verification (fast, no network call). Falls back to the
        # Supabase Auth API for anything that can't be checked locally.
        payload = _decode_token(token, settings)
        if payload is not None:
            user_id = payload.get("sub") or ""
        else:
            user = _retry_transient(lambda: supabase.auth.get_user(token)).user
            user_id = user.id if user else ""

        if not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=_AUTH_FAILED,
                headers={"WWW-Authenticate": "Bearer"},
            )

        # Stable identity: profiles.id is the Supabase auth user id, which
        # stays the same no matter which linked provider authenticated this
        # session. Try this first so a returning user with more than one
        # linked provider is always found.
        try:
            existing = _retry_transient(
                lambda: supabase.table("profiles").select(
                    "name, is_active, is_first_login, allow_dm, discord_id, avatar_url, avatar_custom, avatar_synced_at, discord_username, email"
                ).eq("id", user_id).execute()
            )
        except Exception as e:
            logger.warning("Auth: profile-by-id lookup failed, falling back: %s", e)
            existing = None

        if existing and existing.data:
            return _finalize_returning_user(existing.data[0], user_id, settings)

        identity = _verified_identity(user_id)
        if identity is None:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_TRY_AGAIN)
        if identity.discord_id:
            return _resolve_discord_user(identity, user_id, settings)
        return _resolve_email_user(identity, user_id, settings)

    except HTTPException:
        raise
    except _TRANSIENT_ERRORS as e:
        # Supabase couldn't be reached, which says nothing about the token. A 401
        # here tells the app the login is bad, so it refreshes the session and
        # replays everything; a 503 is simply retried.
        logger.warning("Auth: Supabase unreachable, answering 503: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_TRY_AGAIN)
    except Exception:
        logger.error("Auth: unexpected error during authentication", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=_AUTH_FAILED,
            headers={"WWW-Authenticate": "Bearer"},
        )


# A connection to Supabase that died under us: the network, not the data. The
# auth library wraps these in its own AuthRetryableError; the database client
# lets httpx's errors through as they are.
_TRANSIENT_ERRORS = (httpx.TransportError, AuthRetryableError)


def _retry_transient(call: Callable[[], Any]) -> Any:
    """Runs a Supabase call, once more if the connection was dropped.

    The Supabase client keeps connections open and reuses them, and now and
    then one is already dead when a request picks it up — in bursts, since the
    app opens with several requests at once. httpx discards a connection that
    failed, so the second attempt goes out on a fresh one.

    This matters most on the sign-in path: every API request passes through it,
    and when the profile-by-id lookup fails, auth falls back to resolving the
    user from token metadata, which can miss an existing profile and deny
    access or create a duplicate.
    """
    try:
        return call()
    except _TRANSIENT_ERRORS:
        return call()


def _finalize_returning_user(profile_row: dict, user_id: str, settings: Settings) -> str:
    """Runs the is_active check, first-login welcome DM, and a conservative
    backfill for a profile already found by its stable id — used for every
    returning user, regardless of which linked provider they signed in with
    this time.

    Backfill only ever fills a field that is currently empty; it never
    overwrites one that already has a value, and it only uses what Supabase
    verified (see _verified_identity). The avatar is the one exception: it is
    also re-checked periodically (_avatar_stale) and overwritten when a login
    since then brought another picture (_login_avatar_is_news).
    """
    profile_name = profile_row["name"]

    if profile_row.get("is_active") is False:
        raise _no_access(_DEACTIVATED)

    if profile_row.get("is_first_login"):
        try:
            supabase.table("profiles").update({"is_first_login": False}).eq("id", user_id).execute()
            existing_discord_id = profile_row.get("discord_id")
            if existing_discord_id and profile_row.get("allow_dm", True):
                discord_bot.send_welcome_dm(settings.discord_bot_token, existing_discord_id, profile_name)
        except Exception as e:
            logger.warning("Auth: first-login handling failed: %s", e)

    missing = [f for f in ("discord_id", "discord_username", "email") if not profile_row.get(f)]
    # A custom-uploaded avatar (app/routers/users.py, upload_avatar) is never
    # touched here — it's a member's own choice, not something to resync back
    # to whatever Discord/Google currently has.
    avatar_custom = bool(profile_row.get("avatar_custom"))
    avatar_due = not avatar_custom and _avatar_stale(profile_row)
    if not missing and not avatar_due:
        return profile_name

    try:
        identity = _verified_identity(user_id)
        if identity is None:
            return profile_name
        sync: dict = {}
        if "discord_id" in missing and identity.discord_id and not _discord_id_taken(identity.discord_id):
            sync["discord_id"] = identity.discord_id
        if "discord_username" in missing and identity.discord_username:
            sync["discord_username"] = identity.discord_username
        if "email" in missing and identity.email:
            sync["email"] = identity.email
        if avatar_due:
            avatar = identity.discord_avatar or identity.email_avatar
            signed_in_at = identity.discord_signed_in_at if identity.discord_avatar else identity.email_signed_in_at
            if avatar and avatar != profile_row.get("avatar_url") and _login_avatar_is_news(profile_row, signed_in_at):
                sync["avatar_url"] = avatar
            # Stamped whether or not it changed, so an unchanged avatar isn't
            # re-fetched from Supabase on every request either.
            sync["avatar_synced_at"] = datetime.now(UTC).isoformat()
        if sync:
            supabase.table("profiles").update(sync).eq("id", user_id).execute()
    except Exception as e:
        logger.warning("Could not sync the profile, the next request tries again: %s", e)

    return profile_name


def _discord_id_taken(discord_id: str) -> bool:
    resp = supabase.table("profiles").select("name").eq("discord_id", discord_id).execute()
    return bool(resp.data)


def _is_whitelisted(column: str, value: str) -> bool:
    try:
        wl = supabase.table("whitelist").select(column).eq(column, value).execute()
    except Exception as e:
        logger.error("Auth: whitelist check failed: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_TRY_AGAIN)
    return bool(wl.data)


def _resolve_discord_user(identity: VerifiedIdentity, user_id: str, settings: Settings) -> str:
    discord_id = identity.discord_id
    assert discord_id  # the caller only routes verified Discord identities here

    _select = "id, name, is_active, is_first_login, allow_dm, discord_id, avatar_url, avatar_custom, avatar_synced_at, discord_username"
    profile_row: dict | None = None
    profile_name: str | None = None
    _db_error = False

    for _attempt in range(2):
        profile_row = None
        profile_name = None
        _db_error = False

        try:
            resp = supabase.table("profiles").select(_select).eq("discord_id", discord_id).execute()
            if resp.data:
                profile_row = resp.data[0]
                profile_name = profile_row["name"]
        except Exception as e:
            logger.warning("Auth: discord_id lookup failed: %s", e)
            _db_error = True

        if profile_name is not None or not _db_error:
            break
        logger.warning("Auth: DB error on first attempt, retrying after 300ms")
        time.sleep(0.3)

    # If DB errors prevented lookup, fail with 401 rather than falling through to
    # profile creation (which would cause a duplicate-key 500 for existing users).
    if profile_name is None and _db_error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticatie mislukt. Probeer het opnieuw.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if profile_name is None:
        # Not linked to any profile yet — only allowlisted Discord accounts get in.
        if not _is_whitelisted("discord_id", discord_id):
            logger.info("Auth: discord_id %s not in whitelist", discord_id)
            raise _no_access(_ACCESS_DENIED)

        # An admin may have created a placeholder profile for this person ahead
        # of time (Admin › Gebruikers). It's only linked to a whitelisted
        # account whose Discord username is exactly its name, and only while
        # it has no login of its own yet (no Discord account, no email).
        # Setting the Discord ID on the placeholder is the surer way: then
        # it's found by ID above and the name doesn't matter.
        profile_row = _claim_stub_profile(identity, _select)
        if profile_row:
            profile_name = profile_row["name"]
            logger.info("Auth: linked Discord account %s to stub profile %s", discord_id, profile_name)
        else:
            profile_row = _create_profile({
                "id": user_id,
                "name": _unique_profile_name(
                    identity.discord_username
                    or _strip_discriminator(identity.discord_display_name)
                    or f"user_{user_id[:8]}"
                ),
                "discord_id": discord_id,
                "discord_username": identity.discord_username,
                "avatar_url": identity.discord_avatar,
            })
            profile_name = profile_row["name"]

    if profile_row.get("is_active") is False:
        raise _no_access(_DEACTIVATED)

    if profile_row.get("is_first_login"):
        try:
            supabase.table("profiles").update({"is_first_login": False}).eq("id", profile_row["id"]).execute()
            if profile_row.get("allow_dm", True):
                discord_bot.send_welcome_dm(settings.discord_bot_token, discord_id, profile_name)
        except Exception as e:
            logger.warning("Auth: first-login DM failed: %s", e)

    # Best-effort: keep Discord-owned fields current. Only write what changed —
    # this runs on every request for profiles whose id isn't the auth user id.
    try:
        sync: dict = {}
        if profile_row.get("discord_id") != discord_id:
            sync["discord_id"] = discord_id
        if (
            identity.discord_avatar
            and profile_row.get("avatar_url") != identity.discord_avatar
            and _login_avatar_is_news(profile_row, identity.discord_signed_in_at)
        ):
            sync["avatar_url"] = identity.discord_avatar
            sync["avatar_synced_at"] = datetime.now(UTC).isoformat()
        if identity.discord_username and profile_row.get("discord_username") != identity.discord_username:
            sync["discord_username"] = identity.discord_username
        if sync:
            supabase.table("profiles").update(sync).eq("id", profile_row["id"]).execute()
    except Exception as e:
        logger.warning("Could not sync the Discord details of a profile: %s", e)

    return profile_name


def _claim_stub_profile(identity: VerifiedIdentity, select: str) -> dict | None:
    # Only the Discord username: it's unique on Discord, unlike the display
    # name, which anyone can set to anything.
    candidates = [identity.discord_username] if identity.discord_username else []
    for candidate in candidates:
        try:
            resp = (
                supabase.table("profiles")
                .select(select)
                .eq("name", candidate)
                .is_("discord_id", "null")
                # A profile with an email is a real Google login, not a
                # placeholder — never hand that to a Discord account.
                .is_("email", "null")
                .execute()
            )
        except Exception as e:
            logger.warning("Auth: stub profile lookup failed: %s", e)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_TRY_AGAIN)
        if resp.data:
            return resp.data[0]
    return None


def _whitelisted_as_viewer(fields: dict) -> bool:
    """Whether the whitelist entry this new member got in through says "alleen kijken". Best effort: if
    the column is not there yet, nobody is a viewer."""
    try:
        for column in ("discord_id", "email"):
            value = fields.get(column)
            if value and supabase.table("whitelist").select("viewer").eq(column, value).eq("viewer", True).execute().data:
                return True
    except Exception as e:
        logger.warning("Auth: could not read the viewer flag of the whitelist entry: %s", e)
    return False


def _create_profile(fields: dict) -> dict:
    insert_data = {
        "is_active": True,
        "is_first_login": True,
        "allow_dm": True,
        **{k: v for k, v in fields.items() if v},
    }
    if _whitelisted_as_viewer(fields):
        insert_data["is_viewer"] = True
    try:
        resp = supabase.table("profiles").insert(insert_data).execute()
    except Exception as e:
        logger.error("Auth: auto-create profile failed: %s", e)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Profiel aanmaken mislukt.")
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Profiel aanmaken mislukt.")
    logger.info("Auth: auto-created profile for %s", insert_data["name"])
    _announce_new_profile(resp.data[0]["name"])
    return resp.data[0]


def _run_in_background(target: Callable[..., None], *args: Any) -> None:
    """Runs `target` on its own thread so a slow Discord or push service never holds up a login.
    Separate from the request's BackgroundTasks because the sign-in code has no access to them."""
    threading.Thread(target=target, args=args, daemon=True).start()


def _announce_new_profile(name: str) -> None:
    """Tells the admins who asked to hear about it (category `new_user`) that somebody logged in for
    the first time. Tied to the successful insert in `_create_profile`, so a retried or concurrent
    login (whose insert is refused: the id is taken) never announces twice, and a stub profile that
    is claimed or one an admin created by hand never announces at all. Best effort: nothing in here
    may fail or delay the login."""
    try:
        settings = get_settings()
        _run_in_background(notification_service.notify_new_user, settings.discord_bot_token, name, settings.app_url)
    except Exception as e:
        logger.warning("Auth: could not announce the new profile %s: %s", name, e)


def _resolve_email_user(identity: VerifiedIdentity, user_id: str, settings: Settings) -> str:
    """Non-Discord providers (currently just Google) have no discord_id, so the
    confirmed email address is the stable identity instead — mirrors
    _resolve_discord_user's lookup -> whitelist -> auto-create -> active-check
    -> backfill flow."""
    email = identity.email
    if not email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=_AUTH_FAILED,
            headers={"WWW-Authenticate": "Bearer"},
        )

    _select = "id, name, is_active, is_first_login, allow_dm, avatar_url, avatar_custom, avatar_synced_at, email"
    profile_row: dict | None = None
    profile_name: str | None = None
    _db_error = False

    for _attempt in range(2):
        profile_row = None
        profile_name = None
        _db_error = False
        try:
            resp = supabase.table("profiles").select(_select).eq("email", email).execute()
            if resp.data:
                profile_row = resp.data[0]
                profile_name = profile_row["name"]
        except Exception as e:
            logger.warning("Auth: email lookup failed: %s", e)
            _db_error = True

        if profile_name is not None or not _db_error:
            break
        logger.warning("Auth: DB error on first attempt, retrying after 300ms")
        time.sleep(0.3)

    if profile_name is None and _db_error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticatie mislukt. Probeer het opnieuw.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if profile_name is None:
        if not _is_whitelisted("email", email):
            logger.info("Auth: email %s not in whitelist", email)
            raise _no_access(_ACCESS_DENIED_EMAIL)
        profile_row = _create_profile({
            "id": user_id,
            "name": _unique_profile_name(identity.email_display_name or email.split("@")[0]),
            "email": email,
            "avatar_url": identity.email_avatar,
        })
        profile_name = profile_row["name"]

    if profile_row.get("is_active") is False:
        raise _no_access(_DEACTIVATED)

    # No discord_id to send a welcome DM to — just clear the flag.
    if profile_row.get("is_first_login"):
        try:
            supabase.table("profiles").update({"is_first_login": False}).eq("id", profile_row["id"]).execute()
        except Exception as e:
            logger.warning("Auth: clearing is_first_login failed: %s", e)

    try:
        if (
            identity.email_avatar
            and profile_row.get("avatar_url") != identity.email_avatar
            and _login_avatar_is_news(profile_row, identity.email_signed_in_at)
        ):
            supabase.table("profiles").update({
                "avatar_url": identity.email_avatar, "avatar_synced_at": datetime.now(UTC).isoformat(),
            }).eq("id", profile_row["id"]).execute()
    except Exception as e:
        logger.warning("Could not store the login's avatar: %s", e)

    return profile_name


def _is_admin(name: str) -> bool:
    try:
        resp = supabase.table("profiles").select("is_admin").eq("name", name).execute()
    except Exception as e:
        # Not "not an admin": a database hiccup must not turn an admin's request
        # into a refusal (which used to bounce them to the "Geen toegang" screen).
        logger.error("Admin check failed for %s: %s", name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Databasefout. Probeer het opnieuw.")
    return bool(resp.data and resp.data[0].get("is_admin"))


def get_admin_user(current_user: str = Depends(get_current_user)) -> str:
    """Extends get_current_user — additionally requires is_admin = true on the profile row."""
    if not _is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Toegang geweigerd. Alleen admins hebben toegang tot dit gedeelte.",
        )
    return current_user


def act_as(current_user: str, requested: str | None) -> str:
    """The name an action is performed for. Members only ever act for
    themselves; admins may name someone else. Every endpoint that takes a
    user name from the request (RSVPs, ride seats, "paid by", …) routes it
    through here instead of trusting it."""
    if not requested or requested == current_user:
        return current_user
    if _is_admin(current_user) or _is_own_former_name(current_user, requested):
        return requested
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=_NOT_YOURSELF)


def act_for_anyone(current_user: str, requested: str | None, *, adding: bool = False) -> str:
    """The name an action is performed for, where members may sign up anyone:
    meals, ride seats, restaurant cars, trip days and hotel rooms. Things that
    belong to one person (who paid, location pings, cosplays) still go through
    act_as. See docs/acting-for-others.md.

    `adding` is for actions that put a name on a list: it has to be a member,
    so nobody can fill a ride or a room with made-up names. Taking a name off
    a list accepts any name, so an entry left by someone who was renamed or
    removed can still be cleared."""
    name = (requested or "").strip() or current_user
    if adding and name != current_user and not _profile_exists(name):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Onbekend lid. Kies een naam uit de lijst.")
    return name


def _profile_exists(name: str) -> bool:
    try:
        return bool(supabase.table("profiles").select("id").eq("name", name).limit(1).execute().data)
    except Exception as e:
        logger.error("Member lookup failed for %r: %s", name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Databasefout. Probeer het opnieuw.")


def act_for_anyone_bulk(current_user: str, requested: list[str], *, adding: bool = False) -> list[str]:
    """`act_for_anyone` for a whole list of names in one call — one profile
    lookup for the lot instead of one per name. Signing several people up for
    several days used to fire a lookup (and a write) per person, which is why
    it visibly crawled one name at a time; a "day" endpoint that takes the
    whole list gets this down to one lookup and one write per day instead."""
    names = [(r or "").strip() or current_user for r in requested]
    if adding:
        to_check = {n for n in names if n != current_user}
        if to_check:
            try:
                found = {
                    r["name"] for r in
                    supabase.table("profiles").select("name").in_("name", list(to_check)).execute().data or []
                }
            except Exception as e:
                logger.error("Member lookup failed for %r: %s", to_check, e)
                raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Databasefout. Probeer het opnieuw.")
            missing = sorted(to_check - found)
            if missing:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Onbekend lid: {', '.join(missing)}. Kies een naam uit de lijst.",
                )
    return names


def require_admin_for_finished_trip(current_user: str, day_id: str, names: list[str]) -> None:
    """Once every day of a trip is over, who was there is history: a member may still change their own sign-up
    (under any of their names), somebody else's only an admin."""
    if all(n == current_user for n in names):
        return
    mine = _own_names(current_user)
    if all(n in mine for n in names) or _is_admin(current_user):
        return
    try:
        day = supabase.table("event_days").select("event_id").eq("id", day_id).execute().data
        days = supabase.table("event_days").select("date").eq("event_id", day[0]["event_id"]).execute().data if day else []
    except Exception as e:
        logger.error("Failed to look up the days of %s: %s", day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Databasefout. Probeer het opnieuw.")
    # The night after the last day still belongs to it (`tripTodayKey` in the frontend).
    today = (datetime.now(ZoneInfo("Europe/Amsterdam")) - timedelta(hours=5)).date().isoformat()
    if days and max(str(d["date"])[:10] for d in days) < today:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dit evenement is voorbij. Alleen een beheerder kan nog anderen aan- of afmelden.",
        )


def _own_names(current_user: str) -> set[str]:
    """Every name a stored row can carry for this member: their current name, their Discord username and their
    former names (aliases). Older rows keep the name from before a rename, and a Discord username is what
    someone was signed up under before they had a name of their own. Members edit their own alias list, so a
    name only counts while no other profile goes by it (as its name, Discord username or alias), the same rule
    the frontend applies (`ownIdentities` in utils/people.ts). Empty when the lookup fails: ownership is never
    granted on a guess."""
    try:
        rows = supabase.table("profiles").select("name, discord_username, aliases").execute().data or []
    except Exception as e:
        logger.error("Own-names lookup failed for %s: %s", current_user, e)
        return set()
    mine: set[str] = set()
    taken: set[str] = set()
    for row in rows:
        names = [n for n in [row.get("name"), row.get("discord_username"), *(row.get("aliases") or [])] if n]
        if row.get("name") == current_user:
            mine.update(names)
        else:
            taken.update(n.casefold() for n in names)
    return {n for n in mine if n == current_user or n.casefold() not in taken}


def _is_own_former_name(current_user: str, name: str) -> bool:
    """Older RSVPs and seats still carry someone's name from before a rename,
    which lives on in their aliases — leaving a trip clears those too."""
    return name in _own_names(current_user)


def is_own_name(current_user: str, owner: str | None) -> bool:
    """Whether a row owned by `owner` is the signed-in member's: under their current name or under a name of
    theirs from before (see `_own_names`). The current name is checked first, with no lookup."""
    if not owner:
        return False
    return owner == current_user or owner in _own_names(current_user)


def require_owner_or_admin(current_user: str, owner: str | None, detail: str) -> None:
    """For changing or deleting something someone else created. The owner may be stored under a name the
    member had before a rename, or under their Discord username."""
    if is_own_name(current_user, owner):
        return
    if _is_admin(current_user):
        return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)
