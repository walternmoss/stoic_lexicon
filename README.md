# Stoic Lexicon & Flashcards (`stoic_lexicon`)

Companion vocabulary browser, swipeable flashcard deck, and offline Progressive Web App (PWA) for *A New Stoic Handbook*, hosted on GitHub Pages at `https://walternmoss.github.io/stoic_lexicon/`.

## What’s Included

* **Interactive Lexicon & Flashcard Viewer (`index.html`, `assets/css/lexicon.css`, `assets/js/lexicon.js`):** Filterable lexicon across four domains (*Psychology & Epistemology*, *Physics & Cosmology*, *Ethics & Value Theory*, and *Practice & Phrases*) and graded into **Core** (untranslatable or flavor-lost terms, including key Latin phrases such as *memento mori*, *amor fati*, *praemeditatio malorum*, and *virtutis materia*) and **Expanded** tiers. Includes tap-to-flip cards, left/right touch swipes, full-screen viewing, and inline audio playback.
* **Canonical Dataset (`data/lexicon_data.json`):** Single-source JSON dataset (87 entries: 41 Core and 46 Expanded) designed to feed the lexicon viewer, flashcard deck, and companion Stoic tools without maintaining separate copies.
* **Handbook Appendix (`appendix_stoic_lexicon.md`):** Pre-formatted Markdown appendix ready to drop into *A New Stoic Handbook*.
* **Pronunciation Guide & Batch Audio Renderer (`audio/pronunciation_guide.md`, `audio/render_pronunciations.py`, `audio/*.mp3`):** Phonetic cues using reconstructed Imperial Koine Greek (Lucian-era) and 2nd-century CE Classical Latin (Marcus Aurelius’s era), paired with a Gemini TTS + `ffmpeg` batch script that synthesizes `audio/<id>.mp3` clips with caching and rate pacing.
* **Offline Phone App / PWA (`manifest.json`, `sw.js`, `assets/icons/*`):** Configured as **Stoic Flashcards** (`display: "standalone"`) with a white Athenian owl icon on a baby-blue (`#8bb3db`) background and service-worker caching (`stoic_lexicon-v3`) for offline study.

## Local Preview & Audio Generation

Serve the repository over HTTP locally (rather than `file://`) so `fetch()` and service workers run normally:

```bash
python3 -m http.server 8000
```

To generate or refresh pronunciation MP3 files from `audio/pronunciation_guide.md` (requires `GEMINI_API_KEY` and `ffmpeg`):

```bash
export GEMINI_API_KEY="your-api-key"
python3 audio/render_pronunciations.py
```

## GitHub Pages Deployment

1. Push the repository contents to the `main` branch on `https://github.com/walternmoss/stoic_lexicon`.
2. In GitHub repository **Settings → Pages**, set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, and save.