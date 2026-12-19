FALLBACK_MODELS = (
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemma-4-31b-it",
    "gemini-flash-latest",
    "gemini-2.5-flash",
)


def get_fallback_models(configured_model: str, active_model: str) -> list[str]:
    candidates = dict.fromkeys((configured_model, *FALLBACK_MODELS))
    return [model for model in candidates if model and model != active_model]


def is_model_fallback_error(error: Exception) -> bool:
    status = getattr(error, "status", None)
    if status is None:
        status = getattr(error, "status_code", None)
    if status is None:
        status = getattr(error, "code", None)
    if str(status) in ("404", "429"):
        return True

    details = str(error).upper()
    if "NOT_FOUND" in details or "RESOURCE_EXHAUSTED" in details:
        return True
    if any(term in details for term in ("QUOTA", "RATE LIMIT", "RATE_LIMIT")):
        return True
    return (
        str(status) == "400"
        and ("MODEL" in details or "FUNCTION CALLING" in details)
    )
