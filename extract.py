import sys, json, io
from pypdf import PdfReader

import base64, re

def extract_pages(doc):
    remaining = 8
    for page in doc.pages:
        text = (page.extract_text() or "").strip()
        item = {"text": text}
        if remaining and re.search(r"(?im)^\s*(?:fig(?:ure)?\.?|diagram)\s*\d", text):
            try:
                objects = page["/Resources"]["/XObject"]
                images = [v.get_object() for v in objects.values()
                          if v.get_object().get("/Subtype") == "/Image"]
                if len(images) == 1:
                    image = images[0]
                    w, h = image["/Width"], image["/Height"]
                    if (image.get("/Filter") == "/DCTDecode" and min(w,h) >= 100
                            and w*h <= 4000000):
                        data = image.get_data()
                        if len(data) < 350000 and data.startswith(b"\xff\xd8"):
                            item["url"] = "data:image/jpeg;base64," + base64.b64encode(data).decode()
                            remaining -= 1
            except (KeyError, TypeError, ValueError, AttributeError):
                pass
        yield item

try:
    doc = PdfReader(io.BytesIO(sys.stdin.buffer.read()))
    if doc.is_encrypted:
        sys.exit(2)
    if len(doc.pages) > 150:
        sys.exit(3)
    print(json.dumps(list(extract_pages(doc))))
except Exception:
    sys.exit(1)
