# opus-ct2

The native half of the offline translator, loaded at runtime by `crates/opus-ct2`.
It wraps [CTranslate2](https://github.com/OpenNMT/CTranslate2) (MIT),
[oneDNN](https://github.com/uxlfoundation/oneDNN) (Apache-2.0) and
[SentencePiece](https://github.com/google/sentencepiece) (Apache-2.0) behind the C
interface in `opus_ct2.h`, as a single library with no other files to ship.

oneDNN does the matrix math. It is built without OpenMP, which would need another
library next to this one, so each translation uses one processor. Both libraries look
at the processor when they run: without AVX they use older instructions.

## Build

Needs CMake 3.24+, Git and a C++17 compiler. CMake downloads the pinned sources.

```
cmake -S native/opus-ct2 -B native/opus-ct2/build
cmake --build native/opus-ct2/build --config Release --target opus_ct2 --parallel 4
```

| System | Library |
|---|---|
| Windows | `build/Release/opus_ct2.dll` |
| macOS | `build/libopus_ct2.dylib` |
| Linux | `build/libopus_ct2.so` |

## Model

`convert_model.py` downloads the official
[opus-mt-tc-big-en-pt](https://huggingface.co/Helsinki-NLP/opus-mt-tc-big-en-pt)
(CC-BY 4.0), checks it and converts it to int8. It needs [uv](https://docs.astral.sh/uv/).

```
uv run --locked --script native/opus-ct2/convert_model.py local-data/opus-mt-en-pt
```

## Real translation test

Set `OPUS_CT2_LIBRARY` and `OPUS_CT2_MODEL` to absolute paths, then:

```
cargo test --release -p readyomu-opus-ct2 -- --ignored --nocapture --test-threads=1
```
