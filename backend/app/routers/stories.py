from __future__ import annotations

import re
import uuid
from collections import defaultdict
from datetime import date

from fastapi.concurrency import run_in_threadpool
from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import StreamingResponse

from app.config import get_settings
from app.constants import Tables
from app.core import minio_client, transcode
from app.core.database import supabase
from app.core.heic import heic_to_jpeg, is_heic
from app.core.logging import get_logger
from app.core.thumbnails import CONVERTED_SUFFIX, LIVE_STILL_SUFFIX, MOTION_SUFFIX, POSTER_SUFFIX, PREVIEW_SUFFIX, THUMB_SUFFIX, derivative_urls, make_derivatives
from app.core.uploads import clean_image, read_capped, sniff_video
from app.core.zip_stream import stream_zip
from app.dependencies import get_current_user, is_own_name
from app.models.story import MarkStorySeenRequest, StoryDaySummary, StoryExtraDay, StoryPhoto, StorySeenState, UserStoryPhoto
from app.routes import StoryRoutes

logger = get_logger(__name__)
router = APIRouter(prefix=StoryRoutes.PREFIX, tags=["stories"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."

# Compression already happens client-side before upload — this cap is a
# safety net (a broken/bypassed client, not the expected path), not the
# normal ceiling.
_MAX_BYTES = 15 * 1024 * 1024  # 15 MB
_ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}
_EXT = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
    "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
}
# A video is stored as it comes (no re-encoding on this server), so the phone's file is the
# limit: the same 80 MB as the admin quick upload, and below Cloudflare's 100 MB request cap.
_VIDEO_MAX_BYTES = 80 * 1024 * 1024
# The still frame the phone makes of a video (grids, the story ring, while it loads).
_POSTER_MAX_BYTES = 2 * 1024 * 1024

# A safety net on "download this day's photos as one zip", not the expected case: at
# 15 MB (the per-photo cap) this bounds a zip at a few GB, not the ordinary size of a
# day's story.
_DAY_ZIP_MAX_FILES = 300


def _require_day_id(event_day_id: str) -> None:
    """A client-side bug (or a request crafted by hand) can end up calling
    these routes with an empty event_day_id — e.g. `//seen` — which would
    otherwise reach Supabase as a malformed filter and surface as an opaque
    503/500 instead of a clear 422."""
    if not event_day_id:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="event_day_id ontbreekt.")


def _preview_of(photo: dict) -> str:
    # Shown small (the ring, a trip's cover): the thumbnail, never the full-size photo.
    return photo.get("thumb_url") or photo.get("poster_url") or photo["image_url"]


def _clean_taken_on(taken_on: str | None, day_date: str | None) -> str | None:
    """The date to keep with a photo of this event day: None for a photo of the day itself, the date for a
    photo of the day just before or after it, and an error for anything further away (the app files those
    on the nearest event day, so a request like that is a mistake)."""
    if not taken_on:
        return None
    try:
        taken = date.fromisoformat(taken_on)
        day = date.fromisoformat(day_date[:10]) if day_date else None
    except ValueError:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="De datum van de foto klopt niet.")
    if day is None:
        return None
    gap = abs((taken - day).days)
    if gap == 0:
        return None
    if gap == 1:
        return taken.isoformat()
    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail="Deze foto is te lang voor of na het evenement genomen voor deze dag.",
    )


def _of_day(photos: list[dict], taken_on: str | None) -> list[dict]:
    """The photos of the event day itself, or (with `taken_on`) of the one extra day. Filtered here, not in the
    query, so it works on a database that has not had migration v2.43 yet."""
    return [p for p in photos if (p.get("taken_on") or None) == (taken_on or None)]


# Registered before the LIST/{event_day_id} route below — FastAPI matches
# routes in registration order, not by specificity, so this literal
# `/summary` path has to come first or `/{event_day_id}` (a single-segment
# wildcard) shadows it, binding event_day_id to the literal string
# "summary" and failing with "invalid input syntax for type uuid: summary".
@router.get(StoryRoutes.SUMMARY, response_model=dict[str, StoryDaySummary])
def get_story_summary(
    event_day_ids: str = Query(..., description="Comma-separated event_day ids"),
    current_user: str = Depends(get_current_user),
):
    day_ids = [d for d in event_day_ids.split(",") if d]
    if not day_ids:
        return {}

    try:
        photos = (
            supabase.table(Tables.STORY_PHOTOS)
            .select("*")
            .in_("event_day_id", day_ids)
            .execute()
            .data
        )
        seen_rows = (
            supabase.table(Tables.STORY_SEEN)
            .select("event_day_id, last_seen_seq")
            .eq("user_name", current_user)
            .in_("event_day_id", day_ids)
            .execute()
            .data
        )
    except Exception as e:
        logger.error("Failed to build story summary for %s: %s", current_user, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    # PostgREST has no server-side GROUP BY through the table query builder,
    # so counts/max(seq)/the newest photo's url are aggregated here — fine
    # at this app's scale (a handful of days, at most a few hundred photos
    # total).
    by_day: dict[str, list[dict]] = defaultdict(list)
    for p in photos:
        by_day[p["event_day_id"]].append(p)

    seen_by_day = {r["event_day_id"]: r["last_seen_seq"] for r in seen_rows}

    result: dict[str, StoryDaySummary] = {}
    for day_id, day_photos in by_day.items():
        own = _of_day(day_photos, None)
        around: dict[str, list[dict]] = defaultdict(list)
        for p in day_photos:
            if p.get("taken_on"):
                around[p["taken_on"]].append(p)
        extra_days = [
            StoryExtraDay(date=d, photo_count=len(ps), preview_url=_preview_of(max(ps, key=lambda p: p["seq"])))
            for d, ps in sorted(around.items())
        ]
        newest = max(own, key=lambda p: p["seq"]) if own else None
        last_seen = seen_by_day.get(day_id, 0)
        result[day_id] = StoryDaySummary(
            photo_count=len(own),
            latest_seq=newest["seq"] if newest else 0,
            has_unseen=bool(newest) and newest["seq"] > last_seen,
            preview_url=_preview_of(newest) if newest else "",
            extra_days=extra_days,
        )
    return result


# Also before LIST/{event_day_id} for the same reason as /summary.
@router.get(StoryRoutes.BY_USER, response_model=list[UserStoryPhoto])
def list_user_photos(identifier: str, _: str = Depends(get_current_user)):
    """Every photo a member has put in a story, newest first, each with the
    event it belongs to — for their profile. `identifier` is their id or name."""
    try:
        try:
            uuid.UUID(identifier)
            by = "id"
        except ValueError:
            by = "name"
        profiles = supabase.table(Tables.PROFILES).select("id, name, aliases").execute().data or []
    except Exception as e:
        logger.error("Failed to load profiles for photos of %s: %s", identifier, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    profile = next((p for p in profiles if p[by] == identifier), None)
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Gebruiker niet gevonden.")

    # Photos carry the name the uploader had at the time, so a former name
    # (alias) still counts — unless somebody else goes by it now.
    current_names = {p["name"] for p in profiles}
    names = [profile["name"]] + [a for a in (profile.get("aliases") or []) if a not in current_names]

    try:
        photos = (
            supabase.table(Tables.STORY_PHOTOS)
            .select("*")
            .in_("uploaded_by", names)
            .order("created_at", desc=True)
            .execute()
            .data
            or []
        )
        day_ids = list({p["event_day_id"] for p in photos})
        days = (
            supabase.table(Tables.EVENT_DAYS).select("id, event_id, date").in_("id", day_ids).execute().data
            if day_ids else []
        ) or []
        event_ids = list({d["event_id"] for d in days if d.get("event_id")})
        events = (
            supabase.table(Tables.EVENTS).select("id, event_name").in_("id", event_ids).execute().data
            if event_ids else []
        ) or []
    except Exception as e:
        logger.error("Failed to list photos of %s: %s", identifier, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    day_by_id = {d["id"]: d for d in days}
    name_by_event = {e["id"]: e["event_name"] for e in events}
    out: list[UserStoryPhoto] = []
    for p in photos:
        day = day_by_id.get(p["event_day_id"], {})
        event_id = day.get("event_id")
        out.append(UserStoryPhoto(
            id=p["id"], image_url=p["image_url"], poster_url=p.get("poster_url"), thumb_url=p.get("thumb_url"),
            preview_url=p.get("preview_url"), created_at=p["created_at"],
            event_day_id=p["event_day_id"],
            event_id=event_id, event_name=name_by_event.get(event_id), date=p.get("taken_on") or day.get("date"),
        ))
    return out


@router.get(StoryRoutes.LIST, response_model=list[StoryPhoto])
def list_story_photos(
    event_day_id: str,
    taken_on: str | None = Query(None, description="One of the days around the event, instead of the event day itself"),
    _: str = Depends(get_current_user),
):
    _require_day_id(event_day_id)
    try:
        photos = (
            supabase.table(Tables.STORY_PHOTOS)
            .select("*")
            .eq("event_day_id", event_day_id)
            .order("seq")
            .execute()
            .data
        )
        return _of_day(photos, taken_on)
    except Exception as e:
        logger.error("Failed to list story photos for day %s: %s", event_day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


def _key_of(url: str) -> str:
    """The object key behind a stored public URL (everything after the bucket name)."""
    return url.split(f"/{get_settings().minio_bucket}/", 1)[-1]


def _discard(keys: list[str]) -> None:
    """Best-effort removal of files stored for an upload that did not complete."""
    for k in keys:
        try:
            minio_client.delete_object(k)
        except Exception as e:
            logger.warning("Could not remove %s of a failed upload: %s", k, e)


def _convert_to_h264(photo_id: str, key: str) -> None:
    """Swaps a stored HEVC video for an H.264 copy, which every browser plays. Runs after the upload has been
    answered; whatever goes wrong, the video stays as it was uploaded."""
    new_key = f"{key.rsplit('.', 1)[0]}{CONVERTED_SUFFIX}"
    try:
        content, _ = minio_client.get_object_bytes(key)
        url = minio_client.upload_bytes(new_key, transcode.to_h264(content), "video/mp4")
        updated = supabase.table(Tables.STORY_PHOTOS).update({"image_url": url}).eq("id", photo_id).execute()
    except Exception as e:
        logger.error("Could not convert story video %s to H.264: %s", photo_id, e)
        _discard([new_key])
        return
    # No row: the video was deleted while it was being converted, so the copy goes too.
    _discard([key] if updated.data else [new_key])


def _motion_clip(content: bytes) -> bytes | None:
    """The clip of a motion photo as H.264 without its metadata (location among it), or None when it cannot be
    used: the photo is then kept as an ordinary one."""
    if sniff_video(content) is None:
        return None
    try:
        return transcode.to_h264(content)
    except Exception as e:
        logger.warning("Could not use the clip of a motion photo: %s", e)
        return None


def _store_story_photo(
    event_day_id: str, current_user: str, content: bytes, poster: bytes | None = None, taken_on: str | None = None,
    motion: bytes | None = None,
) -> dict:
    """A photo, or (with `poster`) a video: both end up as one `story_photos` row, with the lighter
    copies (thumbnail, and for a big photo a preview) that grids and the viewer show instead of the original."""
    if poster is not None:
        video = sniff_video(content)
        if video is None:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="Dit bestand is geen geldige video. Gebruik MP4, MOV of WebM.",
            )
        content_type, ext = video
        poster, poster_type, _ = clean_image(poster, {"JPEG", "WEBP", "PNG"})
        thumb, preview = make_derivatives(poster, preview=False)
    else:
        if is_heic(content):
            content = heic_to_jpeg(content)
        content, content_type, ext = clean_image(content, {"JPEG", "PNG", "WEBP"})
        thumb, preview = make_derivatives(content)

    # Nest under the parent event too (not just the day) so MinIO's own
    # browser groups a multi-day con's photos together instead of scattering
    # them across same-looking sibling "folders".
    try:
        day_row = (
            supabase.table(Tables.EVENT_DAYS)
            .select("event_id, date")
            .eq("id", event_day_id)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to look up event for day %s: %s", event_day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)
    if not day_row.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evenementdag niet gevonden.")
    event_id = day_row.data[0]["event_id"]
    # Checked before anything is stored, so a refused date leaves no files behind.
    taken_on = _clean_taken_on(taken_on, day_row.data[0].get("date"))

    base = f"{event_id}/{event_day_id}/{uuid.uuid4().hex}"
    clip = _motion_clip(motion) if poster is None and motion and ext == "jpg" else None
    if clip is not None:
        base += LIVE_STILL_SUFFIX[: -len(".jpg")]
    key = f"{base}.{ext}"
    # key -> bytes, content type of everything stored for this item besides the file itself.
    extras = {f"{base}{THUMB_SUFFIX}": (thumb, "image/webp")}
    if preview is not None:
        extras[f"{base}{PREVIEW_SUFFIX}"] = (preview, "image/webp")
    if poster is not None:
        extras[f"{base}{POSTER_SUFFIX}"] = (poster, poster_type)
    if clip is not None:
        extras[f"{base}{MOTION_SUFFIX}"] = (clip, "video/mp4")

    stored: list[str] = []
    try:
        image_url = minio_client.upload_bytes(key, content, content_type)
        stored.append(key)
        urls = {}
        for extra_key, (data, ctype) in extras.items():
            urls[extra_key] = minio_client.upload_bytes(extra_key, data, ctype)
            stored.append(extra_key)
    except RuntimeError as e:
        # MinIO not configured yet — a clear message instead of a generic 503.
        logger.error("Story photo upload failed (MinIO not configured): %s", e)
        _discard(stored)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e))
    except Exception as e:
        logger.error("MinIO upload failed for day %s: %s", event_day_id, e)
        _discard(stored)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Uploaden mislukt. Probeer het opnieuw.",
        )

    base_row = {"event_day_id": event_day_id, "uploaded_by": current_user, "image_url": image_url}
    derived = {
        "poster_url": urls.get(f"{base}{POSTER_SUFFIX}"),
        "thumb_url": urls.get(f"{base}{THUMB_SUFFIX}"),
        "preview_url": urls.get(f"{base}{PREVIEW_SUFFIX}"),
    }
    row = {**base_row, **{c: v for c, v in derived.items() if v}}
    if taken_on:
        row["taken_on"] = taken_on
    try:
        # A database that has not had migration v2.41 / v2.43 yet lacks thumb_url, preview_url / taken_on: keep
        # taking photos (without the lighter copies, on the nearest event day) rather than refusing every upload
        # until it has run. Each fallback drops only what the previous one still had.
        no_day = {c: v for c, v in row.items() if c != "taken_on"}
        lean = {c: v for c, v in no_day.items() if c not in ("thumb_url", "preview_url")}
        attempts = [row]
        for candidate in (no_day, lean):
            if candidate not in attempts:
                attempts.append(candidate)
        resp = None
        saved = row
        for number, candidate in enumerate(attempts):
            try:
                resp = supabase.table(Tables.STORY_PHOTOS).insert(candidate).execute()
                saved = candidate
                break
            except Exception as failure:
                if number == len(attempts) - 1:
                    raise
                logger.warning("Saving the story photo with fewer columns (migration v2.41 / v2.43 not run?): %s", failure)
        if "thumb_url" not in saved:
            for extra_key in (f"{base}{THUMB_SUFFIX}", f"{base}{PREVIEW_SUFFIX}"):
                if extra_key in stored:
                    stored.remove(extra_key)
                    try:
                        minio_client.delete_object(extra_key)
                    except Exception as e:
                        logger.warning("Could not remove the unused copy %s: %s", extra_key, e)
        if poster is not None and transcode.is_hevc(content):
            photo_id = resp.data[0]["id"]
            transcode.schedule(lambda: _convert_to_h264(photo_id, key))
        return resp.data[0]
    except Exception as e:
        logger.error("Failed to save story photo row for day %s: %s", event_day_id, e)
        # The files are already in MinIO at this point but the DB insert failed —
        # best-effort cleanup so they are not orphaned.
        _discard(stored)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


@router.post(StoryRoutes.LIST, status_code=status.HTTP_201_CREATED, response_model=StoryPhoto)
async def upload_story_photo(
    event_day_id: str,
    file: UploadFile = File(...),
    poster: UploadFile | None = File(None),
    motion: UploadFile | None = File(None, description="The clip of a motion photo"),
    taken_on: str | None = Query(None, description="The day just before or after the event this was taken, if it was"),
    current_user: str = Depends(get_current_user),
):
    """A photo, or a video with the still frame (`poster`) the phone made of it. What the bytes
    really are is checked in `_store_story_photo`, not taken from the label the browser sent."""
    _require_day_id(event_day_id)
    is_video = (file.content_type or "").startswith("video/")
    if not is_video and file.content_type not in _ALLOWED_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Bestandstype niet toegestaan. Gebruik JPG, PNG, WebP, HEIC, MP4, MOV of WebM.",
        )
    if is_video and poster is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Bij een video hoort een stilstaand beeld.")

    content = await read_capped(file, _VIDEO_MAX_BYTES if is_video else _MAX_BYTES)
    poster_bytes = await read_capped(poster, _POSTER_MAX_BYTES) if is_video and poster else None
    motion_bytes = await read_capped(motion, _MAX_BYTES) if motion and not is_video else None
    return await run_in_threadpool(
        _store_story_photo, event_day_id, current_user, content, poster_bytes, taken_on, motion_bytes,
    )


@router.delete(StoryRoutes.DETAIL, status_code=status.HTTP_204_NO_CONTENT)
def delete_story_photo(
    photo_id: str, current_user: str = Depends(get_current_user), background_tasks: BackgroundTasks = None,
):
    try:
        row = supabase.table(Tables.STORY_PHOTOS).select("*").eq("id", photo_id).execute()
    except Exception as e:
        logger.error("Failed to fetch story photo %s: %s", photo_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not row.data:
        return
    if not is_own_name(current_user, row.data[0]["uploaded_by"]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Je kan alleen je eigen foto's verwijderen.",
        )

    try:
        supabase.table(Tables.STORY_PHOTOS).delete().eq("id", photo_id).execute()
    except Exception as e:
        logger.error("Failed to delete story photo %s: %s", photo_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    # The photo is gone for everyone now. Removing its files can take the storage a while, and nobody waits for that.
    keys = [_key_of(url) for url in (row.data[0]["image_url"], *derivative_urls(row.data[0]))]
    if background_tasks is None:
        _discard(keys)
    else:
        background_tasks.add_task(_discard, keys)


@router.get(StoryRoutes.DOWNLOAD)
def download_story_photo(photo_id: str, _: str = Depends(get_current_user)):
    """Streams the original photo bytes through the backend with a
    Content-Disposition header, so the browser is forced to download it
    rather than open it — a direct link to the bucket can't guarantee that,
    and would also need the bucket's CORS configured just to read the bytes
    client-side."""
    try:
        row = supabase.table(Tables.STORY_PHOTOS).select("*").eq("id", photo_id).execute()
    except Exception as e:
        logger.error("Failed to fetch story photo %s: %s", photo_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not row.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Foto niet gevonden.")

    photo = row.data[0]
    settings = get_settings()
    key = photo["image_url"].split(f"/{settings.minio_bucket}/", 1)[-1]

    try:
        content, content_type = minio_client.get_object_bytes(key)
    except Exception as e:
        logger.error("Failed to fetch story photo bytes for %s: %s", photo_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Downloaden mislukt. Probeer het opnieuw.")

    ext = _EXT.get(content_type) or photo["image_url"].rsplit(".", 1)[-1]
    filename = f"story-{photo['created_at'][:10]}-{photo_id[:8]}.{ext}"
    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _day_zip_entries(photos: list[dict]):
    bucket = get_settings().minio_bucket
    for p in photos:
        key = p["image_url"].split(f"/{bucket}/", 1)[-1]
        try:
            content, content_type = minio_client.get_object_bytes(key)
        except Exception as e:
            # One unreadable photo shouldn't ruin the rest; the log says which.
            logger.error("Story zip: skipping %s: %s", p["id"], e)
            continue
        ext = _EXT.get(content_type) or p["image_url"].rsplit(".", 1)[-1]
        # A name typed by somebody (a display name with / or ..) must not decide where an extracted file lands.
        who = re.sub(r"[^\w .-]", "_", str(p["uploaded_by"])).strip(" .") or "onbekend"
        yield f"{p['seq']:03d}-{who}.{ext}", content


@router.get(StoryRoutes.DOWNLOAD_ALL)
def download_all_story_photos(
    event_day_id: str,
    current_user: str = Depends(get_current_user),
    taken_on: str | None = Query(None, description="One of the days around the event, instead of the event day itself"),
):
    """Every photo of this day as one zip, for a member to keep after the trip — the
    same photos `list_story_photos` already shows them, streamed while it is built."""
    _require_day_id(event_day_id)
    try:
        photos = (
            supabase.table(Tables.STORY_PHOTOS)
            .select("*")
            .eq("event_day_id", event_day_id)
            .order("seq")
            .execute()
            .data
        ) or []
        photos = _of_day(photos, taken_on)
        day_row = supabase.table(Tables.EVENT_DAYS).select("date").eq("id", event_day_id).execute()
    except Exception as e:
        logger.error("Failed to list story photos for zip, day %s: %s", event_day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    if not photos:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Er zijn nog geen foto's op deze dag.")
    if len(photos) > _DAY_ZIP_MAX_FILES:
        raise HTTPException(
            status_code=413,
            detail="Te veel foto's voor één zip. Download ze los via de foto zelf.",
        )

    day_date = taken_on or (day_row.data[0]["date"] if day_row.data else None)
    label = f"fotos-{day_date}" if day_date else "fotos"
    return StreamingResponse(
        stream_zip(_day_zip_entries(photos)),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{label}.zip"'},
    )


@router.get(StoryRoutes.SEEN, response_model=StorySeenState)
def get_story_seen(event_day_id: str, current_user: str = Depends(get_current_user)):
    _require_day_id(event_day_id)
    try:
        resp = (
            supabase.table(Tables.STORY_SEEN)
            .select("last_seen_seq")
            .eq("user_name", current_user)
            .eq("event_day_id", event_day_id)
            .execute()
        )
    except Exception as e:
        logger.error("Failed to fetch story-seen state for %s/%s: %s", current_user, event_day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)

    last_seen_seq = resp.data[0]["last_seen_seq"] if resp.data else 0
    return {"event_day_id": event_day_id, "last_seen_seq": last_seen_seq}


@router.put(StoryRoutes.SEEN, status_code=status.HTTP_204_NO_CONTENT)
def mark_story_seen(
    event_day_id: str,
    body: MarkStorySeenRequest,
    current_user: str = Depends(get_current_user),
):
    _require_day_id(event_day_id)
    try:
        existing = (
            supabase.table(Tables.STORY_SEEN)
            .select("last_seen_seq")
            .eq("user_name", current_user)
            .eq("event_day_id", event_day_id)
            .execute()
        )
        current_max = existing.data[0]["last_seen_seq"] if existing.data else 0
        # Never let the watermark move backwards — an out-of-order or
        # duplicate call (e.g. two viewer tabs) shouldn't un-mark photos
        # as unseen.
        new_seq = max(current_max, body.seq)
        supabase.table(Tables.STORY_SEEN).upsert({
            "user_name": current_user,
            "event_day_id": event_day_id,
            "last_seen_seq": new_seq,
        }).execute()
    except Exception as e:
        logger.error("Failed to mark story seen for %s/%s: %s", current_user, event_day_id, e)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=_DB_ERROR)


