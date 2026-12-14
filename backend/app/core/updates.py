def build_updates(body, nullable_fields: set[str] | None = None) -> dict:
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
