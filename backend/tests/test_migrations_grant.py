"""A table made by a migration must be granted to service_role, or the backend gets "permission denied" on it."""
import re
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[2] / "db" / "migrations"
FIRST_CHECKED = (2, 42)  # the first migration that made a table the backend uses with its own grant


def _version(path: Path):
    m = re.match(r"migration_v(\d+)\.(\d+)", path.name)
    return (int(m.group(1)), int(m.group(2))) if m else None


def test_every_new_table_is_granted_to_the_service_role():
    missing = []
    for path in sorted(MIGRATIONS.glob("migration_v*.sql")):
        version = _version(path)
        if not version or version < FIRST_CHECKED:
            continue
        sql = path.read_text(encoding="utf-8")
        for table in re.findall(r"CREATE TABLE(?: IF NOT EXISTS)?\s+(\w+)", sql, flags=re.I):
            if not re.search(rf"GRANT\s+[\w, ]+\s+ON\s+(?:public\.)?{table}\b[^;]*TO\s+service_role", sql, flags=re.I):
                missing.append(f"{path.name}: {table}")
    assert not missing, f"no GRANT to service_role for: {missing}"
