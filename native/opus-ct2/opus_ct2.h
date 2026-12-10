// C interface of the OPUS-MT translator: CTranslate2 (int8, CPU) plus
// SentencePiece. Plain UTF-8 text in, translated UTF-8 text out.
#pragma once
#include <stdint.h>

#ifdef _WIN32
#define OPUS_CT2_API __declspec(dllexport)
#else
#define OPUS_CT2_API __attribute__((visibility("default")))
#endif

#ifdef __cplusplus
extern "C" {
#endif

enum opus_ct2_status {
    OPUS_CT2_OK = 0,
    OPUS_CT2_INVALID_ARGUMENT = 1,
    OPUS_CT2_FAILURE = 2,
};

typedef struct opus_ct2_translator opus_ct2_translator;

// Loads the model in `model_dir`, which also holds source.spm and target.spm.
// `threads` <= 0 keeps the library default. On OPUS_CT2_OK, *out receives a
// handle to release with opus_ct2_destroy.
OPUS_CT2_API int32_t opus_ct2_create(const char* model_dir,
                                     int32_t threads,
                                     opus_ct2_translator** out);

OPUS_CT2_API void opus_ct2_destroy(opus_ct2_translator* translator);

// Translates one sentence. `target_token` picks the language in multi-target
// models (e.g. ">>pob<<"); "" means none. On OPUS_CT2_OK, *out receives a
// string to release with opus_ct2_result_destroy. Safe to call from several
// threads at once.
OPUS_CT2_API int32_t opus_ct2_translate(const opus_ct2_translator* translator,
                                        const char* text,
                                        const char* target_token,
                                        char** out);

OPUS_CT2_API void opus_ct2_result_destroy(char* result);

#ifdef __cplusplus
}
#endif
