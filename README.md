# أبو سمرة (Abu Samra)

An Arabic (Egyptian) AI assistant for the staff of an Umrah travel agency. University project for the course *Contemporary Issues in Information Technology*.

مساعد ذكي بالعربي المصري لموظفين شركة عمرة: بيجاوب من ضوابط العمرة ويقول رقم البند، وبيجيب الأرقام من قاعدة بيانات، وبيقرا صور الجوازات، وبيسمع الصوت.

**All data here is synthetic.** The company documents, trips, prices, suppliers and passports are invented. The passports are SPECIMEN pages of "Utopia" (UTO), the fictional state of the ICAO examples. The only real text is from the published Umrah 1448 and Hajj 1448 rules books. This is a student project: check the official rules before you rely on an answer.

## What it does

| Part | How | Where it runs |
|---|---|---|
| Rules questions (RAG) | multilingual-e5-base finds 8 passages in Chroma, a cross-encoder reranks them; below a limit it says "I don't know" | `service/` or notebook |
| Numbers | the model picks a query by name from a fixed list and fills the parameters; it never writes SQL; each role has its own list | `service/` or notebook |
| Passport photos | RapidOCR reads the two MRZ lines; check digits follow ICAO 9303 | `service/` or notebook |
| Voice to text | Whisper large-v3-turbo | notebook only (needs a GPU) |
| Arabic OCR comparison, GAN experiments | EasyOCR, Qari-OCR, StyleGAN, DCGAN | notebook only |

## Folders

```
service/    Python (FastAPI): app/ the API, tools/ the queries and demo data, corpus/ the text, scripts/ index and evaluation, tests/
ui/         React + TypeScript (Vite): the chat page and the two characters
notebook/   Abu_Samra.ipynb, the full version for Google Colab (T4 GPU)
samples/    SPECIMEN passport photos to try
```

## Run it

You need Python 3.10 to 3.12 and a Node.js version that Vite 8 supports.

**1. The service**

```
cd service
pip install -r requirements.txt
copy .env.example .env        (cp on Mac and Linux) then fill GHAZY_AI_KEY and HF_TOKEN
python scripts/build_index.py
uvicorn app.main:app --host 127.0.0.1 --port 8001 --env-file .env
```

`GHAZY_AI_KEY` is any long random text. `HF_TOKEN` is your own Hugging Face token: the chat model runs on the Hugging Face Inference API, so your questions and the query results are sent there. Without a token the chat is off and passport reading still works.

**2. The page**

```
cd ui
npm install
copy .env.example .env.local  then put the same key in AI_KEY
npm run dev
```

Open http://localhost:5173 and try a question, or drop the photos of `samples/` in the box.

**With the notebook instead of the service:** open `notebook/Abu_Samra.ipynb` in Colab, choose a T4 GPU, add the secret `GHAZY_AI_KEY`, and run all. Put the address it prints in `AI_API_URL` of `ui/.env.local`. The tunnel address is public, so use SPECIMEN photos only.

## How the page is connected

The browser only calls `/api/*` on the Vite server. That server reads the address, the key and the role from `ui/.env.local`, adds them, and passes the call on. None of them is in the code or reaches the browser. This is for a demo on one computer: there is no login, and a real system needs its own backend that takes the role from the signed-in user.

| Endpoint | Input | Output |
|---|---|---|
| `GET /health` | nothing | `{status, chat, passports, voice}` |
| `POST /ai/chat` | `{question, history?}` | `{answer, sources, tool_calls, confidence}` |
| `POST /ai/passport` | jpg or png, up to 8 MB | `{is_passport, specimen, quality_ok, quality_issues, mrz_valid, fields}` |
| `POST /ai/stt` | wav, mp3, m4a or ogg, up to 10 MB | `{text, language, seconds}` (503 in the local service) |

`/ai/*` needs the header `X-AI-Key`. Errors are `{error, message}` with an Arabic message.

## Tests

```
cd service && python -m pytest
cd ui && npm test
```

`python scripts/eval_search.py` measures the search. On the questions in `corpus/eval_questions.jsonl`: rules book (30 questions) hit@1 0.80, hit@5 0.93; synthetic documents (10 questions) hit@1 0.80, hit@5 1.00. This measures finding the right passage, not the final answer of the model.

## What was checked

| Part | Status |
|---|---|
| Python tests, React tests, page build | pass |
| Page to service, end to end, reading a SPECIMEN passport | works |
| Search scores above | measured with the local service |
| Notebook: every cell in order from top to bottom, each name defined before it is used | checked by a script that reads the code, without running it |
| Chat answers with a real model | **not run since this repository was split out.** Needs your `HF_TOKEN` |
| The notebook on Colab (T4 GPU), including voice | **not run since this repository was split out** |

In the notebook, use "Run all" from the first cell. The cells depend on the ones above them, so a cell run alone in a new session stops with a `NameError`.

## Team

Mahmoud Fathy (lead), Mohamed Magdy, Ziad Mohamed, Mariam Elsayed, Roaa Mahmoud.
Management Information Systems, Egyptian Russian University.
