# MindTrack BoardAI — Indian board personalised AI

Built finale day after judge feedback.

- Student/teacher saves board (CBSE/ICSE/WBBSE) + class in profile.
- Student/teacher uploads book/PYQ/lecture/syllabus PDF, public link, or text.
- Server extracts text (pdf-parse for text PDFs), indexes corpus locally in existing Note storage, retrieves relevant chunks by chapter/misconception terms.
- Paper generation uses local BoardAI engine: Indian board blueprint, NCERT chapter lock, PYQ-pattern question bank, marking scheme, Geniffy briefing + database misconceptions for personalisation.
- No Gemini API call in BoardAI generation or corpus indexing.
- Honest scope: this is retrieval-grounded local generation, not training a foundation model. PYQ-pattern means board-style patterns; uploaded PYQ/book material grounds the paper. Scanned PDFs without text layer need OCR/paste text.

## RAG database + fine-tuning

- Corpus is chunked/indexed as sparse TF-IDF vectors (local embedding substitute, no external API).
- Retrieval ranks chunks by board/class/subject/chapter + student misconception terms.
- Train my AI builds a per-student model artifact: vocabulary, IDF weights, top terms, weak-topic weights and question-type weights.
- Fine-tuning loop: new uploads, attempts and misconceptions retrain weights; active misconceptions get higher weight than mastered ones.
- Honest scope: lightweight local ML/RAG fine-tuning, not GPU foundation-model training.

## Pre-training

Run `node scripts/train-board-ai.mjs` to train offline from `server/src/data/boardCorpus.json` into `server/src/data/boardModel.json`. The webapp API loads this pre-trained model; users do not need to train in their account. Optional uploads fine-tune retrieval.
