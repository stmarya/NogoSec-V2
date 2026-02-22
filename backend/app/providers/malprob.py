def malprob_link(hash_value: str) -> dict:
    return {
        "provider": "malprob",
        "ok": False,
        "score": 0.0,
        "verdict": "unknown",
        "link": f"https://malprob.com/search?query={hash_value}",
        "raw": {"info": "link only"},
    }
