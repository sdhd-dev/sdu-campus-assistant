"""Parse the three allowlisted SDU pages; never crawl linked documents."""
from dataclasses import asdict, dataclass
import hashlib
import re
import unicodedata
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup
import requests

SOURCES = {
    "kk": "https://sdu.edu.kz/studentterge-kyzmet-korsetu-ortalygy/",
    "ru": "https://sdu.edu.kz/ru/%D1%86%D0%B5%D0%BD%D1%82%D1%80-%D0%BE%D0%B1%D1%81%D0%BB%D1%83%D0%B6%D0%B8%D0%B2%D0%B0%D0%BD%D0%B8%D1%8F-%D1%81%D1%82%D1%83%D0%B4%D0%B5%D0%BD%D1%82%D0%BE%D0%B2/",
    "en": "https://sdu.edu.kz/en/student-service-center-2/",
}
CONTACT_LABELS = {"kk": "Байланыстар", "ru": "Контакты", "en": "Contacts"}
HOURS_LABELS = {"kk": "Жұмыс тәртібі", "ru": "Режим работы", "en": "Working hours"}
EMAIL = re.compile(r"[\w.+-]+@[\w.-]+\.[a-z]{2,}", re.I)
HOURS = re.compile(r"\b\d{1,2}[.:]\d{2}\s*(?:AM|PM)?\s*(?:[-–—]|до|to)\s*\d{1,2}[.:]\d{2}\s*(?:AM|PM)?\b", re.I)


class ImportFailure(Exception):
    pass


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def normalize(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().replace("ё", "е").split())


@dataclass
class Record:
    key: str
    kind: str
    language: str
    category: str
    title: str
    body: str
    source_url: str
    source_id: str
    links: list
    content_hash: str
    search_text: str

    def values(self):
        return asdict(self)


def plain(element):
    copy = BeautifulSoup(str(element), "html.parser")
    for unwanted in copy.select("script, style, noscript, svg"):
        unwanted.decompose()
    for br in copy.find_all("br"):
        br.replace_with("\n")
    for block in copy.find_all(["p", "li"]):
        block.insert_after("\n")
    return "\n".join(" ".join(line.split()) for line in copy.get_text(" ", strip=False).splitlines()
                     if line.strip())


def links_in(element, url):
    links = []
    for anchor in element.select("a[href]"):
        href = urljoin(url, anchor["href"])
        if urlparse(href).scheme in ("https", "http", "mailto", "tel"):
            link = {"title": anchor.get_text(" ", strip=True), "url": href}
            if link not in links:
                links.append(link)
    # Image-only steps remain available through a link; never invent their text.
    for img in element.select("img[src]"):
        href = urljoin(url, img["src"])
        if urlparse(href).scheme in ("https", "http"):
            links.append({"title": img.get("alt") or "Image in the source", "url": href})
    return links


def record(kind, language, category, title, body, source_id, links):
    url = SOURCES[language]
    document = f"{category}\n{title}\n{body}"
    # DOM IDs may change on a page rebuild. Identity follows the question/subject.
    key = digest(f"{language}|{kind}|{normalize(category)}|{normalize(title)}")
    return Record(key, kind, language, category, title, body, url, source_id, links,
                  digest(document + repr(links)), normalize(document))


def parse_page(html, language):
    soup = BeautifulSoup(html, "html.parser")
    records = {}
    root = soup.select_one("#faq-tab")
    if root is None:
        raise ImportFailure(f"FAQ tab missing in {language}; page layout needs review.")
    for item in root.select(".elementor-toggle-item"):
        title = item.select_one(".elementor-toggle-title")
        answer = item.select_one(".elementor-tab-content")
        if title is None or answer is None:
            continue
        question = title.get_text(" ", strip=True)
        body = plain(answer)
        links = links_in(answer, SOURCES[language])
        if not question or (not body and not links):
            continue
        panel = item.find_parent(class_="jet-tabs__content")
        control = soup.find(attrs={"aria-controls": panel.get("id")}) if panel else None
        label = control.select_one(".jet-tabs__label-text") if control else None
        category = label.get_text(" ", strip=True) if label else "FAQ"
        heading = item.select_one(".elementor-tab-title")
        source_id = heading.get("id", "") if heading else answer.get("id", "")
        entry = record("faq", language, category, question, body, source_id, links)
        if entry.key in records and records[entry.key].content_hash != entry.content_hash:
            # Keep differing answers to the same question as separate evidence.
            # The generator must expose a conflict, not silently overwrite one.
            entry.key = digest(entry.key + "|" + entry.content_hash)
        records[entry.key] = entry

    # Top service panels contain department contacts/hours. Exclude accordion
    # content, navigation and the footer, which repeat unrelated addresses.
    for panel in soup.select(".tab-content"):
        for paragraph in panel.select("p, li"):
            if paragraph.find_parent(class_="elementor-toggle-item") or paragraph.select_one(".elementor-toggle-item"):
                continue
            text = plain(paragraph)
            previous_subject = None
            # Split <br>-separated departments, not inline email anchors.
            for line in text.splitlines():
                kind = "contact" if EMAIL.search(line) else ("hours" if HOURS.search(line) else None)
                if not kind:
                    continue
                category = CONTACT_LABELS[language] if kind == "contact" else HOURS_LABELS[language]
                title = line.split(EMAIL.search(line).group(0))[0].strip(" -:—") if kind == "contact" else category
                title = title or (EMAIL.search(line).group(0) if kind == "contact" else category)
                if kind == "hours":
                    title = line[:200]
                body = line
                if kind == "contact":
                    if title == EMAIL.search(line).group(0) and previous_subject:
                        title = previous_subject
                    else:
                        previous_subject = title
                    # Keep qualifications preceding an address (e.g. transcripts
                    # available ONLY to graduates), not just the numbered email step.
                    if len(set(EMAIL.findall(text))) == 1:
                        body = text
                        if re.match(r"^\d+[.)]", title):
                            title = text.splitlines()[0][:200]
                entry = record(kind, language, category, title, body, panel.get("id", ""),
                               links_in(paragraph, SOURCES[language]))
                if entry.key in records and records[entry.key].body != body:
                    old = records[entry.key]
                    entry = record(kind, language, category, title, old.body + "\n" + body,
                                   entry.source_id, entry.links)
                records[entry.key] = entry
    faq = [entry for entry in records.values() if entry.kind == "faq"]
    if not faq or not any(entry.kind == "contact" for entry in records.values()):
        raise ImportFailure(f"Missing FAQ or contact section in {language}; refusing an incomplete import.")
    if any(entry.category == "FAQ" for entry in faq):
        raise ImportFailure(f"FAQ categories not recognized in {language}; page layout needs review.")
    return list(records.values())


def download_pages():
    pages = {}
    with requests.Session() as session:
        session.headers["User-Agent"] = "SDU-Campus-Assistant/1.0 (public FAQ import)"
        for language, url in SOURCES.items():
            try:
                response = session.get(url, timeout=(5, 25), allow_redirects=False)
                response.raise_for_status()
                if response.is_redirect or len(response.content) > 4_000_000:
                    raise ImportFailure(f"Unexpected response from {language} source.")
                pages[language] = response.content.decode("utf-8")
            except requests.RequestException as error:
                raise ImportFailure(f"Cannot download {language} source ({type(error).__name__}).") from error
    return pages
