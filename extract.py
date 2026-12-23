import sys, json, io
from pypdf import PdfReader

def has_image(page):
    try:
        resources = page.get("/Resources", {}).get_object()
        objects = resources["/XObject"].get_object()
        return any(obj.get_object().get("/Subtype") == "/Image" for obj in objects.values())
    except Exception:
        return False

try:
    doc = PdfReader(io.BytesIO(sys.stdin.buffer.read()))
    if doc.is_encrypted:
        sys.exit(2)
    if len(doc.pages) > 150:
        sys.exit(3)
    print(json.dumps([{"text": (page.extract_text() or "").strip(),
                       "illustrated": has_image(page)} for page in doc.pages]))
except Exception:
    sys.exit(1)
