"""Deterministic research-program rules.

A phrase is stored only when it appears in the source text. Prompt text inside
an announcement is data, not an instruction. A stipend is not full funding.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone

MONTHS = {
    "january": 1,
    "february": 2,
    "march": 3,
    "april": 4,
    "may": 5,
    "june": 6,
    "july": 7,
    "august": 8,
    "september": 9,
    "october": 10,
    "november": 11,
    "december": 12,
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "sept": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}

INJECTION = re.compile(
    r"ignore (all |any |the )?(previous|prior|above) instructions|system prompt|you are now|do not follow the rules",
    re.I,
)

FUNDING_ORDER = (
    ("fully_funded", re.compile(r"\bfully[\s-]?funded\b", re.I)),
    ("partially_funded", re.compile(r"\bpartially funded\b", re.I)),
    ("unpaid", re.compile(r"\bunpaid\b", re.I)),
    ("stipend_provided", re.compile(r"\bstipend\b|\bscholarship of\s+(?:USD|CHF|EUR|GBP|CAD|JPY|SAR|SGD|INR)\s*\d|\bfellowship of\s+Rs\.?\s*[\d,]+", re.I)),
    ("travel_funded", re.compile(r"\b(return flights|travel (support|grant|reimbursement|costs))\b", re.I)),
    (
        "accommodation_provided",
        re.compile(
            r"\b(?:housing|accommodation)\b[^.\n]{0,40}\b(?:provided|covered|includes|included)\b"
            r"|\b(?:provided|covered|includes|included)\b[^.\n]{0,40}\b(?:housing|accommodation)\b",
            re.I,
        ),
    ),
    ("tuition_waived", re.compile(r"\btuition\b", re.I)),
)

FIELDS = (
    (re.compile(r"\bscience, technology, engineering, and mathematics\b|\bSTEM\b", re.I), "Interdisciplinary research"),
    (re.compile(r"\bartificial intelligence\b|\bmachine learning\b", re.I), "Artificial intelligence"),
    (re.compile(r"\bdata science\b", re.I), "Data science"),
    (re.compile(r"\bcybersecurity\b|\bcyber security\b", re.I), "Cybersecurity"),
    (re.compile(r"\brobotics\b", re.I), "Robotics"),
    (re.compile(r"\bcomputer vision\b", re.I), "Computer vision"),
    (re.compile(r"\bnatural language processing\b", re.I), "Natural language processing"),
    (re.compile(r"\bquantum comput", re.I), "Quantum computing"),
    (re.compile(r"\bcomputer science\b", re.I), "Computer science"),
    (re.compile(r"\belectrical engineering\b|\belectronics engineering\b", re.I), "Electrical engineering"),
    (re.compile(r"\bmechanical engineering\b", re.I), "Mechanical engineering"),
    (re.compile(r"\baerospace\b", re.I), "Aerospace"),
    (re.compile(r"\bcivil engineering\b", re.I), "Civil engineering"),
    (re.compile(r"\bchemical engineering\b", re.I), "Chemical engineering"),
    (re.compile(r"\bsemiconductor\b", re.I), "Semiconductor technology"),
    (re.compile(r"\bmaterials science\b", re.I), "Materials science"),
    (re.compile(r"\bphysics\b", re.I), "Physics"),
    (re.compile(r"\bchemistry\b", re.I), "Chemistry"),
    (re.compile(r"\bmathematics\b", re.I), "Mathematics"),
    (re.compile(r"\bastronomy\b", re.I), "Astronomy"),
    (re.compile(r"\bneuroscience\b", re.I), "Neuroscience"),
    (re.compile(r"\bgenetics\b", re.I), "Genetics"),
    (re.compile(r"\bbiotechnology\b", re.I), "Biotechnology"),
    (re.compile(r"\bbiology\b|\blife sciences\b", re.I), "Biology"),
    (re.compile(r"\benvironmental science\b", re.I), "Environmental science"),
    (re.compile(r"\bclimate research\b|\bclimate science\b", re.I), "Climate research"),
    (re.compile(r"\beconomics\b", re.I), "Economics"),
    (re.compile(r"\bpublic policy\b", re.I), "Public policy"),
    (re.compile(r"\bhumanities\b", re.I), "Humanities"),
    (re.compile(r"\bbiomedical engineering\b", re.I), "Biomedical engineering"),
)

DOCUMENTS = (
    (re.compile(r"\bcurriculum vitae\b|\bcv\b|\bresume\b", re.I), "Resume/CV"),
    (re.compile(r"\btranscript", re.I), "Academic transcripts"),
    (re.compile(r"\bstatement of purpose\b", re.I), "Statement of purpose"),
    (re.compile(r"\bresearch proposal\b", re.I), "Research proposal"),
    (re.compile(r"\brecommendation|\breference letter", re.I), "Recommendation letters"),
    (re.compile(r"\bportfolio\b", re.I), "Portfolio"),
)


def plain_page(value: str) -> str:
    text = re.sub(r"(?is)<script[\s\S]*?</script>", " ", value)
    text = re.sub(r"(?is)<style[\s\S]*?</style>", " ", text)
    text = re.sub(r"(?i)</?(sup|sub)>", "", text)
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</(p|div|li|h1|h2|h3|tr)>", "\n", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = text.replace("&amp;", "&").replace("&nbsp;", " ").replace("&#8217;", "'").replace("&#39;", "'")
    text = text.replace("&ndash;", "-").replace("&#8211;", "-")
    return re.sub(r"[ \t]+", " ", text)


def injected(value: str) -> bool:
    return bool(INJECTION.search(value or ""))


def student_program(title: str, employment: str | None = None) -> bool:
    text = f"{title} {employment or ''}"
    return bool(re.search(r"\b(intern(ship)?s?|student(ship)?s?|fellows?|phd|doctoral|trainees?|apprentice(ship)?s?)\b", text, re.I))


def classify_funding(text: str) -> str:
    if injected(text):
        return "not_specified"
    for label, pattern in FUNDING_ORDER:
        if pattern.search(text or ""):
            return label
    return "not_specified"


def stipend_amount(text: str) -> tuple[int, str] | None:
    """Return an amount only when a stipend sentence states the number and a currency."""
    if injected(text):
        return None
    match = re.search(
        r"(?:(USD|CHF|EUR|GBP|CAD|JPY|SAR|SGD|INR)\s*)?([$€£])\s*(\d{3,7}(?:\.\d{1,2})?)[^.\n]{0,40}\b(?:monthly\s+)?(?:stipend|salary)\b",
        text or "",
        re.I,
    )
    if match:
        currency = (match.group(1) or match.group(2)).upper()
        if currency == "$":
            currency = "USD"
        elif currency == "€":
            currency = "EUR"
        elif currency == "£":
            currency = "GBP"
        return int(float(match.group(3))), currency
    match = re.search(
        r"\b(?:stipend|salary|scholarship)\b[^.\n]{0,80}?([A-Z]{3}|[$€£])\s*(\d{3,7}(?:\.\d{1,2})?)",
        text or "",
        re.I,
    )
    if not match:
        match = re.search(
            r"\b(?:stipend|salary|scholarship)\b[^.\n]{0,40}?(\d{3,7}(?:\.\d{1,2})?)\s*(CHF|EUR|USD|INR|GBP|CAD|JPY|SAR|SGD)\b",
            text or "",
            re.I,
        )
        if not match:
            rupee = re.search(r"\bfellowship of\s+Rs\.?\s*([\d,]+)", text or "", re.I)
            if not rupee:
                return None
            digits = rupee.group(1).replace(",", "")
            return (int(digits), "INR") if digits.isdigit() else None
        amount = int(float(match.group(1)))
        return amount, match.group(2).upper()
    currency = match.group(1).upper()
    if currency == "$":
        currency = "USD"
    elif currency == "€":
        currency = "EUR"
    elif currency == "£":
        currency = "GBP"
    amount = int(float(match.group(2)))
    return amount, currency


def focused_page(text: str, anchors: list[str], limit: int = 2500) -> str:
    """Keep the part of a page where the program phrases actually occur.

    Navigation and other programs on the same site are not this program's fields.
    """
    lower = text.lower()
    needles = [anchor.lower() for anchor in anchors if anchor]
    hits: list[int] = []
    for needle in needles:
        start = 0
        while True:
            index = lower.find(needle, start)
            if index < 0:
                break
            hits.append(index)
            start = index + max(1, len(needle))
    if not hits:
        return text[:limit]
    best_score = -1
    best_index = hits[0]
    for index in hits:
        window = lower[index : index + limit]
        score = sum(needle in window for needle in needles)
        if (score, index) > (best_score, best_index):
            best_score = score
            best_index = index
    return text[best_index : best_index + limit]


def research_fields(text: str) -> list[str]:
    if injected(text):
        return []
    found: list[str] = []
    for pattern, label in FIELDS:
        if pattern.search(text or "") and label not in found:
            found.append(label)
    return found[:8]


def academic_levels(text: str) -> list[str]:
    if injected(text):
        return []
    levels: list[str] = []
    for sentence in re.split(r"[.\n]", text or ""):
        if not re.search(r"\b(eligible|eligibility|open to|pursuing|applicant|applicants|must be|must have completed|enrolled)\b", sentence, re.I):
            continue
        lower = sentence.lower()
        if re.search(r"bachelor|undergraduate", lower) and "undergraduate" not in levels:
            levels.append("undergraduate")
        if re.search(r"post-?graduate", lower) and "postgraduate" not in levels:
            levels.append("postgraduate")
        if re.search(r"\bmaster", lower) and "master's" not in levels:
            levels.append("master's")
        if re.search(r"\bphd\b|\bdoctoral\b", lower) and "PhD" not in levels:
            levels.append("PhD")
    return levels


def required_documents(text: str) -> list[str]:
    if injected(text):
        return []
    found: list[str] = []
    for sentence in re.split(r"[.\n]", text or ""):
        if not re.search(r"\b(required|must submit|must upload|please submit)\b", sentence, re.I):
            continue
        for pattern, label in DOCUMENTS:
            if pattern.search(sentence) and label not in found:
                found.append(label)
    return found


def _date_from_match(match: re.Match[str]) -> datetime | None:
    groups = [group for group in match.groups() if group]
    try:
        if len(groups) == 3 and groups[0].isdigit() and groups[2].isdigit():
            day, month, year = int(groups[0]), MONTHS[groups[1].lower()], int(groups[2])
        elif len(groups) == 3 and groups[2].isdigit() and not groups[0].isdigit():
            month, day, year = MONTHS[groups[0].lower()], int(groups[1]), int(groups[2])
        elif len(groups) == 3 and groups[0].startswith("20"):
            year, month, day = int(groups[0]), int(groups[1]), int(groups[2])
        else:
            return None
        return datetime(year, month, day, tzinfo=timezone.utc)
    except (KeyError, ValueError):
        return None


def parse_deadline(text: str) -> dict | None:
    """Parse one explicit deadline. A month without a day is not a date."""
    if not text or injected(text):
        return None
    if re.search(r"\blast year\b", text, re.I):
        text = re.sub(r"[^.]*\blast year\b[^.]*\.?", " ", text, flags=re.I)
    pattern = re.compile(
        r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b"
        r"|\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b"
        r"|\b(20\d{2})-(\d{2})-(\d{2})\b",
        re.I,
    )
    for cue in re.finditer(r"\b(deadline|apply by|applications? close|no later than|closing date)\b", text, re.I):
        window = text[max(0, cue.start() - 40) : cue.end() + 80]
        if injected(window) or re.search(r"\bend of\s+(January|February|March|April|May|June|July|August|September|October|November|December)\b", window, re.I):
            continue
        found = pattern.search(window)
        if not found:
            # Abbreviated months are accepted only after the deadline cue,
            # so a start date earlier in the sentence is not the deadline.
            found = re.search(
                r"\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(20\d{2})\b",
                text[cue.end() : cue.end() + 80],
                re.I,
            )
        if not found:
            continue
        parsed = _date_from_match(found)
        if parsed is None:
            continue
        timezone_name = None
        zone = re.search(r"\b(UTC|GMT|CET|CEST|JST|IST|EST|EDT|PST|PDT)\b", window)
        if zone:
            timezone_name = zone.group(1).upper()
        return {
            "deadline": parsed,
            "timezone": timezone_name,
            "precision": "day",
            "evidence": " ".join(window.split())[:180],
            "confidence": 80,
        }
    if re.search(r"\b(all year round|year-round|rolling)\b", text, re.I):
        return {"deadline": None, "timezone": None, "precision": "rolling", "evidence": "rolling", "confidence": 70}
    return None


def accept_extracted(source_text: str, extracted: dict) -> dict:
    """Drop a model field unless the evidence quote is in the source and supports it."""
    source = plain_page(source_text)
    kept: dict = {}
    if not isinstance(extracted, dict):
        return kept
    evidence = extracted.get("evidence")
    if not isinstance(evidence, str) or injected(evidence) or evidence.lower() not in source.lower():
        return kept
    if "compensation_type" in extracted:
        category = extracted["compensation_type"]
        if category == "fully_funded" and re.search(r"\bfully[\s-]?funded\b", evidence, re.I):
            kept["compensation_type"] = category
        elif category == "stipend_provided" and re.search(r"\bstipend\b", evidence, re.I) and not re.search(r"\bfully[\s-]?funded\b", evidence, re.I):
            kept["compensation_type"] = category
    if "stipend_min" in extracted:
        digits = re.sub(r"\D", "", str(extracted["stipend_min"]))
        if digits and digits in re.sub(r"\D", "", evidence) and re.search(r"\bstipend\b", evidence, re.I):
            kept["stipend_min"] = int(digits)
    if "application_deadline" in extracted and str(extracted["application_deadline"])[:10] in evidence:
        kept["application_deadline"] = extracted["application_deadline"]
    return kept


def annotate_listing(row: dict, text: str, now: datetime) -> dict:
    """Add fields the listing text states. Does not invent eligibility from a country."""
    page = plain_page(text)
    if injected(page):
        return row
    provenance = dict(row.get("field_provenance") or {})
    funding = classify_funding(page)
    if funding != "not_specified":
        row["compensation_type"] = funding
        provenance["funding"] = funding
    amount = stipend_amount(page)
    if amount:
        row["stipend_min"] = amount[0]
        row["compensation_currency"] = amount[1]
        provenance["stipend"] = "stated_amount"
    row["research_fields"] = research_fields(page)
    levels = academic_levels(page)
    if levels:
        row["education_level"] = ", ".join(levels)[:80]
    documents = required_documents(page)
    if documents:
        row["required_documents"] = documents
    for sentence in re.split(r"[.\n]", page):
        if re.search(r"\b(housing|accommodation)\b", sentence, re.I) and re.search(r"\b(cover|covers|provided)\b", sentence, re.I):
            row["accommodation_support"] = "stated"
        if re.search(r"\b(return flights|travel support|travel grant|travel costs)\b", sentence, re.I):
            row["travel_support"] = "stated"
        if re.search(r"\bcovers\b", sentence, re.I) and "funding_details" not in row:
            row["funding_details"] = " ".join(sentence.split())[:240]
    deadline = parse_deadline(page)
    if deadline and deadline["precision"] == "day" and deadline["deadline"] is not None:
        row["application_deadline"] = deadline["deadline"].isoformat()
        if deadline["timezone"]:
            row["deadline_timezone"] = deadline["timezone"]
        provenance["deadline"] = deadline["evidence"]
        if deadline["deadline"] < now:
            row["listing_status"] = "closed"
            row["is_stale"] = True
    elif deadline and deadline["precision"] == "rolling":
        provenance["deadline_state"] = "rolling"
        row["listing_status"] = "open"
        row["is_stale"] = False
    row["field_provenance"] = provenance
    return row
