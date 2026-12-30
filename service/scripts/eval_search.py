"""Measures the search on corpus/eval_questions.jsonl (hit@1 and hit@5). Run from service/ after build_index.py:  python scripts/eval_search.py"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.rag import search  # noqa: E402


def right(hit, q):
    gold = q["gold"]
    if q["source"] == "synthetic":
        return hit["source"] == gold["file"] and gold["contains"] in hit["text"]
    return hit["id"] == "B:" + gold["b_id"]


def main():
    questions = [json.loads(x) for x in (ROOT / "corpus" / "eval_questions.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    for source in ("umrah_1448", "synthetic"):
        qs = [q for q in questions if q["source"] == source]
        ranks = [[right(h, q) for h in search(q["question"], 5)] for q in qs]
        print(f"{source}: {len(qs)} questions, hit@1 {sum(r[0] for r in ranks) / len(qs):.2f}, hit@5 {sum(any(r) for r in ranks) / len(qs):.2f}")


if __name__ == "__main__":
    main()
