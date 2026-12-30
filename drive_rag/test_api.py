from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

import api
import connectors
import embedding
import search


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "path", tmp_path / "store.json")
    monkeypatch.setattr(api, "root", None)
    monkeypatch.setattr(api, "source", "sample")
    monkeypatch.setattr(embedding, "embed", lambda texts: [[1.0, 0.0] for t in texts])
    return TestClient(api.app)


def test_nimbus(client):
    assert client.post("/ask", json={"query": "refund"}).status_code == 409
    result = client.post("/sync-drive").json()
    assert {"empty", "locked", "unreadable", "unsupported"} <= {
        r["status"] for r in result["files"]
    }
    assert not any(
        r["file"].startswith(("Restricted/", "Archive/")) for r in result["files"]
    )
    content = api.path.read_text()
    assert "365 days" not in content and "14 days of delivery" in content
    assert "45 days from invoice" in content
    assert client.post("/sync-drive").json()["embedded"] == 0
    update = client.post("/sync-drive?changed=true").json()
    assert update["deleted"] == ["HR/Leave_Policy.docx"]
    assert update["embedded"] == 1
    assert any(f["action"] == "renamed" for f in update["files"])
    content = api.path.read_text()
    assert "10 days of delivery" in content and "14 days of delivery" not in content
    assert "Leave_Policy" not in content and "SOP-SEC-014.txt" in content


def test_drive(client, monkeypatch):
    session = MagicMock()
    monkeypatch.setattr(api, "root", "root")
    monkeypatch.setattr(api, "source", "gdrive")
    monkeypatch.setenv("GOOGLE_APPLICATION_CREDENTIALS", "mock")
    monkeypatch.setattr(connectors, "Credentials", MagicMock())
    monkeypatch.setattr(connectors, "AuthorizedSession", lambda creds: session)
    get = session.__enter__.return_value.get

    def page(*files, **extra):
        response = MagicMock()
        response.json.return_value = dict(files=files, **extra)
        return response

    get.side_effect = [
        page(
            dict(name="HR", mimeType=connectors.FOLDER, id="folder"),
            nextPageToken="next",
        ),
        page(),
        page(dict(name="Guide", mimeType=connectors.DOC, id="doc", version="1")),
        MagicMock(content=b"Refund within 7 days"),
    ]
    assert client.post("/sync-drive").json()["embedded"] == 1
    assert get.call_args.args[0].endswith("/doc/export")
    assert get.call_args.kwargs["params"] == {"mimeType": "text/plain"}
    monkeypatch.setattr(search, "query_vector", lambda q: [1.0, 0.0])
    monkeypatch.setattr(
        search,
        "call",
        lambda *args, **kw: {"message": {"content": '{"answer":"7 days","ids":[1]}'}},
    )
    assert client.post("/ask", json={"query": "refund"}).json() == dict(
        answer="7 days", sources=["Guide"]
    )
    assert (
        client.post("/ask", json={"query": "refund", "file_name": "missing"}).json()
        == search.UNKNOWN
    )
    assert client.post("/ask", json={"query": " "}).status_code == 422
    get.side_effect = RuntimeError("offline")
    assert client.post("/sync-drive").status_code == 502
    assert "doc" in api.load()


def test_table_context():
    assert "Earned: 6" in search.focus("Type | Earned\nIntern | 6", "intern")
    text = "Hotel (INR) Meals (INR) Local travel (INR)\nG7, Tier 1 6650 1500 1060\nG7, Tier 2 6400 1450 1020"
    context = search.focus(text, "G7 tier 2")
    assert "Hotel INR 6400" in context and "6650" not in context
