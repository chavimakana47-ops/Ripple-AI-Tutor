import os
from pathlib import Path
from zipfile import ZipFile

from google.auth.transport.requests import AuthorizedSession
from google.oauth2.service_account import Credentials

DOC = "application/vnd.google-apps.document"
FOLDER = "application/vnd.google-apps.folder"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
TYPES = {
    "application/pdf": "pdf",
    "text/plain": "txt",
    DOC: "docx",
    DOCX: "docx",
}
LIMIT = 20 * 1024**2


def allowed(path):
    return not {"restricted", "archive"}.intersection(
        p.strip().casefold() for p in path.parts[:-1]
    )


def sample(changed=False):
    with ZipFile(Path(__file__).with_name("nimbus_sample_data.zip")) as z:
        for name in z.namelist():
            if "/drive_upload/" not in name or name.endswith("/"):
                continue
            path = Path(name.split("/drive_upload/")[1])
            if not allowed(path):
                continue
            original = name
            if changed:
                if path.name == "Leave_Policy.docx":
                    continue
                if path.name == "IT_Security_SOP.txt":
                    path = path.with_name("SOP-SEC-014.txt")
                if path.name == "Refund_Policy.pdf":
                    name = "nimbus_sample_data/sync_changes/Refund_Policy.pdf"
            info = z.getinfo(name)
            yield (
                original,
                str(path),
                path.suffix[1:],
                str(info.CRC),
                lambda n=name: z.read(n),
            )


def drive(root):
    creds = Credentials.from_service_account_file(
        os.environ["GOOGLE_APPLICATION_CREDENTIALS"],
        scopes=["https://www.googleapis.com/auth/drive.readonly"],
    )
    with AuthorizedSession(creds) as session:

        def get(route="", **params):
            response = session.get(
                "https://www.googleapis.com/drive/v3/files" + route,
                params=params,
                timeout=45,
            )
            response.raise_for_status()
            return response

        # A listing alone can look empty when the folder is inaccessible.
        metadata = get(
            "/" + root, fields="mimeType,trashed", supportsAllDrives=True
        ).json()
        if metadata.get("mimeType") != FOLDER or metadata.get("trashed"):
            raise ValueError("Drive root must be an accessible, active folder")
        pending = [(root, Path())]
        seen = set()
        while pending:
            parent, folder = pending.pop()
            if parent in seen:
                continue
            seen.add(parent)
            token = None
            while True:
                page = get(
                    q=f"'{parent}' in parents and trashed=false",
                    fields="nextPageToken,incompleteSearch,files(id,name,mimeType,version,size,md5Checksum)",
                    pageToken=token,
                    supportsAllDrives=True,
                    includeItemsFromAllDrives=True,
                ).json()
                if page.get("incompleteSearch"):
                    raise RuntimeError("Incomplete listing")
                for item in page["files"]:
                    key, mime = item["id"], item["mimeType"]
                    path = folder / item["name"].replace("/", "_")
                    if mime == FOLDER:
                        if allowed(path / "file"):
                            pending.append((key, path))
                        continue

                    def read(k=key, m=mime, size=int(item.get("size", 0))):
                        if size > LIMIT:
                            return None
                        if m == DOC:
                            return get("/" + k + "/export", mimeType=DOCX).content
                        return get("/" + k, alt="media", supportsAllDrives=True).content

                    yield (
                        key,
                        str(path),
                        TYPES.get(mime, "unsupported"),
                        item.get("md5Checksum") or item["version"],
                        read,
                    )
                token = page.get("nextPageToken")
                if not token:
                    break
