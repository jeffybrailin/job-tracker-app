"""Official program pages that were fetched and checked before registration.

A page is not stored unless its current text still contains the required phrases.
Missing deadlines stay unknown. A month without a day is not turned into a date.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

from ingest.normalize import COUNTRY_NAMES, fingerprint, infer_type
from ingest.research import academic_levels, annotate_listing, focused_page, parse_deadline, plain_page, research_fields

PROGRAMS = [
    {
        "key": "kaust-vsrp",
        "url": "https://admissions.kaust.edu.sa/study/internships",
        "organization": "KAUST",
        "organization_type": "university",
        "title": "KAUST Visiting Student Research Program",
        "must_contain": ["Visiting Student Research Program", "monthly stipend"],
    },
    {
        "key": "mitacs-globalink",
        "url": "https://www.mitacs.ca/our-programs/globalink-research-internship-students/",
        "organization": "Mitacs",
        "organization_type": "research_institute",
        "title": "Mitacs Globalink Research Internship",
        "must_contain": ["Globalink Research Internship", "undergraduate"],
    },
    {
        "key": "caltech-surf",
        "url": "https://sfp.caltech.edu/undergraduate-research/programs/surf",
        "organization": "Caltech",
        "organization_type": "university",
        "title": "Caltech SURF",
        "must_contain": ["SURF", "Undergraduate Research"],
    },
    {
        "key": "riken-ecl",
        "url": "https://www.riken.jp/en/careers/programs/index.html",
        "organization": "RIKEN",
        "organization_type": "research_institute",
        "title": "RIKEN Early Career Leaders",
        "must_contain": ["ECL Team/Unit Leaders", "July 9, 2026"],
    },
    {
        "key": "daad-rise",
        "url": "https://www.daad.de/rise/en/rise-germany/",
        "organization": "DAAD",
        "organization_type": "research_institute",
        "title": "DAAD RISE Germany",
        "must_contain": ["RISE Germany", "undergraduate"],
    },
    {
        "key": "oist-internship",
        "url": "https://www.oist.jp/admissions/research-internship/apply-research-internship",
        "organization": "OIST",
        "organization_type": "research_institute",
        "title": "OIST Research Internship",
        "must_contain": ["Research Internship", "Okinawa Institute"],
    },
    {
        "key": "epfl-e3",
        "url": "https://eee.epfl.ch/",
        "organization": "EPFL",
        "organization_type": "university",
        "title": "EPFL Excellence in Engineering",
        "must_contain": ["E3", "EPFL", "2027"],
    },
    {
        "key": "epfl-sv-summer",
        "url": "https://www.epfl.ch/schools/sv/education/summer-research-program/",
        "organization": "EPFL",
        "organization_type": "university",
        "title": "EPFL School of Life Sciences Summer Research Program",
        "must_contain": ["Summer Research", "EPFL"],
    },
    {
        "key": "eth-ssrf",
        "url": "https://ethz.ch/en/studies/non-degree-courses/summer-offers/summer-projects/ssr-fellowship.html",
        "organization": "ETH Zurich",
        "organization_type": "university",
        "title": "ETH Student Summer Research Fellowship",
        "must_contain": ["Student Summer Research Fellowship", "ETH"],
    },
    {
        "key": "iisc-ipc-srf",
        "url": "https://ipc.iisc.ac.in/summer_fellowships.php",
        "organization": "IISc",
        "organization_type": "research_institute",
        "title": "IISc IPC Summer Research Fellowship",
        "must_contain": ["Summer Research", "stipend"],
    },
    {
        "key": "utokyo-utrip",
        "url": "https://www.s.u-tokyo.ac.jp/en/utrip/",
        "organization": "University of Tokyo",
        "organization_type": "university",
        "title": "University of Tokyo UTRIP",
        "must_contain": ["UTRIP", "research internship"],
    },
    {
        "key": "iitk-surge",
        "url": "https://surge.iitk.ac.in/",
        "organization": "IIT Kanpur",
        "organization_type": "university",
        "title": "IIT Kanpur SURGE",
        "must_contain": ["SURGE", "IIT Kanpur", "internship"],
    },
    {
        "key": "cern-summer",
        "url": "https://home.cern/summer-student-programme",
        "organization": "CERN",
        "organization_type": "research_institute",
        "title": "CERN Summer Student Programme",
        "must_contain": ["Summer Student Programme", "CERN"],
    },
    {
        "key": "desy-summer",
        "url": "https://summerstudents.desy.de/",
        "organization": "DESY",
        "organization_type": "research_institute",
        "title": "DESY Summer Student Programme",
        "must_contain": ["Summer Student Programme", "DESY"],
    },
    {
        "key": "nus-soc-sri",
        "url": "https://www.comp.nus.edu.sg/programmes/pg/events/res-internship/",
        "organization": "NUS",
        "organization_type": "university",
        "title": "NUS School of Computing Summer Research Internship",
        "must_contain": ["SoC Summer Research Internship", "now open", "15th January 2027"],
    },
    {
        "key": "hkust-ug-research",
        "url": "https://summercampus.hkust.edu.hk/summer-school-ug-application",
        "organization": "HKUST",
        "organization_type": "university",
        "title": "HKUST Summer UG Research Program 2027",
        "must_contain": ["HKUST Summer UG Research Program 2027", "5 Feb 2027", "Deadline"],
    },
    {
        "key": "jncasr-srfp",
        "url": "https://srfp.aitchnu.tech/landing",
        "organization": "JNCASR",
        "organization_type": "research_institute",
        "title": "JNCASR Summer Research Fellowship Programme 2027",
        "must_contain": ["SRFP 2027 open", "Deadline: 15 Jan 2027"],
    },
    {
        "key": "ntu-global-connect",
        "url": "https://www.ntu.edu.sg/about-us/global/global-connect-fellowship",
        "organization": "NTU",
        "organization_type": "university",
        "title": "NTU Global Connect Fellowship 2027",
        "must_contain": ["Global Connect Fellowship", "Application Period: 15 Jan - 15 Feb, 2027"],
        "opens_on": "2027-01-15",
        "closes_on": "2027-02-15",
    },
    {
        "key": "ncra-vsrp",
        "url": "https://www.ncra.tifr.res.in/students/external-students/vsrp",
        "organization": "NCRA-TIFR",
        "organization_type": "research_institute",
        "title": "NCRA-TIFR Visiting Students' Research Programme",
        "must_contain": [
            "Visiting Students' Research Programme",
            "Applications for the VSRP are opened in mid-January every year",
        ],
        "opens_note": "mid-January",
        "located": {"phrase": "Pune 411007, INDIA", "city": "Pune", "country": "India"},
    },
    {
        "key": "academia-sinica-tiip",
        "url": "https://tigpsip.apps.sinica.edu.tw/index.php",
        "organization": "Academia Sinica",
        "organization_type": "research_institute",
        "title": "Taiwan International Internship Program 2027 (TIIP)",
        "must_contain": ["Taiwan International Internship Program online application, 2027", "Department of International Affairs, Academia Sinica", "LAUNCH"],
        "launch_window": True,
        "located": {"phrase": "Taiwan International Internship Program", "country": "Taiwan"},
    },
    {
        "key": "nstc-iipp",
        "url": "https://iipp.stpi.niar.org.tw/",
        "organization": "NSTC / NIAR",
        "organization_type": "research_institute",
        "title": "NSTC International Internship Pilot Program 2027",
        "must_contain": ["International Internship Pilot Program in Taiwan", "2027 NSTC", "NT$1,000", "60 to 90 days"],
        "located": {"phrase": "institutions in Taiwan", "country": "Taiwan"},
    },
    {
        "key": "nist-surf",
        "url": "https://www.nist.gov/surf",
        "organization": "NIST",
        "organization_type": "research_institute",
        "title": "NIST Summer Undergraduate Research Fellowship",
        "must_contain": ["Summer Undergraduate Research Fellowship", "NIST"],
    },
]


def program_by_key(key: str) -> dict | None:
    for program in PROGRAMS:
        if program["key"] == key:
            return program
    return None


def phrases_present(text: str, phrases: list[str]) -> bool:
    haystack = plain_page(text).lower()
    return all(phrase.lower() in haystack for phrase in phrases)


def _country_in_sentence(sentence: str) -> str | None:
    """Use a spelled-out country in the city sentence. The letters US match ordinary words."""
    found = [name for name in COUNTRY_NAMES if re.search(rf"\b{re.escape(name)}\b", sentence, re.I)]
    if len(found) == 1:
        return found[0]
    return None


def _calendar_day(value: object) -> datetime | None:
    if not isinstance(value, str) or not re.fullmatch(r"20\d{2}-\d{2}-\d{2}", value):
        return None
    try:
        return datetime.fromisoformat(value).replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _page_has_day(text: str, day: datetime) -> bool:
    month = day.strftime("%b")
    long_month = day.strftime("%B")
    patterns = (
        rf"\b{day.day}\s+{month}\.?,?\s+{day.year}\b",
        rf"\b{day.day}\s+{long_month}\s+{day.year}\b",
        rf"\b{day.year}-{day.month:02d}-{day.day:02d}\b",
        rf"\b{day.day}\s+{month}\.?\s*[-–]\s*\d{{1,2}}\s+[A-Za-z]+\.?,?\s+{day.year}\b",
    )
    return any(re.search(pattern, text, re.I) for pattern in patterns)


def _announced_window(spec: dict, text: str, now: datetime, annotated: dict) -> dict:
    """Keep a future call upcoming until a fresh page says applications are open."""
    provenance = dict(annotated.get("field_provenance") or {})
    located = spec.get("located")
    if isinstance(located, dict):
        phrase = str(located.get("phrase") or "")
        if phrase and phrase.lower() in text.lower():
            city = str(located.get("city") or "").strip()
            country = str(located.get("country") or "").strip()
            if city:
                annotated["city"] = city
                annotated["location"] = city
            if country:
                annotated["country"] = country
            provenance["location"] = phrase
    opening = _calendar_day(spec.get("opens_on"))
    closing = _calendar_day(spec.get("closes_on"))
    note = spec.get("opens_note") if isinstance(spec.get("opens_note"), str) else ""
    if note and note.lower() not in text.lower():
        note = ""
    if opening and _page_has_day(text, opening):
        annotated["program_start_date"] = opening.date().isoformat()
        provenance["opening"] = opening.date().isoformat()
    elif note:
        provenance["opening"] = "not_a_day"
        provenance["opening_note"] = note
    if closing and _page_has_day(text, closing) and not annotated.get("application_deadline"):
        annotated["application_deadline"] = closing.isoformat()
        provenance["closing"] = closing.date().isoformat()
    open_now = bool(re.search(r"\bapplications are (now )?open\b|\bapplication portal is open\b|\bapply now\b", text, re.I))
    future = opening is not None and opening > now
    arrived = opening is not None and opening <= now
    awaiting = future or (opening is None and bool(note) and not open_now) or (arrived and not open_now)
    if awaiting:
        annotated["listing_status"] = "upcoming"
        annotated["is_stale"] = False
        provenance["window"] = "announced_not_open"
        if opening:
            provenance["next_verification"] = opening.date().isoformat()
        elif note.lower() == "mid-january":
            provenance["next_verification"] = "2027-01-15"
            provenance["next_verification_note"] = "Recheck when mid-January starts. The page does not state the day, so this is not an opening date."
    elif open_now and not future and annotated.get("listing_status") not in {"closed", "expired", "removed"}:
        annotated["listing_status"] = "open"
        annotated["is_stale"] = False
        provenance["window"] = "opened_on_fresh_page"
        provenance["next_verification"] = None
    annotated["field_provenance"] = provenance
    return annotated


def _explicit_launch_window(text: str) -> tuple[datetime, datetime, str] | None:
    # A dated official application window, not generic date text or a program's running dates.
    match = re.search(
        r"\bLAUNCH\s+(20\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\s*[~–-]\s*(20\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\s+GMT([+-])([0-9]{1,2})\b", text, re.I,
    )
    if not match:
        return None
    hours = int(match.group(4))
    if hours > 14:
        return None
    offset = timezone(timedelta(hours=hours if match.group(3) == "+" else -hours))
    try:
        opens = datetime.fromisoformat(match.group(1)).replace(tzinfo=offset)
        closes = datetime.fromisoformat(match.group(2)).replace(tzinfo=offset)
    except ValueError:
        return None
    if opens >= closes or (closes - opens).days > 365:
        return None
    return opens, closes, match.group(0)

def _duration(text: str) -> str | None:
    match = re.search(
        r"\b\d+\s*(?:-|to)\s*\d+\s*months\b|\b\d+[-\s]?months?\b|\b\d+-week\b|\b\d+\s*weeks\b",
        text,
        re.I,
    )
    if not match:
        return None
    return " ".join(match.group(0).split())[:80]


def extract_program(spec: dict, raw_html: str, now: datetime, source: dict | None = None) -> dict | None:
    if not phrases_present(raw_html, spec["must_contain"]):
        return None
    text = plain_page(raw_html)
    title = spec["title"]
    opportunity_type = infer_type(title)
    if re.search(r"\binternship", text, re.I) and re.search(r"\bresearch", title, re.I):
        opportunity_type = "research_internship"
    elif re.search(r"undergraduate research", text, re.I):
        opportunity_type = "research_internship"
    elif re.search(r"\bresearch\b", title, re.I) and re.search(r"\bundergraduate\b", text, re.I):
        opportunity_type = "research_internship"
    launch = _explicit_launch_window(text) if spec.get("launch_window") else None
    if spec.get("launch_window") and launch is None:
        return None  # no dated official application window, never assert open
    deadline = parse_deadline(text)
    listing = "unverified"
    verification = "verified_source"
    provenance = {"source": spec["url"], "required_phrases": spec["must_contain"]}
    if deadline and deadline["precision"] == "day":
        when = deadline["deadline"]
        listing = "closed" if when < now else "open"
        provenance["deadline"] = deadline["evidence"]
        if when < now and re.search(r"\bcurrently open\b", text, re.I):
            verification = "needs_review"
            provenance["deadline_conflict"] = "The page says applications are open, and the stated deadline is already past."
    elif deadline and deadline["precision"] == "rolling":
        listing = "open"
        provenance["deadline_state"] = "rolling"
    city = "Not stated"
    country = None
    for place in ("Geneva", "Thuwal", "Pasadena", "Okinawa", "Tokyo", "Wako", "Lausanne", "Zurich", "Singapore", "Hong Kong", "Bengaluru"):
        match = re.search(rf"\b{place}\b", text, re.I)
        if not match:
            continue
        city = place
        window = text[match.start() : match.start() + 100].replace("\n", " ")
        country = _country_in_sentence(window)
        break
    year = None
    if launch:
        year = str(launch[1].year)
    elif deadline and deadline.get("deadline") is not None:
        year = str(deadline["deadline"].year)
    else:
        year_match = re.search(r"\b(20\d{2})\b", " ".join(spec["must_contain"]))
        year = year_match.group(1) if year_match else None
    cycle = year or "undated"
    external_id = f"official:{spec['key']}:{cycle}"
    row = {
        "external_id": external_id,
        "company": spec["organization"],
        "title": title[:180],
        "location": city if city != "Not stated" else spec["organization"],
        "apply_url": spec["url"],
        "source_ats": "official_page",
        "description_snippet": " ".join(text.split())[:700],
        "posted_at": now.isoformat(),
        "is_stale": listing == "closed",
        "role_category": "Not stated",
        "experience_band": "Not stated",
        "city": city,
        "company_type": "University" if spec["organization_type"] == "university" else "Research institute",
        "source_portal": "Official program page",
        "freshness_status": "Fresh (<7d)",
        "opportunity_type": opportunity_type,
        "country": country,
        "official_source_url": spec["url"],
        "listing_status": listing,
        "verification_status": verification,
        "content_fingerprint": fingerprint(spec["organization"], title, city, cycle),
        "last_verified_at": now.isoformat(),
        "organization_type": spec["organization_type"],
        "field_provenance": provenance,
    }
    duration = _duration(text)
    if duration:
        row["duration_text"] = duration
    if source:
        if source.get("id"):
            row["source_id"] = source["id"]
        if source.get("organization_id"):
            row["organization_id"] = source["organization_id"]
    row["country"] = country
    annotated = annotate_listing(row, text, now)
    focus = focused_page(text, spec["must_contain"])
    annotated["description_snippet"] = " ".join(focus.split())[:700]
    annotated["research_fields"] = research_fields(focus)
    levels = academic_levels(text) or academic_levels(focus)
    annotated["education_level"] = ", ".join(levels)[:80] if levels else None
    if listing == "closed":
        annotated["listing_status"] = "closed"
        annotated["is_stale"] = True
    elif listing == "unverified" and annotated.get("listing_status") == "open" and not (deadline and deadline["precision"] == "rolling"):
        annotated["listing_status"] = "unverified"
        annotated["is_stale"] = False
    future = bool(deadline and deadline.get("precision") == "day" and deadline.get("deadline") is not None and deadline["deadline"] >= now)
    rolling = bool(deadline and deadline.get("precision") == "rolling")
    closed_window = re.search(
        r"\b(application portal[^.]{0,40}is closed|applications are now closed|applications are closed)\b",
        text,
        re.I,
    )
    if closed_window and not future and not rolling:
        annotated["listing_status"] = "closed"
        annotated["is_stale"] = True
        provenance = dict(annotated.get("field_provenance") or {})
        provenance["window"] = "explicitly_closed"
        annotated["field_provenance"] = provenance
    annotated = _announced_window(spec, text, now, annotated)
    if launch:
        opens, closes, evidence = launch
        state = "upcoming" if now < opens else "closed" if now > closes else "open"
        # If a contradictory closure appears during the announced dates, require review.
        if closed_window and state == "open":
            state = "unverified"
            annotated["verification_status"] = "needs_review"
        annotated["listing_status"] = state
        annotated["availability_state"] = state if state != "unverified" else "requires_manual"
        annotated["is_stale"] = state == "closed"
        annotated["application_deadline"] = closes.astimezone(timezone.utc).isoformat()
        annotated["deadline_timezone"] = "UTC" + closes.strftime("%z")
        annotated["opportunity_type"] = "research_internship"
        annotated["field_provenance"] = {**(annotated.get("field_provenance") or {}), "deadline": evidence, "window": "explicit_application_window"}
    if spec.get("key") == "nstc-iipp":
        annotated["opportunity_type"] = "research_internship"
        # Exact source wording establishes daily amount, not a monthly stipend or full funding.
        if re.search(r"daily subsidy of NT\$1,000", text, re.I):
            annotated.update({"compensation_type": "stipend_provided", "stipend_min": 1000, "stipend_max": 1000, "compensation_currency": "TWD", "compensation_period": "daily", "funding_details": "Daily subsidy of NT$1,000 for 60–90 days."})
            annotated["duration_text"] = "60–90 days"
    if annotated.get("listing_status") == "upcoming":
        annotated["availability_state"] = "upcoming"
    elif annotated.get("listing_status") == "open":
        annotated["availability_state"] = "open"
    elif annotated.get("listing_status") == "closed":
        annotated["availability_state"] = "closed"
    return annotated
