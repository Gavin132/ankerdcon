from datetime import datetime, UTC

import re
import time
import uuid

from fastapi.concurrency import run_in_threadpool

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
import jwt

from app.config import Settings, get_settings
from app.constants import Tables
from app.core import impersonation, minio_client
from app.core.atomic import update_list
from app.core.logging import get_logger
from app.core.meal_categories import default_category_id, list_meals_with_category, require_category
from app.core.thumbnails import derivative_keys_by_name, derivative_urls, is_derivative
from app.core.uploads import clean_image, read_capped, shrink_image, sniff_video
from app.core.zip_stream import stream_zip
from app.dependencies import _unique_profile_name, forget_viewer, get_admin_user
from app.models.expense import AssignItemRequest
from app.models.meal_category import CreateMealCategoryRequest, MealCategory, UpdateMealCategoryRequest
from app.models.admin import (
    CdnListing,
    CdnObject,
    AdminCreateEventRequest,
    AdminCreateMealRequest,
    AdminCreateUserRequest,
    AdminSetShareStatusRequest,
    AdminUpdateEventRequest,
    AdminUpdateExpenseRequest,
    AdminUpdateMealRequest,
    AdminUpdateRideRequest,
    AdminUpdateUserRequest,
    BulkDeleteEventsRequest,
    BulkDeleteUsersRequest,
    BulkDeactivateUsersRequest,
    BulkDeleteRidesRequest,
    BulkDeleteMealsRequest,
    BulkDeleteEventGroupsRequest,
    BulkRsvpRequest,
    MergeUserRequest,
    MergeUserResult,
    PlanPin,
    SetPlanPinRequest,
    BulkSetEventGroupRequest,
    CreateEventDayRequest,
    UpdateEventDayRequest,
    EventGroup,
    CreateEventGroupRequest,
    UpdateEventGroupRequest,
)
from app.models.announcement import Announcement, CreateAnnouncementRequest, UpdateAnnouncementRequest
from app.models.whitelist import WhitelistEntry, CreateWhitelistEntryRequest
from app.models.feedback import Feedback, UpdateFeedbackRequest
from app.models.changelog import ChangelogEntry, CreateChangelogEntryRequest, UpdateChangelogEntryRequest
from app.models.badge import Badge, BadgeOrderItem, CreateBadgeRequest, UpdateBadgeRequest
from app.models.calendar import Event, EventDay, HotelRoom
from app.routers.calendar import _hotel_group_key
from app.routers.expenses import assign_receipt_item, expense_in_open_settlement, share_in_open_settlement
from app.routers.rides import _notify_ride_created
from app.routers.settlements import confirm_settlement_of_share
from app.services.geocoding_service import resolve_location
from app.models.meal import Meal
from app.models.rides import CreateRideRequest, Ride
from app.models.user import User
from app.routes import AdminRoutes
import app.services.discord_service as discord_service
from app.services import discord_bot, notification_service, profile_merge
from app import messages as M
from app.core.database import supabase

logger = get_logger(__name__)
router = APIRouter(prefix=AdminRoutes.PREFIX, tags=["admin"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."

# Upload kind -> folder in the MinIO bucket
_IMAGE_FOLDERS = {"event-cover": "event-covers", "badge": "badges"}
_IMAGE_MAX_BYTES = 10 * 1024 * 1024  # 10 MB
_VIDEO_MAX_BYTES = 80 * 1024 * 1024  # 80 MB (the request limit for this route is 90)


def _build_updates(body, nullable_fields: set[str] | None = None) -> dict:
    """Build a partial-update dict.

    Fields set to ``None`` are normally excluded so they don't accidentally
    overwrite existing data.  Pass field names in *nullable_fields* to allow
    those fields to be explicitly cleared (set to NULL) when the caller
    includes them in the request body.
    """
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    for field in (nullable_fields or set()):
        if field in body.model_fields_set:
            updates[field] = getattr(body, field)
    return updates


async def _resolve_update_coords(table: str, row_id: str, updates: dict, text_field: str, maps_field: str) -> None:
    """Re-resolves `{text_field}_lat`/`_lng` into `updates` when either the
    location text or its Maps-link override changed — using the new value
    for whichever one did, and the row's current value (one more read) for
    whichever one didn't, since combining a *new* location with a *stale*
    maps_url (or the reverse) would resolve the wrong spot, or wrongly null
    out an otherwise-still-valid pin. Leaves `updates` untouched when
    neither field is in it.
    """
    if text_field not in updates and maps_field not in updates:
        return
    text = updates.get(text_field)
    maps_url = updates.get(maps_field)
    if text_field not in updates or maps_field not in updates:
        try:
            rows = (await run_in_threadpool(lambda: supabase.table(table).select(f"{text_field}, {maps_field}").eq("id", row_id).execute())).data
        except Exception as e:
            logger.error("Failed to fetch current %s/%s for %s %s: %s", text_field, maps_field, table, row_id, e)
            rows = []
        current = rows[0] if rows else {}
        if text_field not in updates:
            text = current.get(text_field)
        if maps_field not in updates:
            maps_url = current.get(maps_field)
    coords = await resolve_location(text, maps_url)
    updates[f"{text_field}_lat"], updates[f"{text_field}_lng"] = coords if coords else (None, None)


# ── Stats ──────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.STATS)
def get_stats(_: str = Depends(get_admin_user)) -> dict:
    try:
        users  = supabase.table(Tables.PROFILES).select("id").execute()
        rides  = supabase.table(Tables.RIDES).select("id").execute()
        meals  = supabase.table(Tables.MEALS).select("id").execute()
        events = supabase.table(Tables.EVENTS).select("id").execute()
    except Exception as e:
        logger.error("Failed to fetch admin stats: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return {
        "users":  len(users.data),
        "rides":  len(rides.data),
        "meals":  len(meals.data),
        "events": len(events.data),
    }


# ── Users ──────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.USERS, response_model=list[User])
def admin_list_users(_: str = Depends(get_admin_user)) -> list[User]:
    try:
        resp = supabase.table(Tables.PROFILES).select("*").order("name").execute()
    except Exception as e:
        logger.error("Failed to list users: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    users = []
    for user in resp.data:
        user.pop("passcode", None)
        user["is_placeholder"] = profile_merge.is_placeholder(user)
        users.append(user)
    return users


def _reject_taken_aliases(aliases: list[str]) -> None:
    """A new member may not be given a name somebody else goes by: their sign-ups are stored under it."""
    try:
        rows = supabase.table(Tables.PROFILES).select("name, aliases").execute().data or []
    except Exception as e:
        logger.error("Failed to check aliases against other profiles: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    taken = {n.casefold() for r in rows for n in [r["name"], *(r.get("aliases") or [])] if n}
    claimed = [a for a in aliases if a.casefold() in taken]
    if claimed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Deze naam hoort al bij een ander account: {', '.join(claimed)}.",
        )


@router.post(AdminRoutes.USERS, response_model=User, status_code=status.HTTP_201_CREATED)
def admin_create_user(body: AdminCreateUserRequest, _: str = Depends(get_admin_user)) -> User:
    """Create a stub profile to allowlist a new user before they log in with Discord."""
    if _unique_profile_name(body.name) != body.name:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Deze naam is al in gebruik (of was de naam van iemand anders).",
        )
    data: dict = {"name": body.name, "is_admin": body.is_admin, "is_active": True, "is_first_login": True}
    if body.is_viewer:
        data["is_viewer"] = True
    if body.discord_id:
        data["discord_id"] = body.discord_id
    aliases = list(dict.fromkeys(a.strip() for a in body.aliases or [] if a.strip()))[:10]
    if aliases:
        _reject_taken_aliases(aliases)
        data["aliases"] = aliases
    try:
        resp = supabase.table(Tables.PROFILES).insert(data).execute()
    except Exception as e:
        logger.error("Failed to create user %s: %s", body.name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Kon gebruiker niet aanmaken.")
    return resp.data[0]


@router.post(AdminRoutes.USER_MERGE, response_model=MergeUserResult)
def admin_merge_user(source_id: str, body: MergeUserRequest, admin: str = Depends(get_admin_user)) -> MergeUserResult:
    """Folds a placeholder profile into the real member it was made for: everything the placeholder was
    on (rides, meals, trip days, expenses, ...) goes to the member, the placeholder's name becomes one of
    the member's aliases and the placeholder is deleted. `dry_run` (the default) only says what would
    move. See app/services/profile_merge.py for what is touched and in which order."""
    if source_id == body.target_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Je kunt een profiel niet met zichzelf samenvoegen. Kies een ander lid.",
        )
    try:
        rows = supabase.table(Tables.PROFILES).select("*").in_("id", [source_id, body.target_id]).execute().data or []
    except Exception as e:
        logger.error("Failed to fetch profiles %s and %s for a merge: %s", source_id, body.target_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    by_id = {r["id"]: r for r in rows}
    source, target = by_id.get(source_id), by_id.get(body.target_id)
    if not source or not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden. Ververs de pagina en probeer het opnieuw.")
    if not profile_merge.is_placeholder(source):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{source['name']} is al ingelogd en is geen placeholder. Je kunt alleen een placeholder samenvoegen: kies een ander profiel.",
        )
    if profile_merge.is_placeholder(target):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{target['name']} is zelf een placeholder en heeft nog niet ingelogd. Kies een lid dat al is ingelogd.",
        )
    if target.get("is_active") is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{target['name']} is gedeactiveerd. Activeer het lid eerst, of kies een ander lid.",
        )

    plan = profile_merge.plan_merge(source, target)
    if not body.dry_run:
        # The server log is the audit trail for admin actions (see also impersonation and CDN deletes).
        logger.warning(
            "Merge: admin %s merges placeholder %s (%s) into %s (%s): %s, dropped %s",
            admin, source["name"], source["id"], target["name"], target["id"], plan.counts, plan.dropped,
        )
        profile_merge.execute(plan)
        forget_viewer(source["name"])
    return MergeUserResult(dry_run=body.dry_run, **plan.summary())


@router.post(AdminRoutes.IMPERSONATE)
def admin_impersonate_user(
    user_id: str,
    admin: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Mints a short-lived session token for another profile, so an admin can
    browse and act in the app as that user. Mainly for guest ("dummy")
    profiles that have no Discord account and can't log in themselves, but
    works for any profile."""
    key = impersonation.signing_key(settings)
    if not key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Inloggen als gebruiker is niet geconfigureerd op deze server.",
        )
    try:
        resp = (
            supabase.table(Tables.PROFILES)
            .select("id, name, discord_id, discord_username, avatar_url, email, is_active, is_admin")
            .eq("id", user_id)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to fetch profile %s for impersonation: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")

    profile = resp.data[0]
    if profile.get("is_active") is False:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Deze gebruiker is gedeactiveerd.")
    # Acting as another admin would let one admin use (and hide behind)
    # another's account, so impersonation stops at regular members.
    if profile.get("is_admin") and profile["name"] != admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Je kunt niet inloggen als een andere admin.")
    logger.warning("Impersonation: admin %s signed in as %s (%s)", admin, profile["name"], profile["id"])

    # get_current_user resolves this token by `sub` alone (profiles.id), so it
    # works for guest profiles without any linked login too. The metadata only
    # mirrors a real token's shape; nothing on the backend reads it.
    is_discord = bool(profile.get("discord_id")) or not profile.get("email")
    now = int(datetime.now(UTC).timestamp())
    payload: dict = {
        "iss": impersonation.ISSUER,
        "sub": profile["id"],
        "aud": "authenticated",
        "role": "authenticated",
        "iat": now,
        "exp": now + 2 * 60 * 60,  # 2 hours
        "app_metadata": {
            "provider": "discord" if is_discord else "google",
            "providers": ["discord" if is_discord else "google"],
        },
        "user_metadata": {
            "full_name": profile["name"],
            "name": profile["name"],
            "preferred_username": profile.get("discord_username") or profile["name"],
            "provider_id": profile.get("discord_id"),
            "avatar_url": profile.get("avatar_url"),
        },
    }
    if profile.get("email"):
        payload["email"] = profile["email"]
    token = jwt.encode(payload, key, algorithm="HS256")
    return {"access_token": token, "name": profile["name"]}


def _remove_user_from_all_events(name: str, aliases: list[str] | None = None) -> None:
    """Take a member off everything they were signed up for: ride passengers, activities, trip days, hotel
    rooms and the cars of restaurant rides (a car they drove goes, with the people in it). Their former
    names go too, so nobody is left on a list as a ghost. Each list is changed with `update_list`, so a
    sign-up that happens at the same moment is kept."""
    names = {n for n in [name, *(aliases or [])] if n}
    if not names:
        return

    def drop(current: list, _row: dict) -> list | None:
        kept = [m for m in current if m not in names]
        return kept if len(kept) != len(current) else None

    def drop_from_cars(cars: list, _row: dict) -> list | None:
        kept = [
            {**car, "passengers": [p for p in car.get("passengers") or [] if p not in names]}
            for car in cars if car.get("name") not in names
        ]
        return kept if kept != cars else None

    for table, field, change, jsonb in [
        (Tables.RIDES, "passengers", drop, False),
        (Tables.RIDES, "restaurant_drivers", drop_from_cars, True),
        (Tables.MEALS, "participants", drop, False),
        (Tables.EVENT_DAYS, "participants", drop, False),
        (Tables.HOTEL_ROOMS, "occupants", drop, False),
    ]:
        try:
            rows = supabase.table(table).select(f"id, {field}").execute().data or []
        except Exception as e:
            logger.error("Cleanup %s.%s failed for %r: %s", table, field, name, e)
            continue
        for row in rows:
            if not row.get(field):
                continue
            try:
                update_list(table, row["id"], field, change, jsonb=jsonb)
            except Exception as e:  # one stuck row must not leave the rest of the member's sign-ups behind
                logger.error("Cleanup %s.%s of %s failed for %r: %s", table, field, row["id"], name, e)


def _after_deactivation(row: dict, settings: Settings) -> None:
    """What deactivating a member also does, however it was done (one by one or in bulk): they come off every
    list they were on, and they get a Discord message when they allow one."""
    if row.get("name"):
        _remove_user_from_all_events(row["name"], row.get("aliases"))
    if row.get("allow_dm", True) and row.get("discord_id"):
        try:
            discord_bot.send_deactivated_dm(settings.discord_bot_token, row["discord_id"])
        except Exception as e:
            logger.warning("Failed to send deactivation DM to %s: %s", row.get("discord_id"), e)


def _revoke_whitelist(row: dict) -> None:
    """Deleting someone must also take away their way back in: without this,
    their next login passes the whitelist and gets a brand-new profile."""
    for column in ("discord_id", "email"):
        value = row.get(column)
        if not value:
            continue
        try:
            supabase.table(Tables.WHITELIST).delete().eq(column, value.lower() if column == "email" else value).execute()
        except Exception as e:
            logger.error("Failed to remove %s from the whitelist for %s: %s", column, row.get("name"), e)


def _check_new_discord_id(row: dict, user_id: str, discord_id: str | None) -> None:
    """The Discord ID decides whose login a profile is, so it is only typed in while nobody has logged in to it,
    and never one that already belongs to another profile."""
    if not profile_merge.is_placeholder(row):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{row['name']} is al ingelogd, dus het Discord ID ligt vast.",
        )
    if not discord_id:
        return
    try:
        others = supabase.table(Tables.PROFILES).select("id, name").eq("discord_id", discord_id).execute().data or []
    except Exception as e:
        logger.error("Failed to look up Discord ID for user %s: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    other = next((o for o in others if o["id"] != user_id), None)
    if other:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Dit Discord ID hoort al bij {other['name']}. Voeg de profielen samen of haal het daar eerst weg.",
        )


@router.put(AdminRoutes.USER_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_user(
    user_id: str,
    body: AdminUpdateUserRequest,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        return

    try:
        current = (
            supabase.table(Tables.PROFILES)
            .select("name, discord_id, discord_username, email, avatar_url, is_active, allow_dm, aliases")
            .eq("id", user_id)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to fetch user %s for update: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not current.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    row = current.data[0]

    if "discord_id" in updates:
        updates["discord_id"] = updates["discord_id"] or None
        if updates["discord_id"] != row.get("discord_id"):
            _check_new_discord_id(row, user_id, updates["discord_id"])

    try:
        resp = supabase.table(Tables.PROFILES).update(updates).eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to update user %s: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    # The member's own requests should feel the change at once, not after the short memory of the check.
    forget_viewer(row["name"])

    # Deactivation: send DM + remove from all events
    if body.is_active is False and row.get("is_active") is not False:
        _after_deactivation(row, settings)


@router.delete(AdminRoutes.USER_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_user(
    user_id: str,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    try:
        current = supabase.table(Tables.PROFILES).select("name, discord_id, email, allow_dm, aliases").eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to fetch user %s for deletion: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not current.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    row = current.data[0]

    if row.get("name"):
        _remove_user_from_all_events(row["name"], row.get("aliases"))

    try:
        supabase.table(Tables.PROFILES).delete().eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to delete user %s: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    _revoke_whitelist(row)

    if row.get("allow_dm", True) and row.get("discord_id"):
        try:
            discord_bot.send_removed_dm(settings.discord_bot_token, row["discord_id"])
        except Exception as e:
            logger.warning("Failed to send removal DM to %s: %s", row.get("discord_id"), e)


@router.post(AdminRoutes.USERS_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_users(
    body: BulkDeleteUsersRequest,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    for user_id in body.user_ids:
        try:
            current = supabase.table(Tables.PROFILES).select("name, discord_id, email, allow_dm, aliases").eq("id", user_id).execute()
        except Exception as e:
            logger.error("Failed to fetch user %s during bulk delete: %s", user_id, e)
            continue
        if not current.data:
            continue
        row = current.data[0]
        if row.get("name"):
            _remove_user_from_all_events(row["name"], row.get("aliases"))
        try:
            supabase.table(Tables.PROFILES).delete().eq("id", user_id).execute()
        except Exception as e:
            logger.error("Failed to delete user %s during bulk delete: %s", user_id, e)
            continue
        _revoke_whitelist(row)
        if row.get("allow_dm", True) and row.get("discord_id"):
            try:
                discord_bot.send_removed_dm(settings.discord_bot_token, row["discord_id"])
            except Exception as e:
                logger.warning("Failed to send removal DM to %s: %s", row.get("discord_id"), e)


@router.post(AdminRoutes.USERS_BULK_DEACTIVATE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_deactivate_users(
    body: BulkDeactivateUsersRequest,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    """The same as deactivating each member in their edit sheet: no more login, off every list, a message on Discord."""
    for user_id in body.user_ids:
        try:
            current = supabase.table(Tables.PROFILES).select("name, discord_id, is_active, allow_dm, aliases").eq("id", user_id).execute()
            if not current.data:
                continue
            row = current.data[0]
            supabase.table(Tables.PROFILES).update({"is_active": False}).eq("id", user_id).execute()
        except Exception as e:
            logger.error("Failed to deactivate user %s: %s", user_id, e)
            continue
        forget_viewer(row["name"])
        if row.get("is_active") is not False:
            _after_deactivation(row, settings)


# ── Whitelist ──────────────────────────────────────────────────────────────────
# Who's allowed to create a profile on first login — by discord_id (Discord
# login) or by email (Google login). Checked in get_current_user before a new
# profile is auto-created; doesn't affect anyone who already has one.

@router.get(AdminRoutes.WHITELIST, response_model=list[WhitelistEntry])
def admin_list_whitelist(_: str = Depends(get_admin_user)) -> list[WhitelistEntry]:
    try:
        return (
            supabase.table(Tables.WHITELIST)
            .select("*")
            .order("created_at", desc=True)
            .execute()
            .data
        )
    except Exception as e:
        logger.error("Failed to list whitelist: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.WHITELIST, response_model=WhitelistEntry, status_code=status.HTTP_201_CREATED)
def admin_create_whitelist_entry(body: CreateWhitelistEntryRequest, _: str = Depends(get_admin_user)) -> WhitelistEntry:
    try:
        resp = (
            supabase.table(Tables.WHITELIST)
            .insert({"discord_id": body.discord_id, "email": body.email, **({"viewer": True} if body.viewer else {})})
            .execute()
        )
        return resp.data[0]
    except Exception as e:
        msg = str(e)
        if "duplicate key" in msg or "already exists" in msg:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Deze persoon staat al op de lijst.")
        logger.error("Failed to create whitelist entry: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.delete(AdminRoutes.WHITELIST_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_whitelist_entry(entry_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.WHITELIST).delete().eq("id", entry_id).execute()
    except Exception as e:
        logger.error("Failed to delete whitelist entry %s: %s", entry_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Planning (where the admins put each car on the map) ───────────────────────

@router.get(AdminRoutes.PLAN_PINS, response_model=list[PlanPin])
def admin_list_plan_pins(_: str = Depends(get_admin_user)) -> list[PlanPin]:
    try:
        return supabase.table(Tables.RIDE_PLAN_PINS).select("ride_id, lat, lng").execute().data or []
    except Exception as e:
        logger.error("Failed to list planning pins: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.PLAN_PIN, response_model=PlanPin)
def admin_set_plan_pin(ride_id: str, body: SetPlanPinRequest, _: str = Depends(get_admin_user)) -> PlanPin:
    try:
        if not supabase.table(Tables.RIDES).select("id").eq("id", ride_id).execute().data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rit niet gevonden.")
        row = {"ride_id": ride_id, "lat": body.lat, "lng": body.lng, "updated_at": "now()"}
        supabase.table(Tables.RIDE_PLAN_PINS).upsert(row, on_conflict="ride_id").execute()
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to set the planning pin of ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return PlanPin(ride_id=ride_id, lat=body.lat, lng=body.lng)


@router.delete(AdminRoutes.PLAN_PIN, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_plan_pin(ride_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.RIDE_PLAN_PINS).delete().eq("ride_id", ride_id).execute()
    except Exception as e:
        logger.error("Failed to remove the planning pin of ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Rides ──────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.RIDES, response_model=list[Ride])
def admin_list_rides(_: str = Depends(get_admin_user)) -> list[Ride]:
    try:
        return supabase.table(Tables.RIDES).select("*").order("departure_time").execute().data
    except Exception as e:
        logger.error("Failed to list rides: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.RIDES, response_model=Ride, status_code=status.HTTP_201_CREATED)
def admin_create_ride(
    body: CreateRideRequest,
    background_tasks: BackgroundTasks,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> Ride:
    new_ride = body.model_dump()
    new_ride["passengers"] = [body.driver] if body.vehicle_type == "Car" else []
    new_ride["restaurant_drivers"] = []
    try:
        resp = supabase.table(Tables.RIDES).insert(new_ride).execute()
    except Exception as e:
        logger.error("Failed to create ride: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    background_tasks.add_task(_notify_ride_created, settings, body, body.driver, resp.data[0]["id"])
    return resp.data[0]


@router.put(AdminRoutes.RIDE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_ride(
    ride_id: str,
    body: AdminUpdateRideRequest,
    _: str = Depends(get_admin_user),
) -> None:
    updates = _build_updates(body, nullable_fields={"linked_event_id"})
    if not updates:
        return
    # A time an admin picks for a car without one makes it known (23:59 is the stand-in it had).
    if "departure_time" in updates and not str(updates["departure_time"]).endswith("23:59"):
        try:
            current = supabase.table(Tables.RIDES).select("*").eq("id", ride_id).execute().data
        except Exception as e:
            logger.error("Failed to read ride %s: %s", ride_id, e)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
        if current and current[0].get("time_known") is False:
            updates["time_known"] = True
    try:
        resp = supabase.table(Tables.RIDES).update(updates).eq("id", ride_id).execute()
    except Exception as e:
        logger.error("Failed to update ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rit niet gevonden.")


@router.delete(AdminRoutes.RIDE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_ride(ride_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.RIDES).delete().eq("id", ride_id).execute()
    except Exception as e:
        logger.error("Failed to delete ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.RIDES_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_rides(body: BulkDeleteRidesRequest, _: str = Depends(get_admin_user)) -> None:
    for ride_id in body.ride_ids:
        try:
            supabase.table(Tables.RIDES).delete().eq("id", ride_id).execute()
        except Exception as e:
            logger.error("Failed to delete ride %s during bulk delete: %s", ride_id, e)


@router.delete(AdminRoutes.RIDE_PASSENGER, status_code=status.HTTP_204_NO_CONTENT)
def admin_remove_passenger(ride_id: str, passenger: str, _: str = Depends(get_admin_user)) -> None:
    try:
        resp = supabase.table(Tables.RIDES).select("passengers").eq("id", ride_id).execute()
    except Exception as e:
        logger.error("Failed to fetch ride %s for passenger removal: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rit niet gevonden.")
    passengers = [p for p in (resp.data[0].get("passengers") or []) if p != passenger]
    try:
        supabase.table(Tables.RIDES).update({"passengers": passengers}).eq("id", ride_id).execute()
    except Exception as e:
        logger.error("Failed to update passengers for ride %s: %s", ride_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Meals ──────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.MEALS, response_model=list[Meal])
def admin_list_meals(_: str = Depends(get_admin_user)) -> list[Meal]:
    try:
        return list_meals_with_category()
    except Exception as e:
        logger.error("Failed to list meals: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.MEALS, response_model=Meal, status_code=status.HTTP_201_CREATED)
async def admin_create_meal(body: AdminCreateMealRequest, _: str = Depends(get_admin_user)) -> Meal:
    meal_data = body.model_dump()
    meal_data["participants"] = []
    if meal_data.get("category_id"):
        await run_in_threadpool(require_category, meal_data["category_id"])
    else:
        default_id = await run_in_threadpool(default_category_id)
        if default_id:
            meal_data["category_id"] = default_id
        else:
            meal_data.pop("category_id", None)
    coords = await resolve_location(meal_data.get("location"), meal_data.get("maps_url"))
    if coords:
        meal_data["location_lat"], meal_data["location_lng"] = coords
    try:
        resp = await run_in_threadpool(lambda: supabase.table(Tables.MEALS).insert(meal_data).execute())
        return resp.data[0]
    except Exception as e:
        logger.error("Failed to create meal: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.MEAL_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
async def admin_update_meal(
    meal_id: str,
    body: AdminUpdateMealRequest,
    _: str = Depends(get_admin_user),
) -> None:
    updates = _build_updates(body, nullable_fields={
        "linked_event_id", "website", "menu_url", "maps_url", "description",
        "dietary_options", "parking_info", "extra_notes",
    })
    if not updates:
        return
    if updates.get("category_id"):
        await run_in_threadpool(require_category, updates["category_id"])
    await _resolve_update_coords(Tables.MEALS, meal_id, updates, "location", "maps_url")
    try:
        resp = await run_in_threadpool(lambda: supabase.table(Tables.MEALS).update(updates).eq("id", meal_id).execute())
    except Exception as e:
        logger.error("Failed to update meal %s: %s", meal_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Maaltijd niet gevonden.")


def _delete_meal(meal_id: str) -> None:
    """The ride to a restaurant only exists for its meal (the foreign key would just blank the link and leave
    a ride nobody can place, with people still in its cars), so it goes first, as in the member's own delete."""
    supabase.table(Tables.RIDES).delete().eq("direction", "Restaurant").eq("linked_meal_id", meal_id).execute()
    supabase.table(Tables.MEALS).delete().eq("id", meal_id).execute()


@router.delete(AdminRoutes.MEAL_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_meal(meal_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        _delete_meal(meal_id)
    except Exception as e:
        logger.error("Failed to delete meal %s: %s", meal_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.MEALS_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_meals(body: BulkDeleteMealsRequest, _: str = Depends(get_admin_user)) -> None:
    for meal_id in body.meal_ids:
        try:
            _delete_meal(meal_id)
        except Exception as e:
            logger.error("Failed to delete meal %s during bulk delete: %s", meal_id, e)


@router.delete(AdminRoutes.MEAL_PARTICIPANT, status_code=status.HTTP_204_NO_CONTENT)
def admin_remove_meal_participant(
    meal_id: str, participant: str, _: str = Depends(get_admin_user)
) -> None:
    try:
        resp = supabase.table(Tables.MEALS).select("participants").eq("id", meal_id).execute()
    except Exception as e:
        logger.error("Failed to fetch meal %s for participant removal: %s", meal_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Maaltijd niet gevonden.")
    participants = [p for p in (resp.data[0].get("participants") or []) if p != participant]
    try:
        supabase.table(Tables.MEALS).update({"participants": participants}).eq("id", meal_id).execute()
    except Exception as e:
        logger.error("Failed to update participants for meal %s: %s", meal_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Expenses ───────────────────────────────────────────────────────────────────

@router.put(AdminRoutes.EXPENSE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_expense(
    expense_id: str,
    body: AdminUpdateExpenseRequest,
    _: str = Depends(get_admin_user),
) -> None:
    updates = _build_updates(body, nullable_fields={"linked_event_id"})
    if not updates:
        return
    try:
        resp = supabase.table(Tables.EXPENSES).update(updates).eq("id", expense_id).execute()
    except Exception as e:
        logger.error("Failed to update expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Uitgave niet gevonden.")


@router.put(AdminRoutes.EXPENSE_ITEM, status_code=status.HTTP_204_NO_CONTENT)
def admin_assign_receipt_item(expense_id: str, item_id: str, body: AssignItemRequest, _: str = Depends(get_admin_user)) -> None:
    """Who had this line of the receipt, chosen for them."""
    if body.participant:
        try:
            known = supabase.table(Tables.PROFILES).select("name").eq("name", body.participant).execute().data
        except Exception as e:
            logger.error("Failed to look up %s: %s", body.participant, e)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
        if not known:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    assign_receipt_item(expense_id, item_id, body.participant)


@router.delete(AdminRoutes.EXPENSE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_expense(expense_id: str, _: str = Depends(get_admin_user)) -> None:
    """Admin override of the user-facing delete — bypasses the "only the payer
    can delete" restriction so admins can clean up any transaction."""
    if expense_in_open_settlement(expense_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Deze uitgave zit in een lopende afrekening. Rond die eerst af of trek hem in.",
        )
    try:
        supabase.table(Tables.EXPENSES).delete().eq("id", expense_id).execute()
    except Exception as e:
        logger.error("Failed to delete expense %s: %s", expense_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.EXPENSE_SHARE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_set_share_status(
    share_id: str,
    body: AdminSetShareStatusRequest,
    background_tasks: BackgroundTasks,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    """Lets an admin directly set a share's status (including reverting it),
    unlike the user-facing claim/confirm endpoints which only move forward
    one step at a time."""
    if share_in_open_settlement(share_id):
        if body.status == "confirmed":
            confirm_settlement_of_share(share_id, background_tasks, settings)
            return
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dit aandeel zit in een lopende afrekening. Bevestig of trek die in onder Afrekenen.",
        )
    now = datetime.now(UTC).isoformat()
    updates: dict = {"status": body.status}
    if body.status == "pending":
        updates["claimed_at"] = None
        updates["confirmed_at"] = None
    elif body.status == "claimed":
        updates["claimed_at"] = now
        updates["confirmed_at"] = None
    elif body.status == "confirmed":
        updates["confirmed_at"] = now
        try:
            existing = (
                supabase.table(Tables.EXPENSE_SHARES).select("claimed_at").eq("id", share_id).single().execute()
            )
            if existing.data and not existing.data.get("claimed_at"):
                updates["claimed_at"] = now
        except Exception:
            pass  # non-fatal — worst case claimed_at stays as it was

    try:
        resp = supabase.table(Tables.EXPENSE_SHARES).update(updates).eq("id", share_id).execute()
    except Exception as e:
        logger.error("Failed to set status for expense share %s: %s", share_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Aandeel niet gevonden.")


# ── Events ─────────────────────────────────────────────────────────────────────
# One `events` row per trip/convention (e.g. "DoKomi 2027") owning every
# shared field; one `event_days` row per day of that trip owning only the
# date, whether there's a con happening that day, and RSVP.

@router.get(AdminRoutes.EVENTS, response_model=list[Event])
def admin_list_events(_: str = Depends(get_admin_user)) -> list[Event]:
    try:
        return supabase.table(Tables.EVENTS).select("*").order("event_name").execute().data
    except Exception as e:
        logger.error("Failed to list events: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.get(AdminRoutes.EVENT_DAYS_ALL, response_model=list[EventDay])
def admin_list_event_days(_: str = Depends(get_admin_user)) -> list[EventDay]:
    """Every day across every event — the admin page joins this with
    admin_list_events client-side to render each event's days."""
    try:
        return supabase.table(Tables.EVENT_DAYS).select("*").order("date").execute().data
    except Exception as e:
        logger.error("Failed to list event days: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.EVENTS_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_events(body: BulkDeleteEventsRequest, _: str = Depends(get_admin_user)) -> None:
    """Deletes each event and, via ON DELETE CASCADE, every one of its days."""
    for event_id in body.event_ids:
        try:
            supabase.table(Tables.EVENTS).delete().eq("id", event_id).execute()
        except Exception as e:
            logger.error("Failed to delete event %s during bulk delete: %s", event_id, e)


@router.post(AdminRoutes.EVENTS_BULK_SET_GROUP, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_set_event_group(body: BulkSetEventGroupRequest, _: str = Depends(get_admin_user)) -> None:
    """Assign or clear the event_group_id filter label on multiple events."""
    for event_id in body.event_ids:
        try:
            supabase.table(Tables.EVENTS).update({"event_group_id": body.group_id}).eq("id", event_id).execute()
        except Exception as e:
            logger.error("Failed to set event_group_id for event %s: %s", event_id, e)


@router.post(AdminRoutes.EVENTS, response_model=Event, status_code=status.HTTP_201_CREATED)
async def admin_create_event(body: AdminCreateEventRequest, _: str = Depends(get_admin_user)) -> Event:
    """Creates the parent event only — add its days separately via
    admin_create_event_day, which fires the "event created" Discord DM once
    the first day is added (there's no date to announce before that)."""
    event_data = {k: v for k, v in body.model_dump().items() if v is not None and v != ""}
    event_data.setdefault("is_hotel", False)
    coords = await resolve_location(event_data.get("location"), event_data.get("location_maps_url"))
    if coords:
        event_data["location_lat"], event_data["location_lng"] = coords
    coords = await resolve_location(event_data.get("hotel_location"), event_data.get("hotel_location_maps_url"))
    if coords:
        event_data["hotel_location_lat"], event_data["hotel_location_lng"] = coords
    try:
        resp = await run_in_threadpool(lambda: supabase.table(Tables.EVENTS).insert(event_data).execute())
    except Exception as e:
        logger.error("Failed to create event: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return resp.data[0]


@router.put(AdminRoutes.EVENT_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
async def admin_update_event(event_id: str, body: AdminUpdateEventRequest, _: str = Depends(get_admin_user)) -> None:
    updates = _build_updates(body, nullable_fields={
        "event_group_id", "event_type", "hotel_location", "hotel_location_maps_url", "hotel_info",
        "image_url", "description", "location", "location_maps_url", "website", "ticket_url",
        "ticket_sale_start", "locker_info", "parking_info", "special_instructions", "what_to_bring",
    })
    if not updates:
        return
    await _resolve_update_coords(Tables.EVENTS, event_id, updates, "location", "location_maps_url")
    await _resolve_update_coords(Tables.EVENTS, event_id, updates, "hotel_location", "hotel_location_maps_url")
    try:
        resp = await run_in_threadpool(lambda: supabase.table(Tables.EVENTS).update(updates).eq("id", event_id).execute())
    except Exception as e:
        logger.error("Failed to update event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evenement niet gevonden.")


@router.delete(AdminRoutes.EVENT_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_event(event_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.EVENTS).delete().eq("id", event_id).execute()
    except Exception as e:
        logger.error("Failed to delete event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Event Days ─────────────────────────────────────────────────────────────────

@router.post(AdminRoutes.EVENT_DAYS, response_model=EventDay, status_code=status.HTTP_201_CREATED)
def admin_create_event_day(
    event_id: str,
    body: CreateEventDayRequest,
    background_tasks: BackgroundTasks,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> EventDay:
    try:
        event_resp = supabase.table(Tables.EVENTS).select("event_name, location").eq("id", event_id).execute()
    except Exception as e:
        logger.error("Failed to fetch event %s for new day: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not event_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evenement niet gevonden.")

    try:
        existing_days = supabase.table(Tables.EVENT_DAYS).select("id").eq("event_id", event_id).execute().data
        resp = supabase.table(Tables.EVENT_DAYS).insert({
            "event_id": event_id,
            "date": body.date,
            "has_con": body.has_con,
        }).execute()
    except Exception as e:
        logger.error("Failed to create day for event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not existing_days:
        # First day added to a brand-new event — this is the moment there's
        # actually a date to announce, so the "event created" DM fires here
        # instead of at admin_create_event.
        event = event_resp.data[0]
        background_tasks.add_task(
            notification_service.broadcast_category_dm,
            settings.discord_bot_token,
            notification_service.NotificationCategory.EVENT_CREATED,
            M.DM_EVENT_CREATED.format(
                event_name=event["event_name"],
                date=body.date,
                location_line=f"\n📍 {event['location']}" if event.get("location") else "",
            ),
        )

    return resp.data[0]


@router.put(AdminRoutes.EVENT_DAY_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_event_day(
    day_id: str,
    body: UpdateEventDayRequest,
    _: str = Depends(get_admin_user),
) -> None:
    updates = _build_updates(body)
    if not updates:
        return
    try:
        resp = supabase.table(Tables.EVENT_DAYS).update(updates).eq("id", day_id).execute()
    except Exception as e:
        logger.error("Failed to update day %s: %s", day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dag niet gevonden.")


@router.delete(AdminRoutes.EVENT_DAY_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_event_day(day_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.EVENT_DAYS).delete().eq("id", day_id).execute()
    except Exception as e:
        logger.error("Failed to delete day %s: %s", day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.delete(AdminRoutes.EVENT_DAY_PARTICIPANT, status_code=status.HTTP_204_NO_CONTENT)
def admin_remove_event_participant(
    day_id: str, participant: str, _: str = Depends(get_admin_user)
) -> None:
    try:
        resp = supabase.table(Tables.EVENT_DAYS).select("participants").eq("id", day_id).execute()
    except Exception as e:
        logger.error("Failed to fetch day %s for participant removal: %s", day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dag niet gevonden.")
    participants = [p for p in (resp.data[0].get("participants") or []) if p != participant]
    try:
        supabase.table(Tables.EVENT_DAYS).update({"participants": participants}).eq("id", day_id).execute()
    except Exception as e:
        logger.error("Failed to update participants for day %s: %s", day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.EVENT_DAY_BULK_RSVP, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_rsvp_event(day_id: str, body: BulkRsvpRequest, _: str = Depends(get_admin_user)) -> None:
    try:
        resp = supabase.table(Tables.EVENT_DAYS).select("participants").eq("id", day_id).execute()
    except Exception as e:
        logger.error("Failed to fetch day %s for bulk RSVP: %s", day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dag niet gevonden.")

    participants = list(resp.data[0].get("participants") or [])
    new_names = [n for n in body.user_names if n not in participants]
    if new_names:
        participants.extend(new_names)
        try:
            supabase.table(Tables.EVENT_DAYS).update({"participants": participants}).eq("id", day_id).execute()
        except Exception as e:
            logger.error("Failed to update participants for day %s during bulk RSVP: %s", day_id, e)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Hotel Rooms (admin) ──────────────────────────────────────────────────────────
# event_id here is an event_days id, same as the user-facing hotel-rooms
# page already sends — _hotel_group_key resolves it to the real parent.
# Editing a room is not here: any member may (`update_hotel_room` in routers/calendar.py).

@router.get(AdminRoutes.EVENT_HOTEL_ROOMS, response_model=list[HotelRoom])
def admin_list_hotel_rooms(event_id: str, _: str = Depends(get_admin_user)) -> list[HotelRoom]:
    group_key, _ = _hotel_group_key(event_id)
    try:
        return supabase.table(Tables.HOTEL_ROOMS).select("*").eq("event_id", group_key).order("room_number").execute().data
    except Exception as e:
        logger.error("Failed to list hotel rooms for event %s: %s", event_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.delete(AdminRoutes.EVENT_HOTEL_ROOM, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_hotel_room(
    event_id: str,
    room_id: str,
    _: str = Depends(get_admin_user),
) -> None:
    try:
        supabase.table(Tables.HOTEL_ROOMS).delete().eq("id", room_id).execute()
    except Exception as e:
        logger.error("Failed to delete hotel room %s: %s", room_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Meal categories ─────────────────────────────────────────────────────────────

@router.get(AdminRoutes.MEAL_CATEGORIES, response_model=list[MealCategory])
def admin_list_meal_categories(_: str = Depends(get_admin_user)) -> list[MealCategory]:
    try:
        return supabase.table(Tables.MEAL_CATEGORIES).select("*").order("sort_order").order("name").execute().data
    except Exception as e:
        logger.error("Failed to list meal categories: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.MEAL_CATEGORIES, response_model=MealCategory, status_code=status.HTTP_201_CREATED)
def admin_create_meal_category(body: CreateMealCategoryRequest, _: str = Depends(get_admin_user)) -> MealCategory:
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Geef de categorie een naam.")
    try:
        existing = supabase.table(Tables.MEAL_CATEGORIES).select("name, sort_order").execute().data
    except Exception as e:
        logger.error("Failed to read meal categories before creating %s: %s", name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if any(r["name"].lower() == name.lower() for r in existing):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Er is al een categorie met de naam {name}.")
    row = {**body.model_dump(), "name": name, "sort_order": max((r["sort_order"] for r in existing), default=-1) + 1}
    try:
        resp = supabase.table(Tables.MEAL_CATEGORIES).insert(row).execute()
    except Exception as e:
        logger.error("Failed to create meal category %s: %s", name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return resp.data[0]


@router.put(AdminRoutes.MEAL_CATEGORY_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_meal_category(category_id: str, body: UpdateMealCategoryRequest, _: str = Depends(get_admin_user)) -> None:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if "name" in updates:
        updates["name"] = updates["name"].strip()
        if not updates["name"]:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Geef de categorie een naam.")
    if not updates:
        return
    try:
        resp = supabase.table(Tables.MEAL_CATEGORIES).update(updates).eq("id", category_id).execute()
    except Exception as e:
        logger.error("Failed to update meal category %s: %s", category_id, e)
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Er is al een categorie met die naam, of de database is niet bereikbaar.")
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Categorie niet gevonden.")


@router.delete(AdminRoutes.MEAL_CATEGORY_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_meal_category(category_id: str, _: str = Depends(get_admin_user)) -> None:
    """Refused while items still use it: they would otherwise lose their kind."""
    try:
        in_use = supabase.table(Tables.MEALS).select("id").eq("category_id", category_id).execute().data
    except Exception as e:
        logger.error("Failed to check use of meal category %s: %s", category_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if in_use:
        n = len(in_use)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Deze categorie wordt nog door {n} {'activiteit' if n == 1 else 'activiteiten'} gebruikt. Zet die eerst in een andere categorie.",
        )
    try:
        supabase.table(Tables.MEAL_CATEGORIES).delete().eq("id", category_id).execute()
    except Exception as e:
        logger.error("Failed to delete meal category %s: %s", category_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Event groups ────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.EVENT_GROUPS, response_model=list[EventGroup])
def admin_list_event_groups(_: str = Depends(get_admin_user)) -> list[EventGroup]:
    try:
        return supabase.table(Tables.EVENT_GROUPS).select("*").order("name").execute().data
    except Exception as e:
        logger.error("Failed to list event groups: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.EVENT_GROUPS, response_model=EventGroup, status_code=status.HTTP_201_CREATED)
def admin_create_event_group(body: CreateEventGroupRequest, _: str = Depends(get_admin_user)) -> EventGroup:
    try:
        resp = supabase.table(Tables.EVENT_GROUPS).insert({"name": body.name}).execute()
    except Exception as e:
        logger.error("Failed to create event group %s: %s", body.name, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Kon groep niet aanmaken.")
    return resp.data[0]


@router.put(AdminRoutes.EVENT_GROUP_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_event_group(group_id: str, body: UpdateEventGroupRequest, _: str = Depends(get_admin_user)) -> None:
    try:
        resp = supabase.table(Tables.EVENT_GROUPS).update({"name": body.name}).eq("id", group_id).execute()
    except Exception as e:
        logger.error("Failed to update event group %s: %s", group_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Groep niet gevonden.")


@router.delete(AdminRoutes.EVENT_GROUP_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_event_group(group_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.EVENT_GROUPS).delete().eq("id", group_id).execute()
    except Exception as e:
        logger.error("Failed to delete event group %s: %s", group_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.EVENT_GROUPS_BULK_DELETE, status_code=status.HTTP_204_NO_CONTENT)
def admin_bulk_delete_event_groups(body: BulkDeleteEventGroupsRequest, _: str = Depends(get_admin_user)) -> None:
    for group_id in body.group_ids:
        try:
            supabase.table(Tables.EVENT_GROUPS).delete().eq("id", group_id).execute()
        except Exception as e:
            logger.error("Failed to delete event group %s during bulk delete: %s", group_id, e)


# ── Badges ─────────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.BADGES, response_model=list[Badge])
def admin_list_badges(_: str = Depends(get_admin_user)) -> list[Badge]:
    try:
        return supabase.table(Tables.BADGES).select("*").order("display_order").execute().data
    except Exception as e:
        logger.error("Failed to list badges: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.patch(AdminRoutes.BADGES_REORDER, status_code=status.HTTP_204_NO_CONTENT)
def admin_reorder_badges(body: list[BadgeOrderItem], _: str = Depends(get_admin_user)) -> None:
    for item in body:
        try:
            supabase.table(Tables.BADGES).update({"display_order": item.display_order}).eq("id", item.id).execute()
        except Exception as e:
            logger.error("Failed to reorder badge %s: %s", item.id, e)


@router.post(AdminRoutes.BADGES, response_model=Badge, status_code=status.HTTP_201_CREATED)
def admin_create_badge(body: CreateBadgeRequest, _: str = Depends(get_admin_user)) -> Badge:
    try:
        resp = supabase.table(Tables.BADGES).insert(body.model_dump()).execute()
        return resp.data[0]
    except Exception as e:
        logger.error("Failed to create badge: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.BADGE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_badge(
    badge_id: str, body: UpdateBadgeRequest, _: str = Depends(get_admin_user)
) -> None:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        return
    try:
        resp = supabase.table(Tables.BADGES).update(updates).eq("id", badge_id).execute()
    except Exception as e:
        logger.error("Failed to update badge %s: %s", badge_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge niet gevonden.")


@router.delete(AdminRoutes.BADGE_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_badge(badge_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        users = supabase.table(Tables.PROFILES).select("id, badge_ids").execute().data
    except Exception as e:
        logger.error("Failed to fetch users for badge cleanup %s: %s", badge_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    for user in users:
        ids = user.get("badge_ids") or []
        if badge_id in ids:
            try:
                supabase.table(Tables.PROFILES).update(
                    {"badge_ids": [b for b in ids if b != badge_id]}
                ).eq("id", user["id"]).execute()
            except Exception as e:
                logger.error("Failed to remove badge %s from user %s: %s", badge_id, user["id"], e)

    try:
        supabase.table(Tables.BADGES).delete().eq("id", badge_id).execute()
    except Exception as e:
        logger.error("Failed to delete badge %s: %s", badge_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.USER_BADGE, status_code=status.HTTP_204_NO_CONTENT)
def admin_assign_badge(user_id: str, badge_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        resp = supabase.table(Tables.PROFILES).select("badge_ids").eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to fetch user %s for badge assignment: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    ids: list[str] = resp.data[0].get("badge_ids") or []
    if badge_id not in ids:
        try:
            supabase.table(Tables.PROFILES).update({"badge_ids": ids + [badge_id]}).eq("id", user_id).execute()
        except Exception as e:
            logger.error("Failed to assign badge %s to user %s: %s", badge_id, user_id, e)
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.delete(AdminRoutes.USER_BADGE, status_code=status.HTTP_204_NO_CONTENT)
def admin_unassign_badge(user_id: str, badge_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        resp = supabase.table(Tables.PROFILES).select("badge_ids").eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to fetch user %s for badge removal: %s", user_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")
    ids: list[str] = resp.data[0].get("badge_ids") or []
    try:
        supabase.table(Tables.PROFILES).update({"badge_ids": [b for b in ids if b != badge_id]}).eq("id", user_id).execute()
    except Exception as e:
        logger.error("Failed to unassign badge %s from user %s: %s", badge_id, user_id, e)


# ── Announcements ────────────────────────────────────────────────────────────

@router.get(AdminRoutes.ANNOUNCEMENTS, response_model=list[Announcement])
def admin_list_announcements(_: str = Depends(get_admin_user)) -> list[Announcement]:
    try:
        return (
            supabase.table(Tables.ANNOUNCEMENTS)
            .select("*")
            .order("created_at", desc=True)
            .execute()
            .data
        )
    except Exception as e:
        logger.error("Failed to list announcements: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.ANNOUNCEMENTS, response_model=Announcement, status_code=status.HTTP_201_CREATED)
def admin_create_announcement(
    body: CreateAnnouncementRequest,
    background_tasks: BackgroundTasks,
    admin: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> Announcement:
    try:
        resp = (
            supabase.table(Tables.ANNOUNCEMENTS)
            .insert({**body.model_dump(), "created_by": admin})
            .execute()
        )
    except Exception as e:
        logger.error("Failed to create announcement: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if body.notify_discord:
        background_tasks.add_task(
            discord_service.notify_announcement,
            settings.discord_webhook_url,
            settings.app_url,
            message=body.message,
            severity=body.severity,
        )

    return resp.data[0]


@router.put(AdminRoutes.ANNOUNCEMENT_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_announcement(
    announcement_id: str, body: UpdateAnnouncementRequest, _: str = Depends(get_admin_user)
) -> None:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        return
    try:
        resp = supabase.table(Tables.ANNOUNCEMENTS).update(updates).eq("id", announcement_id).execute()
    except Exception as e:
        logger.error("Failed to update announcement %s: %s", announcement_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Aankondiging niet gevonden.")


@router.delete(AdminRoutes.ANNOUNCEMENT_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_announcement(announcement_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.ANNOUNCEMENTS).delete().eq("id", announcement_id).execute()
    except Exception as e:
        logger.error("Failed to delete announcement %s: %s", announcement_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Feedback ─────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.FEEDBACK, response_model=list[Feedback])
def admin_list_feedback(_: str = Depends(get_admin_user)) -> list[Feedback]:
    try:
        return supabase.table(Tables.FEEDBACK).select("*").order("created_at", desc=True).execute().data
    except Exception as e:
        logger.error("Failed to list feedback: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.put(AdminRoutes.FEEDBACK_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_feedback(feedback_id: str, body: UpdateFeedbackRequest, _: str = Depends(get_admin_user)) -> None:
    try:
        resp = supabase.table(Tables.FEEDBACK).update({"status": body.status}).eq("id", feedback_id).execute()
    except Exception as e:
        logger.error("Failed to update feedback %s: %s", feedback_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback niet gevonden.")


@router.delete(AdminRoutes.FEEDBACK_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_feedback(feedback_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.FEEDBACK).delete().eq("id", feedback_id).execute()
    except Exception as e:
        logger.error("Failed to delete feedback %s: %s", feedback_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Changelog ──────────────────────────────────────────────────────────────────

@router.get(AdminRoutes.CHANGELOG, response_model=list[ChangelogEntry])
def admin_list_changelog_entries(_: str = Depends(get_admin_user)) -> list[ChangelogEntry]:
    try:
        return (
            supabase.table(Tables.CHANGELOG_ENTRIES)
            .select("*")
            .order("released_at", desc=True)
            .order("created_at", desc=True)
            .execute()
            .data
        )
    except Exception as e:
        logger.error("Failed to list changelog entries: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(AdminRoutes.CHANGELOG, response_model=ChangelogEntry, status_code=status.HTTP_201_CREATED)
def admin_create_changelog_entry(
    body: CreateChangelogEntryRequest,
    admin: str = Depends(get_admin_user),
) -> ChangelogEntry:
    try:
        resp = (
            supabase.table(Tables.CHANGELOG_ENTRIES)
            .insert({**body.model_dump(), "created_by": admin})
            .execute()
        )
    except Exception as e:
        logger.error("Failed to create changelog entry: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    return resp.data[0]


@router.put(AdminRoutes.CHANGELOG_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_update_changelog_entry(
    entry_id: str, body: UpdateChangelogEntryRequest, _: str = Depends(get_admin_user)
) -> None:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        return
    try:
        resp = supabase.table(Tables.CHANGELOG_ENTRIES).update(updates).eq("id", entry_id).execute()
    except Exception as e:
        logger.error("Failed to update changelog entry %s: %s", entry_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Wijzigingslog-item niet gevonden.")


@router.delete(AdminRoutes.CHANGELOG_DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_changelog_entry(entry_id: str, _: str = Depends(get_admin_user)) -> None:
    try:
        supabase.table(Tables.CHANGELOG_ENTRIES).delete().eq("id", entry_id).execute()
    except Exception as e:
        logger.error("Failed to delete changelog entry %s: %s", entry_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


# ── Image uploads ──────────────────────────────────────────────────────────────

# An event cover is shown across a phone screen on the Hub, the agenda and the recap, and is usually
# straight from a camera: stored at up to 1600 px of WebP, not as the 10 MB it came as.
_COVER_MAX_SIDE = 1600


def _store_admin_image(kind: str, folder: str, content: bytes) -> dict:
    received = len(content)
    started = time.perf_counter()
    content, content_type, ext = clean_image(content, {"JPEG", "PNG", "WEBP"})
    if kind == "event-cover":
        shrunk = shrink_image(content, max_side=_COVER_MAX_SIDE)
        if shrunk:
            content, content_type, ext = shrunk
    processed = time.perf_counter()
    key = f"{folder}/{uuid.uuid4().hex}.{ext}"
    try:
        url = minio_client.upload_bytes(key, content, content_type)
        # Where a slow upload spends its time, when somebody asks: the browser's own upload is the part before this.
        logger.info(
            "Stored a %s: %d KB received, %d KB stored, %.2fs processing, %.2fs storing",
            kind, received // 1024, len(content) // 1024, processed - started, time.perf_counter() - processed,
        )
        return {"url": url}
    except RuntimeError as e:
        logger.error("%s upload failed (MinIO not configured): %s", kind, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
    except Exception as e:
        logger.error("MinIO upload of a %s failed: %s", kind, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Uploaden mislukt. Probeer het opnieuw.")


@router.post(AdminRoutes.UPLOAD_IMAGE)
async def admin_upload_image(
    kind: str,
    file: UploadFile = File(...),
    _: str = Depends(get_admin_user),
) -> dict:
    """Store an event cover or badge image in MinIO and return its public URL.

    These used to be uploaded from the browser straight into Supabase Storage,
    which meant storage had to accept writes from any signed-in Supabase user —
    including people who aren't on the whitelist. Now only the backend (and so
    only admins) can write them, next to the rest of the app's images.
    """
    folder = _IMAGE_FOLDERS.get(kind)
    if not folder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Onbekend soort afbeelding.")

    content = await read_capped(file, _IMAGE_MAX_BYTES)
    return await run_in_threadpool(_store_admin_image, kind, folder, content)


def _store_quick_upload(content: bytes) -> dict:
    video = sniff_video(content)
    if video:
        content_type, ext = video
        media = "video"
    else:
        if len(content) > _IMAGE_MAX_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"Afbeelding te groot. Maximum is {_IMAGE_MAX_BYTES // (1024 * 1024)} MB.",
            )
        try:
            content, content_type, ext = clean_image(content, {"JPEG", "PNG", "WEBP", "GIF"})
        except HTTPException:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="Alleen afbeeldingen (JPG, PNG, WebP, GIF) en video's (MP4, MOV, WebM) zijn toegestaan.",
            )
        media = "image"
    key = f"uploads/{uuid.uuid4().hex}.{ext}"
    try:
        url = minio_client.upload_bytes(key, content, content_type)
    except RuntimeError as e:
        logger.error("Quick upload failed (MinIO not configured): %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
    except Exception as e:
        logger.error("MinIO quick upload failed: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Uploaden mislukt. Probeer het opnieuw.")
    return {"url": url, "key": key, "media": media, "size": len(content)}


@router.post(AdminRoutes.QUICK_UPLOAD)
async def admin_quick_upload(
    file: UploadFile = File(...),
    _: str = Depends(get_admin_user),
) -> dict:
    """Upload an image or video to embed somewhere, and get its public URL.

    Only what the bytes really are is accepted: images are re-encoded (which
    also strips their location data), videos are checked by their file header
    and stored as they are. Nothing else — no HTML, SVG or PDF — can be stored
    here, so a link to an upload can never run a script in someone's browser.
    """
    content = await read_capped(file, _VIDEO_MAX_BYTES)
    return await run_in_threadpool(_store_quick_upload, content)


# ── CDN (the whole photo bucket) ───────────────────────────────────────────────

_CDN_FOLDER_KINDS = {
    "cosplay": "cosplay", "banners": "banner", "avatars": "avatar", "badges": "badge",
    "event-covers": "event-cover", "uploads": "upload",
}


_STORY_KEY = re.compile(r"^[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$")


def _cdn_kind(key: str) -> str:
    """Folders named after a feature are that feature's; story photos live
    under <event id>/<day id>/; anything else is something we didn't put there."""
    kind = _CDN_FOLDER_KINDS.get(key.split("/", 1)[0])
    if kind:
        return kind
    return "story" if _STORY_KEY.match(key) else "other"


def _cdn_owners(items: list[dict]) -> dict[str, str]:
    """key -> who uploaded it, for what the database can tell us. Best effort:
    a failed lookup just leaves those without an owner."""
    owners: dict[str, str] = {}
    urls = {i["url"]: i["key"] for i in items}
    story_urls = [i["url"] for i in items if i["kind"] == "story"]
    if story_urls:
        try:
            rows = supabase.table(Tables.STORY_PHOTOS).select("image_url, uploaded_by").in_("image_url", story_urls).execute().data or []
            for r in rows:
                owners[urls[r["image_url"]]] = r["uploaded_by"]
        except Exception as e:
            logger.error("CDN: story owner lookup failed: %s", e)
    profile_items = [i for i in items if i["kind"] in ("banner", "avatar")]
    if profile_items:
        try:
            names = {p["id"]: p["name"] for p in supabase.table(Tables.PROFILES).select("id, name").execute().data or []}
            for i in profile_items:
                parts = i["key"].split("/")  # banners|avatars/<user id>/<file>
                if len(parts) >= 3 and parts[1] in names:
                    owners[i["key"]] = names[parts[1]]
        except Exception as e:
            logger.error("CDN: banner/avatar owner lookup failed: %s", e)
    cosplay_urls = [i["url"] for i in items if i["kind"] == "cosplay"]
    if cosplay_urls:
        try:
            rows = supabase.table(Tables.COSPLAYS).select("user_name, inspo_images").overlaps("inspo_images", cosplay_urls).execute().data or []
            for r in rows:
                for u in r.get("inspo_images") or []:
                    if u in urls:
                        owners[urls[u]] = r["user_name"]
        except Exception as e:
            logger.error("CDN: cosplay owner lookup failed: %s", e)
    return owners


_EVENT_ID = re.compile(r"^[0-9a-f-]{36}$")

# One zip is built and streamed in a single request, so it is bounded; a bigger
# selection is downloaded in pieces (by feature or by event).
_ZIP_MAX_BYTES = 1500 * 1024 * 1024
_ZIP_MAX_FILES = 3000


def _cdn_objects(kind: str | None, event: str | None) -> tuple[list[dict], bool]:
    """The bucket's objects, each tagged with its kind. Raises the 503 the CDN
    endpoints share when the bucket cannot be read."""
    if event is not None and not _EVENT_ID.match(event):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ongeldig evenement.")
    try:
        objects, capped = minio_client.list_all_objects()
    except RuntimeError as e:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
    except Exception as e:
        logger.error("CDN: listing the bucket failed: %s", e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="De bucket kon niet worden uitgelezen. Controleer of MinIO bereikbaar is en de sleutel mag lijsten.",
        )
    # A story photo's thumbnail, preview and video poster belong to it: they are made and removed with it,
    # so they are not listed (or zipped, or counted) as files of their own.
    objects = [o for o in objects if not is_derivative(o["key"])]
    for o in objects:
        o["kind"] = _cdn_kind(o["key"])
    return objects, capped


def _cdn_choose(objects: list[dict], kind: str | None, event: str | None) -> list[dict]:
    """Narrow to one feature and/or one event (story photos are stored under
    <event id>/, so the event is a key prefix)."""
    chosen = objects
    if kind:
        chosen = [o for o in chosen if o["kind"] == kind]
    if event:
        chosen = [o for o in chosen if o["key"].startswith(f"{event}/")]
    return chosen


@router.get(AdminRoutes.CDN, response_model=CdnListing)
def admin_cdn(
    limit: int = Query(60, ge=1, le=300),
    offset: int = Query(0, ge=0),
    kind: str | None = None,
    event: str | None = None,
    _: str = Depends(get_admin_user),
) -> CdnListing:
    """Every file in the photo bucket, newest first — so an admin can look for
    anything that shouldn't be there. `kind` narrows it to one feature, `event`
    to the story photos of one event."""
    objects, capped = _cdn_objects(kind, event)
    counts: dict[str, int] = {}
    for o in objects:
        counts[o["kind"]] = counts.get(o["kind"], 0) + 1
    chosen = _cdn_choose(objects, kind, event)
    page = chosen[offset:offset + limit]
    owners = _cdn_owners(page)
    return CdnListing(
        total=len(chosen),
        total_size=sum(o["size"] for o in chosen),
        capped=capped,
        counts=counts,
        download_limit_bytes=_ZIP_MAX_BYTES,
        items=[CdnObject(**o, owner=owners.get(o["key"])) for o in page],
    )


def _cdn_zip_entries(objects: list[dict]):
    for o in objects:
        try:
            content, _ = minio_client.get_object_bytes(o["key"])
        except Exception as e:
            # One unreadable file shouldn't ruin the rest; the log says which.
            logger.error("CDN zip: skipping %s: %s", o["key"], e)
            continue
        yield o["key"], content


@router.get(AdminRoutes.CDN_DOWNLOAD)
def admin_download_cdn(
    kind: str | None = None,
    event: str | None = None,
    admin: str = Depends(get_admin_user),
) -> StreamingResponse:
    """Everything the CDN page currently shows (one feature and/or event) as a
    single zip, keeping the bucket's folders. Streamed as it is built, so a
    large selection starts downloading at once."""
    objects, _ = _cdn_objects(kind, event)
    chosen = _cdn_choose(objects, kind, event)
    if not chosen:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Er zijn geen bestanden om te downloaden.")
    if len(chosen) > _ZIP_MAX_FILES or sum(o["size"] for o in chosen) > _ZIP_MAX_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Dit is te veel voor één zip. Kies eerst een onderdeel (of een evenement) en download die apart.",
        )
    logger.warning("CDN: admin %s downloads %d files (kind=%s, event=%s)", admin, len(chosen), kind, event)
    label = "-".join(p for p in ("cdn", kind, event[:8] if event else None) if p)
    return StreamingResponse(
        stream_zip(_cdn_zip_entries(chosen)),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{label}.zip"'},
    )


def _forget_file(key: str, url: str) -> list[str]:
    """Take every reference to a file out of the database before it is deleted,
    so nothing is left pointing at an image that is gone. A badge cannot do
    without its image, so a file a badge still uses is refused instead."""
    badge = supabase.table(Tables.BADGES).select("name").eq("image_url", url).execute().data or []
    if badge:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Deze afbeelding is het plaatje van de badge \"{badge[0]['name']}\". Vervang eerst de afbeelding van de badge.",
        )
    # The lighter copies of a story photo go with it (read before its row is deleted).
    derived = [
        _key_of_url(u)
        for row in supabase.table(Tables.STORY_PHOTOS).select("*").eq("image_url", url).execute().data or []
        for u in derivative_urls(row)
    ]
    supabase.table(Tables.STORY_PHOTOS).delete().eq("image_url", url).execute()
    supabase.table(Tables.EVENTS).update({"image_url": None}).eq("image_url", url).execute()
    supabase.table(Tables.PROFILES).update({"banner_url": None, "banner_position": None}).eq("banner_url", url).execute()
    supabase.table(Tables.PROFILES).update({"avatar_url": None, "avatar_custom": False, "avatar_synced_at": None}).eq("avatar_url", url).execute()
    for row in supabase.table(Tables.COSPLAYS).select("id, inspo_images").overlaps("inspo_images", [url]).execute().data or []:
        kept = [u for u in (row.get("inspo_images") or []) if u != url]
        supabase.table(Tables.COSPLAYS).update({"inspo_images": kept}).eq("id", row["id"]).execute()
    return derived


def _key_of_url(url: str) -> str:
    return url.split(f"/{get_settings().minio_bucket}/", 1)[-1]


@router.delete(AdminRoutes.CDN, status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_cdn_file(
    key: str = Query(..., min_length=1, max_length=512),
    admin: str = Depends(get_admin_user),
) -> None:
    """Delete any file in the bucket, whoever uploaded it. The story photo,
    cosplay image, banner or event cover that used it loses it too."""
    if ".." in key or key.startswith("/"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ongeldige bestandsnaam.")
    try:
        url = minio_client.public_url(key)
    except Exception as e:
        logger.error("CDN delete: MinIO not configured: %s", e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Opslag is niet ingesteld.")
    try:
        derived = _forget_file(key, url)
    except HTTPException:
        raise
    except Exception as e:
        logger.error("CDN delete: cleaning up references to %s failed: %s", key, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    try:
        minio_client.delete_object(key)
    except Exception as e:
        logger.error("CDN delete of %s failed: %s", key, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Verwijderen mislukt. Probeer het opnieuw.")
    # The ones the database named, and (a story file whose row is already gone, say after its event was deleted,
    # names nothing) the ones its file name implies.
    extras = list(dict.fromkeys([*derived, *(derivative_keys_by_name(key) if _cdn_kind(key) == "story" else [])]))
    for extra in extras:
        try:
            minio_client.delete_object(extra)
        except Exception:
            pass
    logger.warning("CDN: admin %s deleted %s", admin, key)
