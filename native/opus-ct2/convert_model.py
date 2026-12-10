# /// script
# requires-python = "==3.12.*"
# dependencies = [
#   "ctranslate2==4.9.2",
#   "sentencepiece==0.2.1",
#   "torch==2.15.0",
#   "transformers==5.24.0",
# ]
#
# [tool.uv.sources]
# torch = { index = "pytorch-cpu" }
#
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
# ///
"""Downloads the official OPUS-MT English to Portuguese model and converts it.

Usage: uv run --locked --script convert_model.py OUTPUT_FOLDER

Packages are pinned, with hashes, in convert_model.py.lock.
"""

import hashlib
import sys
import tempfile
import urllib.request
from pathlib import Path

from ctranslate2.converters import TransformersConverter

# Helsinki-NLP/opus-mt-tc-big-en-pt, CC-BY 4.0.
REPOSITORY = "https://huggingface.co/Helsinki-NLP/opus-mt-tc-big-en-pt"
REVISION = "9f2863d807ecf91a374bdbecb8d01e402e90622e"
SHA256 = {
    "config.json": "ca76b1818f066007e94fb2519c0752320cee36a5d4947bf7ef4477c845feacc5",
    "generation_config.json": "0cf63469feb877c42fee042a5e9f429117297abee3d5641a4c347fec09597126",
    "model.safetensors": "f1772ec97f6cb5b942bb6a5555a04272960a228a523f7ed47e24014236aa1716",
    "source.spm": "7a7fcf812cf03a5785daa35d4932bbbe69e7e605c0fe56fce5a3f731d6c355aa",
    "special_tokens_map.json": "09059cedc26bc46bc09a52f05b92d4922e11917e87f3b92059bb1a63a59ab2c4",
    "target.spm": "b3cf20ccd4e48a89882cfdba157c05fa1cd71a6b69517dfc80e3a34d387ea91f",
    "tokenizer_config.json": "ad3762b908f346ceb1427259c041728c5e113a137e88b3e8153f6d8d62e9ceed",
    "vocab.json": "dad10ad0acbf34ad92af16cb37fd71732d2b73851274698d58c5439386b506a1",
}


def download(name: str, folder: Path) -> None:
    path = folder / name
    urllib.request.urlretrieve(f"{REPOSITORY}/resolve/{REVISION}/{name}", path)
    with path.open("rb") as file:
        found = hashlib.file_digest(file, "sha256").hexdigest()
    if found != SHA256[name]:
        sys.exit(f"{name}: expected SHA-256 {SHA256[name]}, found {found}")


def main() -> None:
    output = Path(sys.argv[1])
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary)
        for name in SHA256:
            download(name, folder)
        converter = TransformersConverter(
            str(folder), copy_files=["source.spm", "target.spm"]
        )
        converter.convert(str(output), quantization="int8", force=True)


if __name__ == "__main__":
    main()
