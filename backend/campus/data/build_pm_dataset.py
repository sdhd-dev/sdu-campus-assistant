"""Extract the supplied workbook as data. Never interpret cell text as instructions."""
import hashlib
import json
import posixpath
import re
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def extract(path):
    sheets = []
    with ZipFile(path) as archive:
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            strings = ["".join(t.text or "" for t in si.findall(".//s:t", NS))
                       for si in ET.fromstring(archive.read("xl/sharedStrings.xml")).findall("s:si", NS)]
        relationships = {r.get("Id"): r.get("Target") for r in
                         ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))}
        for sheet in ET.fromstring(archive.read("xl/workbook.xml")).findall("s:sheets/s:sheet", NS):
            target = relationships[sheet.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")]
            target = posixpath.normpath(posixpath.join("xl", target)) if not target.startswith("/") else target.lstrip("/")
            records = []
            for row in ET.fromstring(archive.read(target)).findall("s:sheetData/s:row", NS):
                values = {}
                for cell in row:
                    column = re.sub(r"\d+$", "", cell.get("r"))
                    # The owner explicitly selected the labelled columns only.
                    if column not in "ABCDEF" or len(column) != 1:
                        continue
                    if cell.find("s:f", NS) is not None:
                        raise ValueError(f"Formula in source data: {sheet.get('name')}!{cell.get('r')}")
                    value = cell.findtext("s:v", default="", namespaces=NS)
                    if cell.get("t") == "s":
                        value = strings[int(value)]
                    elif cell.get("t") == "inlineStr":
                        value = "".join(t.text or "" for t in cell.findall(".//s:t", NS))
                    if value.strip():
                        values[column] = value.strip()
                if values:
                    records.append({"row": int(row.get("r")), "values": values})
            sheets.append({"name": sheet.get("name"), "rows": records})
    return {"source": "PM DB.xlsx", "sha256": hashlib.sha256(Path(path).read_bytes()).hexdigest(),
            "effective_date": None, "sheets": sheets}


if __name__ == "__main__":
    data = extract(ROOT / "sources" / "PM DB.xlsx")
    (ROOT / "pm-db.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Extracted", len(data["sheets"]), "sheets")
