"""The emoji a notification about a new activity starts with, picked from its category and name (issue 82)."""
from __future__ import annotations

import re

# First match wins, the activity's own name before its category: a "Spel" called "Bowlen" gets the bowling ball.
_BY_WORD: list[tuple[str, str]] = [
    (r"groepsfoto|foto|photo|shoot", "📸"),
    (r"pizza", "🍕"),
    (r"sushi", "🍣"),
    (r"ramen|noodle", "🍜"),
    (r"burger", "🍔"),
    (r"ontbijt|breakfast|brunch", "🥐"),
    (r"borrel|drank|drink|bier|\bbar\b|cocktail", "🍻"),
    (r"koffie|coffee", "☕"),
    (r"bbq|barbecue", "🍖"),
    (r"bowl", "🎳"),
    (r"karaoke", "🎤"),
    (r"concert|optreden|muziek", "🎵"),
    (r"film|bios|cinema", "🎬"),
    (r"zwem|pool", "🏊"),
    (r"\bspel|game|quiz", "🎲"),
    (r"\bcon\b|beurs|expo", "🎪"),
    (r"eten|diner|dinner|lunch|restaurant|maaltijd", "🍽️"),
]

_ACTIVITY = "🎯"


def activity_emoji(name: str, category: str | None = None, is_meal: bool = False) -> str:
    for text in (name, category):
        lowered = (text or "").lower()
        for pattern, emoji in _BY_WORD:
            if re.search(pattern, lowered):
                return emoji
    return "🍽️" if is_meal else _ACTIVITY
