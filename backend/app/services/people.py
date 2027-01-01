"""Names as they are stored, to the member they stand for."""
from __future__ import annotations

from collections.abc import Callable, Iterable


def current_name(profiles: Iterable[dict]) -> Callable[[str], str]:
    """A stored name to the name its owner has now: an older name or a Discord username is the same person. A name
    nobody (or more than one member) goes by stays as it is. The rule is the one of `_own_names` in dependencies.py."""
    rows = list(profiles)
    current = {p["name"] for p in rows if p.get("name")}
    owners: dict[str, set[str]] = {}
    for p in rows:
        for other in (p.get("discord_username"), *(p.get("aliases") or [])):
            if other and other not in current:
                owners.setdefault(other, set()).add(p["name"])

    def resolve(name: str) -> str:
        found = owners.get(name) if name not in current else None
        return next(iter(found)) if found and len(found) == 1 else name

    return resolve
