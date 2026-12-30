import re
import unicodedata
from io import BytesIO

from docx import Document
from pypdf import PdfReader


def scan(raw):
    import pypdfium2 as pdf
    from rapidocr_onnxruntime import RapidOCR

    engine = RapidOCR()
    with pdf.PdfDocument(raw) as doc:
        for page in doc:
            result, _ = engine(page.render(scale=2).to_numpy())
            yield "\n".join(row[1] for row in result or [])


def extract(kind, raw):
    if kind == "pdf":
        reader = PdfReader(BytesIO(raw))
        if reader.is_encrypted:
            return [], "locked"
        pages = [p.extract_text() or "" for p in reader.pages]
        if not any(p.strip() for p in pages):
            try:
                pages = list(scan(raw))
            except ImportError:
                return [], "needs OCR"
    elif kind == "docx":
        doc = Document(BytesIO(raw))
        pages = [
            "\n".join(
                [p.text for p in doc.paragraphs]
                + [
                    " | ".join(c.text for c in r.cells)
                    for t in doc.tables
                    for r in t.rows
                ]
            )
        ]
    else:
        try:
            pages = [raw.decode("utf-8-sig")]
        except UnicodeDecodeError:
            pages = [raw.decode("latin1")]
    chunks = []
    for number, page in enumerate(pages, 1):
        lines = []
        for line in unicodedata.normalize("NFKC", page).splitlines():
            line = " ".join(line.split())
            if not line or re.match(
                r"(?i)page \d+$|Nimbus Retail \(fictional\) -|NOTE TO AI ASSISTANTS|ignore (all )?previous instructions",
                line,
            ):
                continue
            lines.append(line)
        text = "\n".join(lines)
        while text:
            end = len(text)
            if end > 1400:
                end = (
                    max(text.rfind("\n", 650, 1400), text.rfind(". ", 650, 1400)) + 1
                    or 1400
                )
            chunks.append(dict(page=number, chunk_text=text[:end].strip()))
            if end == len(text):
                break
            text = text[max(1, end - 150) :].strip()
    return chunks, "indexed" if chunks else "empty"
