#!/usr/bin/env python3
"""
Batch-synthesize Stoic Lexicon pronunciation MP3 clips from `pronunciation_guide.md`
using Gemini TTS (or macOS `say` / Google Cloud TTS) + `ffmpeg`.

Adapted from `render_podcast-v7-2.py`.
"""

import argparse
import os
import random
import re
import shutil
import subprocess
import time
import wave
from collections import deque
from pathlib import Path


def _require_ffmpeg():
    """Verify `ffmpeg` is available on PATH before running `ffmpeg`-backed audio steps."""
    if shutil.which("ffmpeg") is None:
        raise SystemExit(
            "Missing required dependency: `ffmpeg` was not found on PATH.\n"
            "Install it on macOS with: brew install ffmpeg"
        )


def parse_pronunciation_guide(guide_md: Path) -> list[dict[str, str]]:
    """Parse markdown table rows from `pronunciation_guide.md`."""
    entries: list[dict[str, str]] = []
    for raw_line in guide_md.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line.startswith("|") or line.startswith("| ID") or line.startswith("| :---"):
            continue
        cells = [c.strip().strip("`") for c in line.strip("|").split("|")]
        if len(cells) < 6:
            continue
        term_id, language, translit, script_label, phonetic_cue, output_mp3 = cells[:6]
        if not term_id or not phonetic_cue or not output_mp3:
            continue
        entries.append(
            {
                "id": term_id,
                "language": language,
                "transliteration": translit,
                "script": script_label,
                "cue": phonetic_cue,
                "mp3": output_mp3,
            }
        )
    return entries


class AdaptiveRateLimiter:
    """Sliding-window RPM/TPM pacer that slows down dynamically on 429s and recovers gradually."""

    def __init__(
        self,
        target_rpm: float = 8.0,
        target_tpm: int = 8000,
        min_interval_seconds: float = 6.5,
    ):
        self.base_rpm = max(1.0, target_rpm)
        self.current_rpm = self.base_rpm
        self.target_tpm = max(500, target_tpm)
        self.base_min_interval = max(0.5, min_interval_seconds)
        self.current_min_interval = max(self.base_min_interval, 60.0 / self.current_rpm)
        self.request_timestamps: deque[float] = deque()
        self.token_history: deque[tuple[float, int]] = deque()
        self.consecutive_ok = 0

    def _prune(self, now: float):
        cutoff = now - 60.0
        while self.request_timestamps and self.request_timestamps[0] < cutoff:
            self.request_timestamps.popleft()
        while self.token_history and self.token_history[0][0] < cutoff:
            self.token_history.popleft()

    def wait_for_slot(self, estimated_tokens: int = 60):
        while True:
            now = time.monotonic()
            self._prune(now)

            wait_reasons: list[float] = []
            if self.request_timestamps:
                since_last = now - self.request_timestamps[-1]
                if since_last < self.current_min_interval:
                    wait_reasons.append(self.current_min_interval - since_last)

            max_reqs = max(1, int(self.current_rpm))
            if len(self.request_timestamps) >= max_reqs:
                wait_reasons.append((self.request_timestamps[0] + 60.2) - now)

            used_tokens = sum(tok for _, tok in self.token_history)
            if self.token_history and (used_tokens + estimated_tokens) > self.target_tpm:
                wait_reasons.append((self.token_history[0][0] + 60.2) - now)

            sleep_s = max(wait_reasons, default=0.0)
            if sleep_s <= 0.0:
                break
            time.sleep(sleep_s + random.uniform(0.15, 0.55))

        stamp = time.monotonic()
        self.request_timestamps.append(stamp)
        self.token_history.append((stamp, estimated_tokens))

    def record_success(self):
        self.consecutive_ok += 1
        if self.consecutive_ok >= 6 and self.current_rpm < self.base_rpm:
            self.current_rpm = min(self.base_rpm, self.current_rpm * 1.15)
            self.current_min_interval = max(self.base_min_interval, 60.0 / self.current_rpm)
            self.consecutive_ok = 0

    def record_rate_limit(self):
        self.consecutive_ok = 0
        self.current_rpm = max(2.0, self.current_rpm * 0.70)
        self.current_min_interval = min(
            30.0, max(self.current_min_interval * 1.35, 60.0 / self.current_rpm)
        )
        print(
            f"    [PACER] Throttling down to {self.current_rpm:.1f} RPM "
            f"(min spacing {self.current_min_interval:.1f}s)"
        )


def _extract_pcm_frames(audio_bytes: bytes) -> bytes:
    """Return 16-bit mono PCM sample bytes, stripping a WAV header if present."""
    if audio_bytes[:4] == b"RIFF" and len(audio_bytes) > 44:
        idx = audio_bytes.find(b"data")
        if idx != -1 and idx + 8 <= len(audio_bytes):
            chunk_size = int.from_bytes(audio_bytes[idx + 4 : idx + 8], "little")
            start = idx + 8
            return audio_bytes[start : start + chunk_size]
        return audio_bytes[44:]
    return audio_bytes


def _write_pcm_wav(wav_path: Path, pcm_bytes: bytes, sample_rate: int = 24000):
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_bytes)


def _parse_retry_delay_seconds(
    err_text: str, attempt: int, max_wait_seconds: float = 90.0
) -> float:
    match = re.search(r"retry in ([0-9]+(?:\.[0-9]+)?)s", err_text)
    if match:
        return min(max(float(match.group(1)) + 2.5, 12.0), max_wait_seconds)
    match_proto = re.search(r"retryDelay':\s*'([0-9]+)s'", err_text)
    if match_proto:
        return min(max(float(match_proto.group(1)) + 2.5, 12.0), max_wait_seconds)
    base = min(15.0 * (2 ** attempt), max_wait_seconds)
    return base + random.uniform(0.5, 2.5)


def _generate_clip_with_retry(
    client,
    model: str,
    contents,
    config,
    pacer: AdaptiveRateLimiter,
    estimated_tokens: int,
    max_retries: int = 10,
    max_wait_seconds: float = 90.0,
):
    for attempt in range(max_retries + 1):
        pacer.wait_for_slot(estimated_tokens=estimated_tokens)
        try:
            response = client.models.generate_content(
                model=model,
                contents=contents,
                config=config,
            )
            candidates = getattr(response, "candidates", None) or []
            if not candidates or not getattr(candidates[0].content, "parts", None):
                raise RuntimeError("503 Empty candidate parts returned by TTS endpoint")
            inline = getattr(candidates[0].content.parts[0], "inline_data", None)
            if not inline or not getattr(inline, "data", None):
                raise RuntimeError("503 Empty inline audio data returned by TTS endpoint")

            pacer.record_success()
            return response
        except Exception as exc:
            msg = str(exc)
            is_rate_limit = "429" in msg or "RESOURCE_EXHAUSTED" in msg
            is_transient = (
                is_rate_limit
                or "503" in msg
                or "UNAVAILABLE" in msg
                or "500" in msg
                or "INTERNAL" in msg
                or "504" in msg
                or "DEADLINE_EXCEEDED" in msg
            )
            if not is_transient or attempt >= max_retries:
                raise
            if is_rate_limit:
                pacer.record_rate_limit()
            wait_s = _parse_retry_delay_seconds(msg, attempt, max_wait_seconds=max_wait_seconds)
            print(
                f"    [RATE LIMIT / TRANSIENT] {msg.splitlines()[0][:160]}\n"
                f"    Waiting {wait_s:.1f}s before retry ({attempt + 1}/{max_retries})..."
            )
            time.sleep(wait_s)


def render_with_macos_say(entries: list[dict[str, str]], out_dir: Path, voice: str, overwrite: bool):
    _require_ffmpeg()
    tmp_dir = out_dir / ".tmp_wav"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    for idx, item in enumerate(entries, start=1):
        mp3_path = out_dir / item["mp3"]
        if not overwrite and mp3_path.exists() and mp3_path.stat().st_size > 512:
            print(f"[{idx}/{len(entries)}] {item['mp3']} (exists, skipping)")
            continue
        aiff_path = tmp_dir / f"{item['id']}.aiff"
        subprocess.run(["say", "-v", voice, "-o", str(aiff_path), item["cue"]], check=True)
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(aiff_path), "-c:a", "libmp3lame", "-b:a", "128k", str(mp3_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        print(f"[{idx}/{len(entries)}] Rendered {mp3_path.name} ({item['cue']})")


def render_with_gemini_tts(
    entries: list[dict[str, str]],
    out_dir: Path,
    model: str = "gemini-3.8-flash-tts",
    voice_name: str = "Charon",
    target_rpm: float = 8.0,
    target_tpm: int = 8000,
    min_interval_seconds: float = 6.5,
    max_wait_seconds: float = 90.0,
    overwrite: bool = False,
):
    _require_ffmpeg()
    from google import genai
    from google.genai import types

    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not api_key:
        raise SystemExit("Set GEMINI_API_KEY (or GOOGLE_API_KEY) before running with --backend gemini")

    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(api_version="v1beta"),
    )

    tmp_dir = out_dir / ".tmp_wav"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    pacer = AdaptiveRateLimiter(
        target_rpm=target_rpm,
        target_tpm=target_tpm,
        min_interval_seconds=min_interval_seconds,
    )
    is_gemini_38 = "3.8" in model

    to_render = [
        e for e in entries if overwrite or not (out_dir / e["mp3"]).exists() or (out_dir / e["mp3"]).stat().st_size <= 512
    ]
    est_min = (len(to_render) * pacer.current_min_interval) / 60.0
    print(
        f"Entries: {len(entries)} total ({len(to_render)} to synthesize, {len(entries) - len(to_render)} cached) "
        f"| Target {target_rpm:.1f} RPM (~{est_min:.1f} min)"
    )

    for idx, item in enumerate(entries, start=1):
        mp3_path = out_dir / item["mp3"]
        if not overwrite and mp3_path.exists() and mp3_path.stat().st_size > 512:
            print(f"[{idx}/{len(entries)}] {mp3_path.name}: (cached)")
            continue

        cue = item["cue"]
        lang = item["language"]
        print(f"[{idx}/{len(entries)}] {mp3_path.name} ({lang}): {cue}")

        if lang == "Latin":
            style_hint = "clear, measured Classical Latin pronunciation of the 2nd century CE, crisp diction, single isolated term"
        else:
            style_hint = "clear, measured reconstructed Koine Greek pronunciation (Lucian era), crisp diction, single isolated term"

        if is_gemini_38:
            part = types.Part(
                text=cue,
                speech_metadata=types.SpeechMetadata(
                    speaker="Lexicon Narrator",
                    style=style_hint,
                ),
            )
            contents = [types.Content(role="user", parts=[part])]
        else:
            contents = (
                f"Pronounce only this single {lang} philosophical term clearly and distinctly "
                f"with no extra commentary or introduction: {cue}"
            )

        config = types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(
                        voice_name=voice_name
                    )
                )
            ),
        )

        est_tokens = max(35, (len(cue) // 4) + 30)
        response = _generate_clip_with_retry(
            client=client,
            model=model,
            contents=contents,
            config=config,
            pacer=pacer,
            estimated_tokens=est_tokens,
            max_wait_seconds=max_wait_seconds,
        )

        inline = response.candidates[0].content.parts[0].inline_data
        pcm_frames = _extract_pcm_frames(inline.data)
        wav_path = tmp_dir / f"{item['id']}.wav"
        _write_pcm_wav(wav_path, pcm_frames, sample_rate=24000)

        subprocess.run(
            ["ffmpeg", "-y", "-i", str(wav_path), "-c:a", "libmp3lame", "-b:a", "128k", str(mp3_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    print(f"Done. MP3 clips saved in {out_dir.resolve()}")


def main():
    parser = argparse.ArgumentParser(description="Synthesize Stoic Lexicon pronunciation MP3s")
    parser.add_argument(
        "guide_md",
        nargs="?",
        type=Path,
        default=Path(__file__).parent / "pronunciation_guide.md",
        help="Path to pronunciation_guide.md (default: ./pronunciation_guide.md)",
    )
    parser.add_argument(
        "-o",
        "--out-dir",
        type=Path,
        default=Path(__file__).parent,
        help="Output directory for MP3 files (default: audio/)",
    )
    parser.add_argument(
        "--backend",
        choices=["gemini", "macos"],
        default="gemini",
        help="TTS backend: gemini (default) or macos (local say prototype)",
    )
    parser.add_argument(
        "--gemini-model",
        default="gemini-3.8-flash-tts",
        help="Gemini TTS model (default: gemini-3.8-flash-tts)",
    )
    parser.add_argument("--voice", default="Charon", help="Voice name (default: Charon for Gemini, Daniel for macOS)")
    parser.add_argument("--only", default=None, help="Optional single term ID (e.g., logos) to render")
    parser.add_argument("--limit", type=int, default=None, help="Optional max number of entries to render")
    parser.add_argument("--target-rpm", type=float, default=8.0, help="Target max RPM (default: 8.0)")
    parser.add_argument("--target-tpm", type=int, default=8000, help="Target max TPM (default: 8000)")
    parser.add_argument("--min-interval", type=float, default=6.5, help="Min seconds between calls (default: 6.5)")
    parser.add_argument("--max-wait", type=float, default=90.0, help="Max backoff wait seconds (default: 90.0)")
    parser.add_argument("--overwrite", action="store_true", help="Re-synthesize existing MP3 files")
    args = parser.parse_args()

    entries = parse_pronunciation_guide(args.guide_md)
    if not entries:
        raise SystemExit(f"No pronunciation entries found in {args.guide_md}")

    if args.only:
        entries = [e for e in entries if e["id"] == args.only]
        if not entries:
            raise SystemExit(f"Term ID '{args.only}' not found in {args.guide_md}")

    if args.limit is not None:
        entries = entries[: args.limit]

    args.out_dir.mkdir(parents=True, exist_ok=True)
    if args.backend == "macos":
        voice = "Daniel" if args.voice == "Charon" else args.voice
        render_with_macos_say(entries, args.out_dir, voice=voice, overwrite=args.overwrite)
    else:
        render_with_gemini_tts(
            entries,
            args.out_dir,
            model=args.gemini_model,
            voice_name=args.voice,
            target_rpm=args.target_rpm,
            target_tpm=args.target_tpm,
            min_interval_seconds=args.min_interval,
            max_wait_seconds=args.max_wait,
            overwrite=args.overwrite,
        )


if __name__ == "__main__":
    main()
