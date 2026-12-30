"""Admin: announcements, feedback and the changelog."""
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status

from app.config import Settings, get_settings
from app.constants import Tables
from app.core.logging import get_logger
from app.dependencies import get_admin_user
from app.models.announcement import Announcement, CreateAnnouncementRequest, UpdateAnnouncementRequest
from app.models.feedback import Feedback, UpdateFeedbackRequest
from app.models.changelog import ChangelogEntry, CreateChangelogEntryRequest, UpdateChangelogEntryRequest
from app.routes import AdminRoutes
import app.services.discord_service as discord_service
from app.core.database import supabase

logger = get_logger(__name__)
router = APIRouter(prefix=AdminRoutes.PREFIX, tags=["admin"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."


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
    announcement_id: str,
    body: UpdateAnnouncementRequest,
    background_tasks: BackgroundTasks,
    _: str = Depends(get_admin_user),
    settings: Settings = Depends(get_settings),
) -> None:
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        return
    try:
        before = supabase.table(Tables.ANNOUNCEMENTS).select("notify_discord").eq("id", announcement_id).execute().data
        resp = supabase.table(Tables.ANNOUNCEMENTS).update(updates).eq("id", announcement_id).execute()
    except Exception as e:
        logger.error("Failed to update announcement %s: %s", announcement_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Aankondiging niet gevonden.")
    # Switched on later: it is posted now. It was on already: then it is in Discord, and once is enough.
    if body.notify_discord and before and not before[0].get("notify_discord"):
        background_tasks.add_task(
            discord_service.notify_announcement, settings.discord_webhook_url, settings.app_url,
            message=resp.data[0]["message"], severity=resp.data[0]["severity"],
        )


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
