import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app.rag import Rag  # noqa: E402


class FakeEmbedder:
    def encode(self, texts, normalize_embeddings=True):
        import types
        return types.SimpleNamespace(tolist=lambda: [[0.0]] * len(texts))


class FakeCollection:
    def __init__(self, distances):
        self.distances = distances
        self.n_asked = None

    def query(self, query_embeddings, n_results, include):
        n = min(n_results, len(self.distances))
        self.n_asked = n_results
        return {
            "ids": [[f"c{i}" for i in range(n)]],
            "documents": [[f"doc{i}" for i in range(n)]],
            "metadatas": [[{"source": "s"} for _ in range(n)]],
            "distances": [self.distances[:n]],
        }


class FakeCross:
    def __init__(self, by_doc):
        self.by_doc = by_doc
        self.pairs = None

    def predict(self, pairs):
        self.pairs = pairs
        return [self.by_doc[d] for _, d in pairs]


def make(meta, distances, cross=None):
    r = Rag()
    r._tried = True
    r._col = FakeCollection(distances)
    r._meta = meta
    r._model = FakeEmbedder()
    r._reranker_model = cross
    return r


def test_rerank_reorders_and_cuts_to_k():
    cross = FakeCross({"doc0": -4.0, "doc1": 2.5, "doc2": -1.0, "doc3": 0.5})
    r = make({"rerank_model": "x", "rerank_k": 4, "rerank_threshold": -3.0}, [0.1, 0.2, 0.3, 0.4], cross)
    hits = r.search("q", k=2)
    assert r._col.n_asked == 4
    assert [h["id"] for h in hits] == ["c1", "c3"]
    assert [h["score"] for h in hits] == [2.5, 0.5]
    assert all(h["reranked"] for h in hits)
    assert cross.pairs[0] == ("q", "doc0")


def test_below_threshold_uses_raw_logit_scale():
    cross = FakeCross({"doc0": -4.0, "doc1": -1.0})
    r = make({"rerank_model": "x", "rerank_k": 8, "rerank_threshold": -3.0}, [0.1, 0.2], cross)
    by_id = {h["id"]: h for h in r.search("q", k=5)}
    assert by_id["c0"]["below_threshold"] is True
    assert by_id["c1"]["below_threshold"] is False


def test_rerank_without_threshold_is_never_below():
    cross = FakeCross({"doc0": -9.0})
    r = make({"rerank_model": "x", "rerank_k": 8}, [0.1], cross)
    assert r.search("q", k=5)[0]["below_threshold"] is False


def test_no_rerank_model_keeps_cosine_path():
    r = make({"threshold": 0.8}, [0.1, 0.4])
    hits = r.search("q", k=2)
    assert r._col.n_asked == 2
    assert [h["id"] for h in hits] == ["c0", "c1"]
    assert hits[0]["score"] == 0.9 and hits[0]["below_threshold"] is False
    assert hits[1]["score"] == 0.6 and hits[1]["below_threshold"] is True
    assert not any(h["reranked"] for h in hits)
