"""How a member's name is written down and compared. Sign-ups, seats and debts are stored by name, so two names that look
the same on a screen must count as the same name."""
from __future__ import annotations

import re
import unicodedata

# Cyrillic and Greek letters that look exactly like a Latin one.
_LOOKALIKES = str.maketrans("аеорсухіјѕһԁոαορυνκτι", "aeopcyxijshdnaopuvkti")
# What the app itself says instead of a name.
RESERVED = frozenset({"jij", "jou", "iedereen", "niemand"})
MAX_LENGTH = 40
MAX_ALIASES = 30


def clean_name(raw: str) -> str:
    """One kind of space, and nothing that cannot be seen."""
    text = "".join(ch for ch in unicodedata.normalize("NFC", raw) if unicodedata.category(ch) not in ("Cf", "Cc") or ch.isspace())
    return re.sub(r"\s+", " ", text).strip()


def name_key(raw: str) -> str:
    """Two names with the same key are the same name to whoever reads them."""
    return unicodedata.normalize("NFKC", clean_name(raw)).casefold().translate(_LOOKALIKES)


def clean_aliases(names: list[str]) -> list[str]:
    """Without blanks and doubles. Too many, or one too long, is refused."""
    cleaned = list(dict.fromkeys(c for n in names if (c := clean_name(n))))
    if len(cleaned) > MAX_ALIASES:
        raise ValueError(f"Je kunt maximaal {MAX_ALIASES} bijnamen hebben.")
    if any(len(n) > MAX_LENGTH for n in cleaned):
        raise ValueError(f"Een bijnaam mag maximaal {MAX_LENGTH} tekens bevatten.")
    return cleaned
