import sys, json, io
from pypdf import PdfReader

try:
    doc = PdfReader(io.BytesIO(sys.stdin.buffer.read()))
    if doc.is_encrypted:
        sys.exit(2)
    if len(doc.pages) > 150:
        sys.exit(3)
    print(json.dumps([(page.extract_text() or "").strip() for page in doc.pages]))
except Exception:
    sys.exit(1)
