#!/usr/bin/env python3
"""Gera os ficheiros de áudio PT-PT para o modo automático de teste (Gemini TTS ou edge-tts)."""

from __future__ import annotations

import argparse
import asyncio
import base64
import concurrent.futures
import io
import json
import os
import re
import struct
import time
import urllib.error
import urllib.request
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE_DECK = ROOT.parent / "apresentacao-teamos.html"
TARGET_DECK = ROOT / "apresentacao-teamos-auto.html"
AUDIO_DIR = ROOT / "audio"

EDGE_PRONUNCIATION = [
    (r"\bTeamOS\b", "Tim O.S."),
    (r"\bSILO\b", "Silo"),
    (r"\bIA\b", "I.A."),
    (r"\bMCP\b", "M.C.P."),
    (r"\bHTML\b", "H.T.M.L."),
    (r"\bCSV\b", "C.S.V."),
    (r"\bGPT\b", "G.P.T."),
    (r"\bworkitems\b", "work items"),
    (r"\bworkitem\b", "work item"),
]

GEMINI_STYLE = (
    "Speak in authentic European Portuguese (Lisbon, Portugal accent, never Brazilian Portuguese), "
    "warm, calm, natural conversational presentation tone. Say only the quoted text:"
)


def edge_spoken_text(text: str) -> str:
    result = text.replace("«", "").replace("»", "")
    for pattern, replacement in EDGE_PRONUNCIATION:
        result = re.sub(pattern, replacement, result)
    return result


def gemini_spoken_text(text: str) -> str:
    result = re.sub(r"\bTeamOS\b", "Team OS", text)
    result = re.sub(r"\bSILO\b", "Silo", result)
    # Converter "(skills)" inline para frase falada natural, sem parêntesis.
    result = result.replace("(skills)", ", ou skills,")
    return result


def parse_stage_actions(slide_idx: int, stage_idx: int, speech_lines: list[str]) -> list[dict]:
    actions: list[dict] = []
    # No slide 5 (logótipo animado), aguardar que a animação inicial termine antes da voz.
    if slide_idx == 4 and stage_idx == 0:
        actions.append({"type": "wait", "ms": 4200})

    buffer: list[str] = []
    segment_idx = 0

    def flush_buffer() -> None:
        nonlocal segment_idx
        if not buffer:
            return
        joined = " ".join(buffer)
        rel_file = f"audio/s{slide_idx + 1:02d}-{stage_idx}-{segment_idx}.mp3"
        actions.append({
            "type": "audio",
            "file": rel_file,
            "text": joined,
        })
        segment_idx += 1
        buffer.clear()

    for line in speech_lines:
        stripped = line.strip()
        # Qualquer linha inteira entre parêntesis é indicação cénica e NUNCA é lida em voz alta.
        if stripped.startswith("(") and stripped.endswith(")"):
            flush_buffer()
            low = stripped.lower()
            if "ampliar" in low:
                actions.append({"type": "zoom", "expanded": True})
                actions.append({"type": "wait", "ms": 450})
            elif "reduzir" in low:
                actions.append({"type": "zoom", "expanded": False})
                actions.append({"type": "wait", "ms": 450})
            else:
                match = re.search(r"(\d+)\s*segundos?", low)
                seconds = int(match.group(1)) if match else 2
                ms = 2300 if slide_idx == 20 else seconds * 1000
                actions.append({"type": "wait", "ms": ms})
        else:
            buffer.append(stripped)

    flush_buffer()
    return actions


def trim_pcm_silence(pcm: bytes, sample_rate: int, channels: int, threshold: int = 220, pad_ms: int = 120) -> bytes:
    """Remove silêncios excessivos no início e no fim do PCM 16-bit, mantendo uma margem limpa."""
    frame_bytes = 2 * channels
    n_frames = len(pcm) // frame_bytes
    if n_frames == 0:
        return pcm
    window = max(1, int(sample_rate * 0.02))  # blocos de 20 ms
    samples = struct.unpack(f"<{n_frames * channels}h", pcm[: n_frames * frame_bytes])

    def block_peak(start_frame: int, end_frame: int) -> int:
        s0 = start_frame * channels
        s1 = end_frame * channels
        return max((abs(v) for v in samples[s0:s1]), default=0)

    first = 0
    while first < n_frames and block_peak(first, min(n_frames, first + window)) < threshold:
        first += window
    last = n_frames
    while last > first and block_peak(max(first, last - window), last) < threshold:
        last -= window

    if first >= last:
        return pcm
    pad_frames = int(sample_rate * (pad_ms / 1000.0))
    start = max(0, first - pad_frames)
    end = min(n_frames, last + pad_frames)
    return pcm[start * frame_bytes : end * frame_bytes]


def wav_or_pcm_to_mp3(raw: bytes, bitrate: int = 96) -> tuple[bytes, float]:
    import lameenc

    if raw[:4] == b"RIFF":
        with wave.open(io.BytesIO(raw), "rb") as w:
            channels = w.getnchannels()
            sample_rate = w.getframerate()
            pcm = w.readframes(w.getnframes())
    else:
        channels = 1
        sample_rate = 24000
        pcm = raw

    pcm = trim_pcm_silence(pcm, sample_rate, channels)
    duration = len(pcm) / float(sample_rate * 2 * channels)

    enc = lameenc.Encoder()
    enc.set_bit_rate(bitrate)
    enc.set_in_sample_rate(sample_rate)
    enc.set_channels(channels)
    enc.set_quality(2)
    mp3 = bytes(enc.encode(pcm) + enc.flush())
    return mp3, duration


def synthesize_gemini_one(
    idx: int,
    total: int,
    dest: Path,
    text: str,
    api_key: str,
    model: str,
    voice: str,
    force: bool,
) -> tuple[str, float, int]:
    if not force and dest.exists() and dest.stat().st_size > 1000:
        return dest.name, 0.0, dest.stat().st_size

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    spoken = gemini_spoken_text(text)
    word_count = max(1, len(spoken.split()))
    # Enviar APENAS o texto português puro; o sotaque PT-PT vem de speechConfig.languageCode.
    payload = json.dumps({
        "contents": [{"parts": [{"text": spoken}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "languageCode": "pt-PT",
                "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}},
            },
        },
    }).encode("utf-8")

    expected_min = max(0.9, word_count * 0.20)
    expected_max = max(5.5, word_count * 0.65 + 4.0)

    for attempt in range(6):
        req = urllib.request.Request(
            url,
            data=payload,
            headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            part = data["candidates"][0]["content"]["parts"][0]["inlineData"]
            raw = base64.b64decode(part["data"])
            mp3, duration = wav_or_pcm_to_mp3(raw)
            if (duration > expected_max or duration < expected_min) and attempt < 3:
                print(
                    f"[{idx:02d}/{total}] Duração fora do esperado em {dest.name} "
                    f"({duration:.1f}s para {word_count} palavras), a repetir...",
                    flush=True,
                )
                time.sleep(1.5)
                continue
            dest.write_bytes(mp3)
            print(f"[{idx:02d}/{total}] {dest.name} ({duration:.1f}s, {len(mp3)//1024} KB, {word_count} palavras)", flush=True)
            return dest.name, duration, len(mp3)
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", errors="ignore")
            if e.code in (429, 500, 503) and attempt < 5:
                wait_s = min(65.0, 4.0 * (attempt + 1))
                m = re.search(r"retry in\s+([0-9.]+)s", body, re.I)
                if m:
                    wait_s = max(wait_s, float(m.group(1)) + 1.5)
                print(f"[{idx:02d}/{total}] HTTP {e.code} em {dest.name}, a aguardar {wait_s:.0f}s...", flush=True)
                time.sleep(wait_s)
                continue
            raise RuntimeError(f"Erro HTTP {e.code} em {dest.name}: {body[:400]}") from e
        except Exception:
            if attempt < 4:
                time.sleep(3.0 * (attempt + 1))
                continue
            raise

    raise RuntimeError(f"Falhou ao gerar {dest.name}")


def synthesize_gemini(
    jobs: list[tuple[Path, str]],
    api_key: str,
    model: str,
    voice: str,
    concurrency: int,
    force: bool,
) -> float:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    total_duration = 0.0
    total = len(jobs)
    with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
        futures = [
            pool.submit(synthesize_gemini_one, idx, total, dest, text, api_key, model, voice, force)
            for idx, (dest, text) in enumerate(jobs, 1)
        ]
        for fut in futures:
            _, dur, _ = fut.result()
            total_duration += dur
    return total_duration


async def synthesize_edge(jobs: list[tuple[Path, str]], voice: str, rate: str, concurrency: int) -> None:
    import edge_tts

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(concurrency)

    async def run_one(dest: Path, text: str) -> None:
        async with sem:
            spoken = edge_spoken_text(text)
            for attempt in range(3):
                try:
                    comm = edge_tts.Communicate(text=spoken, voice=voice, rate=rate)
                    await comm.save(str(dest))
                    return
                except Exception:
                    if attempt == 2:
                        raise
                    await asyncio.sleep(1.5 * (attempt + 1))

    await asyncio.gather(*(run_one(dest, text) for dest, text in jobs))


def main() -> None:
    parser = argparse.ArgumentParser(description="Gerar áudio PT-PT para a apresentação automática de teste.")
    parser.add_argument("--provider", choices=["gemini", "edge"], default="gemini")
    parser.add_argument("--model", default="gemini-3.8-flash-tts")
    parser.add_argument("--voice", default=None, help="Voz (Gemini: Charon/Orus/Puck/Kore...; Edge: pt-PT-DuarteNeural)")
    parser.add_argument("--rate", default="+0%", help="Velocidade da voz (apenas edge-tts)")
    parser.add_argument("--concurrency", type=int, default=3, help="Número de pedidos simultâneos")
    parser.add_argument("--key-file", default=None, help="Ficheiro com a GOOGLE_API_KEY")
    parser.add_argument("--force", action="store_true", help="Regenerar mesmo que o ficheiro já exista")
    args = parser.parse_args()

    html = TARGET_DECK.read_text() if TARGET_DECK.exists() else SOURCE_DECK.read_text()
    notes = json.JSONDecoder().raw_decode(html.split("const notes = ", 1)[1])[0]

    plan: dict[str, list[dict]] = {}
    jobs: list[tuple[Path, str]] = []

    for slide_idx, note in enumerate(notes):
        stages = note.get("stages", [note])
        for stage_idx, stage in enumerate(stages):
            actions = parse_stage_actions(slide_idx, stage_idx, stage["speech"])
            public_actions: list[dict] = []
            for act in actions:
                if act["type"] == "audio":
                    jobs.append((ROOT / act["file"], act["text"]))
                    public_actions.append({"type": "audio", "file": act["file"]})
                else:
                    public_actions.append(act)
            plan[f"{slide_idx}:{stage_idx}"] = public_actions

    if args.provider == "gemini":
        voice = args.voice or "Charon"
        api_key = Path(args.key_file).read_text().strip() if args.key_file else os.environ.get("GOOGLE_API_KEY", "").strip()
        if not api_key:
            raise SystemExit("Defina GOOGLE_API_KEY ou passe --key-file.")
        print(f"A gerar {len(jobs)} segmentos com {args.model} (voz {voice}, pt-PT)...", flush=True)
        total_dur = synthesize_gemini(jobs, api_key, args.model, voice, args.concurrency, args.force)
        print(f"Duração falada gerada: {total_dur / 60:.1f} min ({total_dur:.0f}s)")
    else:
        voice = args.voice or "pt-PT-DuarteNeural"
        print(f"A gerar {len(jobs)} segmentos com edge-tts ({voice}, {args.rate})...", flush=True)
        asyncio.run(synthesize_edge(jobs, voice, args.rate, args.concurrency))

    marker = re.compile(r"const audioPlan = \{.*?\};", re.S)
    plan_js = "const audioPlan = " + json.dumps(plan, ensure_ascii=False) + ";"
    if TARGET_DECK.exists():
        deck_text = TARGET_DECK.read_text()
        if not marker.search(deck_text):
            raise RuntimeError("Marcador `const audioPlan = {...};` não encontrado em apresentacao-teamos-auto.html")
        TARGET_DECK.write_text(marker.sub(lambda _: plan_js, deck_text, count=1))

    total_bytes = sum(dest.stat().st_size for dest, _ in jobs if dest.exists())
    print(f"Concluído: {len(jobs)} ficheiros ({total_bytes / (1024 * 1024):.2f} MB) em {AUDIO_DIR}")


if __name__ == "__main__":
    main()
