from datetime import datetime, UTC
import json
import time
import uuid

from fastapi.concurrency import run_in_threadpool
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Response, UploadFile, status

from app import messages as M
from app.config import Settings, get_settings

from app.constants import Tables
from app.core import minio_client
from app.core.logging import get_logger
from app.core.uploads import clean_image, read_capped
from app.dependencies import _is_admin, act_as, get_current_user, _strip_discriminator
from app.models.user import CompleteOnboardingRequest, LocationPingRequest, UpdateNameRequest, UpdatePreferencesRequest, User
from app.routes import UserRoutes
from app.services import avatar_refresh, member_export, notification_service
from app.services.profile_merge import is_placeholder
from app.services.notification_service import ADMIN_ONLY_CATEGORIES
from app.services.discord_bot import escape_markdown
from app.core.database import supabase

logger = get_logger(__name__)

# Banners used to live in this Supabase Storage bucket; new ones go to MinIO.
LEGACY_BANNER_BUCKET = "banners"
BANNER_MAX_BYTES = 8 * 1024 * 1024  # 8 MB
BANNER_ALLOWED_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp"}

AVATAR_MAX_BYTES = 5 * 1024 * 1024  # 5 MB
AVATAR_ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
# GIFs aren't re-encoded (clean_image only checks them, to keep the animation),
# so unlike the other formats nothing shrinks it after upload — capped tighter here.
AVATAR_GIF_MAX_BYTES = 2 * 1024 * 1024  # 2 MB

router = APIRouter(prefix=UserRoutes.PREFIX, tags=["users"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."


def _remove_banner_file(url: str | None) -> None:
    """Best-effort cleanup of a replaced or removed banner, wherever it lives."""
    if not url:
        return
    try:
        if key := minio_client.key_from_url(url):
            minio_client.delete_object(key)
        elif f"/public/{LEGACY_BANNER_BUCKET}/" in url:
            path = url.split(f"/public/{LEGACY_BANNER_BUCKET}/")[-1].split("?")[0]
            supabase.storage.from_(LEGACY_BANNER_BUCKET).remove([path])
    except Exception as e:
        logger.warning("Could not remove the old file %s: %s", url, e)


def _names_claimed_by_others(names: list[str], current_user: str) -> list[str]:
    """Names that already belong to someone else — as their current name or
    one of their former names (aliases). Rides, meals and trips record people
    by name, so claiming one of those would hand you their sign-ups."""
    wanted = {n.strip().casefold(): n for n in names if n and n.strip()}
    if not wanted:
        return []
    try:
        rows = supabase.table(Tables.PROFILES).select("name, aliases, discord_username").execute().data
    except Exception as e:
        logger.error("Failed to check names against other profiles: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    taken: set[str] = set()
    for row in rows:
        if row["name"] == current_user:
            continue
        taken.update(n.casefold() for n in [row["name"], row.get("discord_username"), *(row.get("aliases") or [])] if n)
    # A deleted member's name stays on their expenses and rides. Handing it to a new member would
    # let them request payment for the debts left under it, so those names are taken too, unless
    # they are one of the caller's own (a former name of theirs is still theirs).
    mine = {current_user.casefold()}
    for row in rows:
        if row["name"] == current_user:
            mine.update(a.casefold() for a in (row.get("aliases") or []) if a)
    taken.update(_names_left_on_records() - mine)
    return [original for key, original in wanted.items() if key in taken]


def _names_left_on_records() -> set[str]:
    """Casefolded names on expenses (payer, shares) and rides (driver); a failed lookup only skips this extra check."""
    found: set[str] = set()
    for table, column in (
        (Tables.EXPENSES, "paid_by"), (Tables.EXPENSE_SHARES, "participant"), (Tables.RIDES, "driver"),
    ):
        try:
            rows = supabase.table(table).select(column).execute().data or []
        except Exception as e:
            logger.warning("Could not read %s.%s to protect names: %s", table, column, e)
            continue
        found.update(str(r[column]).casefold() for r in rows if r.get(column))
    return found


def _reject_claimed_aliases(aliases: list[str] | None, current_user: str) -> None:
    if not aliases:
        return
    # Only aliases being added now: an overlap already in older data
    # shouldn't stop someone from saving the rest of their profile.
    try:
        row = supabase.table(Tables.PROFILES).select("aliases").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to fetch aliases for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    existing = set((row.data[0].get("aliases") or []) if row.data else [])
    claimed = _names_claimed_by_others([a for a in aliases if a not in existing], current_user)
    if claimed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Deze naam hoort al bij een ander account: {', '.join(claimed)}.",
        )


@router.get(UserRoutes.LIST, response_model=list[User])
def list_all_users_safely(_: str = Depends(get_current_user)) -> list[User]:
    """Fetch all users — scrubs sensitive fields before returning."""
    try:
        response = supabase.table(Tables.PROFILES).select("*").execute()
    except Exception as e:
        logger.error("Failed to list users: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    safe_users = []
    for user in response.data:
        user.pop("passcode", None)
        user["is_placeholder"] = is_placeholder(user)
        safe_users.append(user)
    return safe_users


def _require_admin_for_categories(categories: list[str] | None, user: str) -> None:
    """Some notification categories (new feedback) are for admins only."""
    if categories and ADMIN_ONLY_CATEGORIES.intersection(categories) and not _is_admin(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Deze melding is alleen voor admins.",
        )


@router.put(UserRoutes.PREFERENCES, status_code=status.HTTP_204_NO_CONTENT)
def update_preferences(
    body: UpdatePreferencesRequest,
    current_user: str = Depends(get_current_user),
) -> None:
    updates = {k: v for k, v in {
        "color":                   body.color,
        "font":                    body.font,
        "bio":                     body.bio,
        "car_description":         body.car_description,
        "car_color":               body.car_color,
        "banner_color":            body.banner_color,
        "banner_position":         body.banner_position,
        "pronouns":                body.pronouns,
        "phone_number":            body.phone_number,
        "aliases":                 body.aliases,
        "allow_dm":                body.allow_dm,
        "show_greeting":           body.show_greeting,
        "notify_own_trips_only":   body.notify_own_trips_only,
        "notification_categories": body.notification_categories,
        "quiet_hours_start":       body.quiet_hours_start,
        "quiet_hours_end":         body.quiet_hours_end,
    }.items() if v is not None}
    if body.quiet_hours_off:
        updates["quiet_hours_start"] = None
        updates["quiet_hours_end"] = None

    if not updates:
        return
    _require_admin_for_categories(body.notification_categories, current_user)
    _reject_claimed_aliases(body.aliases, current_user)

    try:
        response = supabase.table(Tables.PROFILES).update(updates).eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to update preferences for %s: %s", current_user, e)
        # The quiet hours need migration v2.44: say so, instead of a database error that tells nothing.
        if "car_description" in str(e) or "car_color" in str(e):
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Je auto opslaan kan nog niet. Probeer het later opnieuw.")
        if "quiet_hours" in str(e):
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Stille uren zijn nog niet beschikbaar. Probeer het later opnieuw.")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")


# Kept in memory per process, like the feedback limit: enough to stop one member flooding themselves.
_TEST_MAX_PER_HOUR = 5
_test_sent: dict[str, list[float]] = {}


@router.post(UserRoutes.TEST_NOTIFICATION, status_code=status.HTTP_204_NO_CONTENT)
def send_test_notification(
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    """Sends the member one message through the channel(s) they have set up (Discord DM and/or push),
    so they can see for themselves that it arrives."""
    now = time.monotonic()
    recent = [t for t in _test_sent.get(current_user, []) if now - t < 3600]
    if len(recent) >= _TEST_MAX_PER_HOUR:
        _test_sent[current_user] = recent
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Je hebt net al een paar testmeldingen gestuurd. Probeer het over een uur opnieuw.",
        )
    _test_sent[current_user] = [*recent, now]
    try:
        rows = supabase.table(Tables.PROFILES).select("id").eq("name", current_user).execute().data
    except Exception as e:
        logger.error("Failed to look up %s for a test notification: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    notification_service.send_personal_dm(settings.discord_bot_token, rows[0]["id"], M.DM_TEST_NOTIFICATION, title="Testmelding")


@router.patch(UserRoutes.NAME, status_code=status.HTTP_204_NO_CONTENT)
def update_name(
    body: UpdateNameRequest,
    current_user: str = Depends(get_current_user),
) -> None:
    """Let a user rename themselves. Validates uniqueness and format.

    WARNING: This only updates the profiles table. Historical data in other tables
    (ride passengers, meal participants, payment paid_by, etc.) still uses the old name
    and will not be updated automatically.
    """
    new_name = body.new_name  # already stripped by the validator

    if new_name == current_user:
        return

    try:
        existing = supabase.table(Tables.PROFILES).select("name").eq("name", new_name).execute()
    except Exception as e:
        logger.error("Failed to check name uniqueness for %s: %s", new_name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if existing.data or _names_claimed_by_others([new_name], current_user):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Deze naam is al in gebruik door een ander account.",
        )

    try:
        profile_row = supabase.table(Tables.PROFILES).select("aliases").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to fetch aliases for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    current_aliases: list[str] = (profile_row.data[0].get("aliases") or []) if profile_row.data else []
    if current_user not in current_aliases:
        current_aliases = current_aliases + [current_user]

    try:
        response = supabase.table(Tables.PROFILES).update({
            "name": new_name,
            "aliases": current_aliases,
        }).eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to update name for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    try:
        # A phone is looked up by the name of now: left behind, its notifications stop without a word.
        supabase.table(Tables.PUSH_SUBSCRIPTIONS).update({"user_name": new_name}).eq("user_name", current_user).execute()
    except Exception as e:
        logger.error("Could not move the push subscriptions of %s to %s: %s", current_user, new_name, e)


@router.put(UserRoutes.LOCATION, status_code=status.HTTP_204_NO_CONTENT)
def ping_location(
    identifier: str,
    body: LocationPingRequest,
    current_user: str = Depends(get_current_user),
) -> None:
    """Update the live location ping for a user.

    Stored as JSON in the existing `live_location_ping` text column: zone, note,
    an ISO timestamp (the frontend hides pings after a couple of hours) and the
    optional coordinates. Older pings are plain "zone|text (at HH:MM)" strings,
    which the frontend still understands.
    """
    identifier = act_as(current_user, identifier)
    ping: dict = {
        "zone": body.zone.strip(),
        "text": body.text.strip(),
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    if body.lat is not None and body.lng is not None:
        ping["lat"] = round(body.lat, 5)
        ping["lng"] = round(body.lng, 5)
        if body.accuracy is not None:
            ping["accuracy"] = round(body.accuracy)
    value = json.dumps(ping, ensure_ascii=False)
    try:
        response = supabase.table(Tables.PROFILES).update({"live_location_ping": value}).eq("name", identifier).execute()
    except Exception as e:
        logger.error("Failed to update location ping for %s: %s", identifier, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")


@router.post(UserRoutes.ONBOARDING, status_code=status.HTTP_204_NO_CONTENT)
def complete_onboarding(
    body: CompleteOnboardingRequest,
    current_user: str = Depends(get_current_user),
) -> None:
    """Mark onboarding as completed and save initial profile preferences."""
    updates: dict = {"onboarding_completed": True, "allow_dm": body.allow_dm}
    if body.pronouns is not None:
        updates["pronouns"] = body.pronouns
    if body.bio is not None:
        updates["bio"] = body.bio
    if body.phone_number is not None:
        updates["phone_number"] = body.phone_number
    if body.color is not None:
        updates["color"] = body.color
    if body.banner_color is not None:
        updates["banner_color"] = body.banner_color
    if body.aliases is not None:
        _reject_claimed_aliases(body.aliases, current_user)
        updates["aliases"] = body.aliases
    if body.notification_categories is not None:
        _require_admin_for_categories(body.notification_categories, current_user)
        updates["notification_categories"] = body.notification_categories
    # Nicknames are optional (somebody without one typed something just to get past the step). Sending none keeps
    # what an admin already typed in, rather than wiping it.
    if not any(a.strip() for a in body.aliases or []):
        updates.pop("aliases", None)

    try:
        supabase.table(Tables.PROFILES).update(updates).eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to complete onboarding for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.get(UserRoutes.ME, response_model=User)
def get_me(current_user: str = Depends(get_current_user)) -> User:
    """Return the full profile for the currently authenticated user."""
    try:
        response = supabase.table(Tables.PROFILES).select("*").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to fetch profile for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profiel niet gevonden.")
    user = response.data[0]
    user.pop("passcode", None)
    return user


@router.post(UserRoutes.LINK_DISCORD, response_model=User)
def link_discord(current_user: str = Depends(get_current_user)) -> User:
    """Attach a Discord identity to the current (Google-signed-in) profile.

    The frontend calls supabase.auth.linkIdentity({provider: "discord"}) first,
    which sends the browser through Discord's OAuth flow and, on success,
    attaches that identity to the *same* Supabase auth user — no new login,
    no new profile. This endpoint then syncs it onto the profile row.

    Deliberately doesn't trust anything about the Discord identity from the
    client — it re-fetches the user's real identities from Supabase's admin
    API (the backend already holds the service-role key for this) so there's
    no way to claim a discord_id you don't actually control.
    """
    try:
        resp = supabase.table(Tables.PROFILES).select("id, discord_id, avatar_url").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Link Discord: failed to fetch profile for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profiel niet gevonden.")
    profile = resp.data[0]

    if profile.get("discord_id"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Er is al een Discord-account gekoppeld.")

    try:
        auth_user = supabase.auth.admin.get_user_by_id(profile["id"]).user
    except Exception as e:
        logger.error("Link Discord: failed to fetch auth identities for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    discord_identity = next((i for i in (auth_user.identities or []) if i.provider == "discord"), None)
    if not discord_identity:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Geen Discord-account gevonden. Probeer het opnieuw te koppelen.",
        )

    data = discord_identity.identity_data or {}
    discord_id = data.get("provider_id") or discord_identity.id
    discord_username = _strip_discriminator(data.get("preferred_username") or data.get("full_name") or data.get("name"))
    discord_avatar = data.get("avatar_url") or data.get("picture")

    try:
        clash = supabase.table(Tables.PROFILES).select("name").eq("discord_id", discord_id).execute()
    except Exception as e:
        logger.error("Link Discord: uniqueness check failed for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if clash.data and clash.data[0]["name"] != current_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dit Discord-account is al aan een ander profiel gekoppeld.",
        )

    update: dict = {"discord_id": discord_id}
    if discord_username:
        update["discord_username"] = discord_username
    if discord_avatar and not profile.get("avatar_url"):
        update["avatar_url"] = discord_avatar  # don't override a custom avatar they already set

    try:
        updated = supabase.table(Tables.PROFILES).update(update).eq("name", current_user).execute()
    except Exception as e:
        logger.error("Link Discord: failed to update profile for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    logger.info("Auth: linked Discord account %s to profile %s", discord_id, current_user)
    return updated.data[0]


@router.delete(UserRoutes.DISCORD, status_code=status.HTTP_204_NO_CONTENT)
def unlink_discord(current_user: str = Depends(get_current_user)) -> None:
    """Forget the linked Discord account on the profile, after the app has unlinked that identity from the login.

    The unlinking itself is done by the browser (`supabase.auth.unlinkIdentity`), which Supabase only allows
    while another way to sign in is left, so a member cannot lock themselves out. This route then clears what
    the profile kept of it (no more DMs from the bot) and refuses while the identity is still there, so it
    cannot be used to make the profile and the login disagree.
    """
    try:
        resp = supabase.table(Tables.PROFILES).select("id, discord_id").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Unlink Discord: failed to fetch profile for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profiel niet gevonden.")
    profile = resp.data[0]
    if not profile.get("discord_id"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Er is geen Discord-account gekoppeld.")

    try:
        identities = supabase.auth.admin.get_user_by_id(profile["id"]).user.identities or []
    except Exception as e:
        logger.error("Unlink Discord: failed to fetch auth identities for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if any(i.provider == "discord" for i in identities):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Discord is nog gekoppeld aan je login. Ontkoppel het via Instellingen en probeer het opnieuw.",
        )

    try:
        supabase.table(Tables.PROFILES).update({"discord_id": None, "discord_username": None}).eq("id", profile["id"]).execute()
    except Exception as e:
        logger.error("Unlink Discord: failed to update profile for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    logger.info("Auth: unlinked Discord account %s from profile %s", profile["discord_id"], current_user)


# Kept in memory per process, like the feedback limit: a request is one message, not something to repeat.
_DELETION_REQUEST_MAX_PER_DAY = 2
_deletion_requested: dict[str, list[float]] = {}


@router.post(UserRoutes.DELETION_REQUEST, status_code=status.HTTP_204_NO_CONTENT)
def request_account_deletion(
    background_tasks: BackgroundTasks,
    current_user: str = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    """A member asks for their account and data to be deleted. The app does not delete it itself (people are
    stored by name in many places, so an admin does it, see the merge and delete tools), but the request is
    saved where the admins read feedback and every active admin is told, whatever notifications they chose."""
    now = time.monotonic()
    recent = [t for t in _deletion_requested.get(current_user, []) if now - t < 86_400]
    if len(recent) >= _DELETION_REQUEST_MAX_PER_DAY:
        _deletion_requested[current_user] = recent
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Je verzoek is al verstuurd. Een beheerder neemt contact op.")
    try:
        supabase.table(Tables.FEEDBACK).insert({
            "kind": "other",
            "message": "Verzoek: verwijder mijn account en mijn gegevens.",
            "user_name": current_user,
        }).execute()
    except Exception as e:
        logger.error("Failed to save the deletion request of %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    recent.append(now)
    _deletion_requested[current_user] = recent

    base = (settings.app_url or "").rstrip("/")
    background_tasks.add_task(
        notification_service.broadcast_category_dm,
        settings.discord_bot_token,
        notification_service.NotificationCategory.ACCOUNT_DELETION,
        M.DM_DELETION_REQUEST.format(name=escape_markdown(current_user), link_line=f"\n{base}/admin/users" if base else ""),
        url="/admin/users",
        admins_always=True,
    )


@router.get(UserRoutes.EXPORT)
def export_my_data(current_user: str = Depends(get_current_user)) -> Response:
    """Everything the app has stored about the signed-in member, as one JSON file to download."""
    try:
        resp = supabase.table(Tables.PROFILES).select("*").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Export: failed to fetch profile for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profiel niet gevonden.")
    profile = resp.data[0]
    aliases = [a for a in (profile.get("aliases") or []) if a]
    taken = {a.casefold() for a in _names_claimed_by_others(aliases, current_user)}
    names = [profile["name"], *[a for a in aliases if a.casefold() not in taken]]

    data = member_export.build_export(profile, names)
    body = json.dumps(data, ensure_ascii=False, indent=2, default=str)
    return Response(
        content=body,
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="ankerd-con-mijn-gegevens.json"'},
    )


@router.get(UserRoutes.DETAIL, response_model=User)
def get_user(identifier: str, _: str = Depends(get_current_user)) -> User:
    """Fetch a single user by either their secure UUID or their readable name."""
    try:
        uuid.UUID(identifier)
        is_uuid = True
    except ValueError:
        is_uuid = False

    try:
        if is_uuid:
            response = supabase.table(Tables.PROFILES).select("*").eq("id", identifier).execute()
        else:
            response = supabase.table(Tables.PROFILES).select("*").eq("name", identifier).execute()
    except Exception as e:
        logger.error("Failed to fetch user %s: %s", identifier, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")

    user = response.data[0]
    user.pop("passcode", None)
    return user


def _store_banner(current_user: str, position: str | None, content: bytes) -> dict:
    content, content_type, ext = clean_image(content, {"JPEG", "PNG", "WEBP", "GIF"})

    try:
        user_row = supabase.table(Tables.PROFILES).select("id, banner_url").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to fetch profile for banner upload (%s): %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not user_row.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")

    user_id = user_row.data[0]["id"]
    old_url: str | None = user_row.data[0].get("banner_url")

    # A new name per upload, so browsers and the CDN never show a cached old one.
    key = f"banners/{user_id}/{uuid.uuid4().hex}.{ext}"
    try:
        url = minio_client.upload_bytes(key, content, content_type)
    except RuntimeError as e:
        logger.error("Banner upload failed (MinIO not configured): %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
    except Exception as e:
        logger.error("MinIO banner upload failed for user %s: %s", current_user, e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Uploaden mislukt. Probeer het opnieuw.",
        )

    try:
        supabase.table(Tables.PROFILES).update({
            "banner_url": url,
            "banner_position": position or None,
        }).eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to save banner URL for user %s: %s", current_user, e)
        try:
            minio_client.delete_object(key)
        except Exception as cleanup:
            logger.warning("Could not remove the unsaved upload %s: %s", key, cleanup)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    # Only now that the new banner is saved: remove the one it replaces.
    _remove_banner_file(old_url)
    return {"url": url}


def _store_avatar(current_user: str, content: bytes) -> dict:
    content, content_type, ext = clean_image(content, {"JPEG", "PNG", "WEBP", "GIF"})
    # clean_image only checks a GIF (re-encoding would drop its frames), so this
    # is the one place its size is actually capped down to the "kleine" (small)
    # gifs Instellingen advertises — the general AVATAR_MAX_BYTES read at the
    # upload boundary is too generous for something nothing else shrinks.
    if content_type == "image/gif" and len(content) > AVATAR_GIF_MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Gif te groot. Maximaal {AVATAR_GIF_MAX_BYTES // (1024 * 1024)} MB voor een profielfoto-gif.",
        )

    try:
        user_row = supabase.table(Tables.PROFILES).select("id, avatar_url, avatar_custom").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to fetch profile for avatar upload (%s): %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not user_row.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")

    user_id = user_row.data[0]["id"]
    old_url: str | None = user_row.data[0].get("avatar_url")
    old_was_custom = bool(user_row.data[0].get("avatar_custom"))

    key = f"avatars/{user_id}/{uuid.uuid4().hex}.{ext}"
    try:
        url = minio_client.upload_bytes(key, content, content_type)
    except RuntimeError as e:
        logger.error("Avatar upload failed (MinIO not configured): %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
    except Exception as e:
        logger.error("MinIO avatar upload failed for user %s: %s", current_user, e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Uploaden mislukt. Probeer het opnieuw.",
        )

    try:
        # avatar_custom stops the periodic Discord/Google resync
        # (app/dependencies.py, _finalize_returning_user) from quietly
        # overwriting this with their provider picture again later.
        supabase.table(Tables.PROFILES).update({
            "avatar_url": url,
            "avatar_custom": True,
            "avatar_synced_at": datetime.now(UTC).isoformat(),
        }).eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to save avatar URL for user %s: %s", current_user, e)
        try:
            minio_client.delete_object(key)
        except Exception as cleanup:
            logger.warning("Could not remove the unsaved upload %s: %s", key, cleanup)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    # Only now that the new avatar is saved: remove the one it replaces, but
    # only if that was itself a custom upload (_remove_banner_file no-ops on
    # a Discord/Google URL regardless, this just skips the attempt).
    if old_was_custom:
        _remove_banner_file(old_url)
    return {"url": url}


@router.post(UserRoutes.AVATAR, response_model=dict)
async def upload_avatar(file: UploadFile = File(...), current_user: str = Depends(get_current_user)) -> dict:
    """Upload a custom profile picture for the current user to MinIO,
    replacing their Discord/Google one. JPG, PNG, WebP, or a small GIF."""
    if file.content_type not in AVATAR_ALLOWED_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Bestandstype niet toegestaan. Gebruik JPG, PNG, WebP of GIF.",
        )

    content = await read_capped(file, AVATAR_MAX_BYTES)
    return await run_in_threadpool(_store_avatar, current_user, content)


@router.delete(UserRoutes.AVATAR, status_code=status.HTTP_204_NO_CONTENT)
def delete_avatar(background_tasks: BackgroundTasks, current_user: str = Depends(get_current_user)) -> None:
    """Remove a custom avatar, reverting to the Discord/Google picture. Google's
    comes from their login on the next request; Discord's is asked for now,
    because the one from the login may be gone by then."""
    try:
        user_row = supabase.table(Tables.PROFILES).select("avatar_url, avatar_custom").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to fetch profile for avatar delete (%s): %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not user_row.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")

    row = user_row.data[0]
    if not row.get("avatar_custom"):
        return  # nothing custom to remove

    try:
        supabase.table(Tables.PROFILES).update({
            "avatar_url": None, "avatar_custom": False, "avatar_synced_at": None,
        }).eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to clear avatar for user %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    _remove_banner_file(row.get("avatar_url"))
    background_tasks.add_task(avatar_refresh.refresh_discord_avatar_of, current_user)


@router.post(UserRoutes.BANNER, response_model=dict)
async def upload_banner(
    file: UploadFile = File(...),
    position: str | None = Form(None),
    current_user: str = Depends(get_current_user),
) -> dict:
    """Upload a banner image/GIF for the current user to MinIO."""
    if file.content_type not in BANNER_ALLOWED_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Bestandstype niet toegestaan. Gebruik JPG, PNG, GIF of WebP.",
        )

    content = await read_capped(file, BANNER_MAX_BYTES)
    return await run_in_threadpool(_store_banner, current_user, position, content)


@router.delete(UserRoutes.BANNER, status_code=status.HTTP_204_NO_CONTENT)
def delete_banner(current_user: str = Depends(get_current_user)) -> None:
    """Remove the current user's banner image."""
    try:
        user_row = supabase.table(Tables.PROFILES).select("id, banner_url").eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to fetch profile for banner delete (%s): %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not user_row.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")

    old_url: str | None = user_row.data[0].get("banner_url")
    _remove_banner_file(old_url)

    try:
        supabase.table(Tables.PROFILES).update({"banner_url": None, "banner_position": None}).eq("name", current_user).execute()
    except Exception as e:
        logger.error("Failed to clear banner URL for user %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
