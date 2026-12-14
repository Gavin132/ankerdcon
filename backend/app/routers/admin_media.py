"""Admin: image uploads and the file list of the photo bucket (CDN page)."""

import re
import time
import uuid

from fastapi.concurrency import run_in_threadpool

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse

from app.config import get_settings
from app.constants import Tables
from app.core import minio_client
from app.core.logging import get_logger
from app.core.thumbnails import derivative_keys_by_name, derivative_urls, is_derivative
from app.core.uploads import clean_image, read_capped, shrink_image, sniff_video
from app.core.zip_stream import stream_zip
from app.dependencies import get_admin_user
from app.models.admin import (
    CdnListing,
    CdnObject,
)
from app.routes import AdminRoutes
from app.core.database import supabase

logger = get_logger(__name__)
router = APIRouter(prefix=AdminRoutes.PREFIX, tags=["admin"])

_DB_ERROR = "Databasefout. Probeer het opnieuw."

# Upload kind -> folder in the MinIO bucket
_IMAGE_FOLDERS = {"event-cover": "event-covers", "badge": "badges"}
_IMAGE_MAX_BYTES = 10 * 1024 * 1024  # 10 MB
_VIDEO_MAX_BYTES = 80 * 1024 * 1024  # 80 MB (the request limit for this route is 90)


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
    "event-covers": "event-cover", "uploads": "upload", "receipt": "receipt",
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
    receipt_urls = [i["url"] for i in items if i["kind"] == "receipt"]
    if receipt_urls:
        # A receipt is its payer's: whose money it was is what an admin looking at it wants to know.
        try:
            rows = supabase.table(Tables.EXPENSES).select("receipt_url, paid_by").in_("receipt_url", receipt_urls).execute().data or []
            for r in rows:
                owners[urls[r["receipt_url"]]] = r["paid_by"]
        except Exception as e:
            logger.error("CDN: receipt owner lookup failed: %s", e)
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
    supabase.table(Tables.EXPENSES).update({"receipt_url": None}).eq("receipt_url", url).execute()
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
        except Exception as e:
            logger.warning("Could not delete the lighter copy %s: %s", extra, e)
    logger.warning("CDN: admin %s deleted %s", admin, key)
