"""Builds the search index (Chroma) from corpus/chunks.jsonl into data/chroma. Run once, from service/:  python scripts/build_index.py
The first run downloads the embedding model (about 1.1 GB) from Hugging Face."""
import json
from pathlib import Path

import chromadb
from sentence_transformers import SentenceTransformer

ROOT = Path(__file__).resolve().parents[1]
MODEL = "intfloat/multilingual-e5-base"
META = {"hnsw:space": "cosine", "model": MODEL, "query_prefix": "query: ",
        "rerank_model": "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1", "rerank_k": 8, "rerank_threshold": -3.0}


def main():
    chunks = [json.loads(x) for x in (ROOT / "corpus" / "chunks.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    vectors = SentenceTransformer(MODEL).encode(["passage: " + c["text"] for c in chunks], normalize_embeddings=True, batch_size=16)
    db = ROOT / "data" / "chroma"
    db.mkdir(parents=True, exist_ok=True)
    client = chromadb.PersistentClient(path=str(db))
    if "ghazy_rules" in [getattr(c, "name", c) for c in client.list_collections()]:
        client.delete_collection("ghazy_rules")
    col = client.create_collection("ghazy_rules", metadata=META)
    col.add(ids=[c["id"] for c in chunks], documents=[c["text"] for c in chunks], metadatas=[c["metadata"] for c in chunks],
            embeddings=vectors.tolist())
    print(f"{col.count()} chunks in {db}")


if __name__ == "__main__":
    main()
