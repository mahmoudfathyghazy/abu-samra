"""Search over the persistent chromadb collection 'ghazy_rules' (built by the index builder)."""
import os
from pathlib import Path

COLLECTION = "ghazy_rules"
_DEFAULT_DB = Path(__file__).resolve().parents[1] / "data" / "chroma"


def db_path() -> str:
    return os.environ.get("GHAZY_RAG_DB") or str(_DEFAULT_DB)


class Rag:
    def __init__(self):
        self._col = None
        self._tried = False
        self._model = None
        self._reranker_model = None
        self._meta: dict = {}

    def _load(self):
        if self._tried:
            return
        self._tried = True
        try:
            import chromadb  # lazy
            if not Path(db_path()).exists():
                return
            col = chromadb.PersistentClient(path=db_path()).get_collection(COLLECTION)
            self._meta = dict(col.metadata or {})
            self._col = col
        except Exception:  # noqa: BLE001 - missing package or collection => not ready
            self._col = None

    @property
    def ready(self) -> bool:
        self._load()
        return self._col is not None

    def _embedder(self):
        if self._model is None:
            from sentence_transformers import SentenceTransformer  # lazy, loaded once
            self._model = SentenceTransformer(self._meta["model"])
        return self._model

    def _reranker(self):
        if self._reranker_model is None:
            from sentence_transformers import CrossEncoder  # lazy, loaded once
            self._reranker_model = CrossEncoder(self._meta["rerank_model"], max_length=512)
        return self._reranker_model

    def search(self, query: str, k: int = 5) -> list[dict]:
        if not self.ready:
            return []
        prefix = self._meta.get("query_prefix", "") or ""
        rerank = bool(self._meta.get("rerank_model"))
        n = max(k, int(self._meta.get("rerank_k", 8))) if rerank else k
        vec = self._embedder().encode([prefix + query], normalize_embeddings=True).tolist()
        res = self._col.query(query_embeddings=vec, n_results=n, include=["documents", "metadatas", "distances"])
        ids, docs, metas = res["ids"][0], res["documents"][0], res["metadatas"][0]
        if rerank:
            # cross-encoder scores are raw logits (about -7..+7), not 0..1
            scores = [float(s) for s in self._reranker().predict([(query, d) for d in docs])]
            threshold = self._meta.get("rerank_threshold")
            threshold = float(threshold) if threshold is not None else None
            order = sorted(range(len(ids)), key=lambda i: scores[i], reverse=True)[:k]
            below = lambda s: threshold is not None and s < threshold  # noqa: E731
        else:
            scores = [1.0 - float(d) for d in res["distances"][0]]
            threshold = float(self._meta.get("threshold", 0.0) or 0.0)
            order = list(range(len(ids)))
            below = lambda s: s < threshold  # noqa: E731
        out = []
        for i in order:
            id_, m, score = ids[i], metas[i] or {}, scores[i]
            out.append({
                "id": id_,
                "text": docs[i],
                "source": m.get("source", ""),
                "section": m.get("section", ""),
                "sub": m.get("sub", ""),
                "clauses": m.get("clauses", ""),
                "pages": m.get("pages", ""),
                "synthetic": bool(m.get("synthetic", False)),
                "score": round(score, 4),
                "below_threshold": below(score),
                "reranked": rerank,
            })
        return out


rag = Rag()


def search(query: str, k: int = 5) -> list[dict]:
    return rag.search(query, k)
