import re
import unicodedata
from io import BytesIO

from docx import Document
from pypdf import PdfReader


def scan(raw, missing):
    import pypdfium2 as pdf
    from rapidocr_onnxruntime import RapidOCR

    engine = RapidOCR()
    with pdf.PdfDocument(raw) as doc:
        for index in missing:
            page = doc[index]
            bitmap = page.render(scale=2)
            result, _ = engine(bitmap.to_numpy())
            yield "\n".join(row[1] for row in result or [])


def extract(kind, raw):
    status = "indexed"
    if kind == "pdf":
        reader = PdfReader(BytesIO(raw))
        if reader.is_encrypted:
            return [], "locked"
        pages = [p.extract_text() or "" for p in reader.pages]
        missing = [i for i, p in enumerate(pages) if not p.strip()]
        if missing:
            try:
                for i, text in zip(missing, scan(raw, missing), strict=True):
                    pages[i] = text
            except Exception:
                # Preserve readable pages and retry missing OCR on the next sync.
                status = "needs OCR"
    elif kind == "docx":
        doc = Document(BytesIO(raw))
        # Keep each table next to its heading.
        from docx.table import Table

        blocks = []
        for block in doc.iter_inner_content():
            if isinstance(block, Table):
                blocks.extend(
                    " | ".join(c.text for c in row.cells) for row in block.rows
                )
            else:
                blocks.append(block.text)
        pages = ["\n".join(blocks)]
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
    return chunks, status if chunks or status == "needs OCR" else "empty"
