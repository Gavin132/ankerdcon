"""Converting HEVC story videos to H.264.

Many phones record HEVC (H.265). Their own owners see it fine, but a computer without hardware for it shows an
error, or plays the sound over a black screen. H.264 plays everywhere, so an HEVC story video is converted after
the upload. Only HEVC: anything else is left as it came, since re-encoding costs quality and server time.

ffmpeg comes with the `imageio-ffmpeg` package, so the server needs nothing installed.
"""
from __future__ import annotations

import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from collections.abc import Callable

import imageio_ffmpeg

from app.core.logging import get_logger

logger = get_logger(__name__)

# One at a time, on two threads: a video encoder takes every core it is given, and the site has to stay quick.
_queue = ThreadPoolExecutor(max_workers=1, thread_name_prefix="transcode")
_THREADS = "2"
_TIMEOUT_SECONDS = 15 * 60

# Sample entries of an HEVC video track, the two Dolby Vision ones (iPhone) included.
_HEVC_ENTRIES = {b"hvc1", b"hev1", b"dvh1", b"dvhe"}
_BOXES_TO_ENTRIES = (b"moov", b"trak", b"mdia", b"minf", b"stbl", b"stsd")
# The transfer curves of HDR video (HLG and PQ), as ffmpeg names them.
_HDR_TRANSFERS = ("arib-std-b67", "smpte2084")

# No bigger than 1920 on either side (a 4K video is far more than a story needs), even sizes as H.264 wants them,
# and the limited colour range every player expects.
_SCALE = "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"
_SDR_FILTER = f"{_SCALE}:out_range=tv,format=yuv420p"
# HDR squeezed into the ordinary range; without this it comes out flat and grey.
_HDR_FILTER = (
    "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,"
    f"zscale=t=bt709:m=bt709:r=tv,format=yuv420p,{_SCALE}"
)


def _boxes(data: bytes, start: int, end: int):
    """(type, body start, end) of each MP4/MOV box between `start` and `end`."""
    while start + 8 <= end:
        size = int.from_bytes(data[start:start + 4], "big")
        kind = data[start + 4:start + 8]
        header = 8
        if size == 1:
            size = int.from_bytes(data[start + 8:start + 16], "big")
            header = 16
        elif size == 0:
            size = end - start
        if size < header:
            return
        yield kind, start + header, min(start + size, end)
        start += size


def is_hevc(content: bytes) -> bool:
    """Whether this MP4 or MOV holds HEVC video. Read from the file's own track list, not its name or brand."""

    def search(start: int, end: int, depth: int) -> bool:
        for kind, body, stop in _boxes(content, start, end):
            if kind != _BOXES_TO_ENTRIES[depth]:
                continue
            if kind == b"stsd":
                # Version, flags and the number of entries come before the entries themselves.
                if any(entry in _HEVC_ENTRIES for entry, _, _ in _boxes(content, body + 8, stop)):
                    return True
            elif search(body, stop, depth + 1):
                return True
        return False

    return search(0, len(content), 0)


def _ffmpeg(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-nostdin", *args],
        capture_output=True, timeout=_TIMEOUT_SECONDS, check=False,
    )


def _input(path: Path) -> list[str]:
    # An uploaded file is read as MP4/MOV and nothing else, and may not point ffmpeg at other files or addresses.
    return ["-protocol_whitelist", "file", "-f", "mov", "-i", str(path)]


def to_h264(content: bytes) -> bytes:
    """The video as H.264 with AAC sound in an MP4, upright, without its metadata (which holds the GPS position
    on many phones). Raises when ffmpeg cannot do it."""
    with tempfile.TemporaryDirectory() as folder:
        source, target = Path(folder) / "in.mp4", Path(folder) / "out.mp4"
        source.write_bytes(content)
        described = _ffmpeg(*_input(source)).stderr.decode(errors="replace")
        filters = [_SDR_FILTER]
        if any(name in described for name in _HDR_TRANSFERS):
            # Not every ffmpeg build can tone-map; a washed-out video still beats one that does not play.
            filters.insert(0, _HDR_FILTER)
        error = ""
        for video_filter in filters:
            done = _ffmpeg(
                "-y", *_input(source),
                "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1",
                "-vf", video_filter,
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-threads", _THREADS,
                "-c:a", "aac", "-b:a", "128k",
                "-movflags", "+faststart", str(target),
            )
            if done.returncode == 0:
                return target.read_bytes()
            error = done.stderr.decode(errors="replace")[-600:]
        raise RuntimeError(f"ffmpeg could not convert the video: {error}")


def schedule(job: Callable[[], None]) -> None:
    """Runs `job` after the ones already waiting. In memory: a restart drops what is waiting, and those videos stay HEVC."""
    _queue.submit(job)
