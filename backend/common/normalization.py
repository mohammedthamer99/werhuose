ARABIC_TRANSLATION = str.maketrans(
    {
        "أ": "ا",
        "إ": "ا",
        "آ": "ا",
        "ى": "ي",
        "ة": "ه",
    }
)


def ar_normalize(value: str | None) -> str:
    return (value or "").upper().translate(ARABIC_TRANSLATION)
