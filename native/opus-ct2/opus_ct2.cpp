#include "opus_ct2.h"

#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

#include <ctranslate2/translator.h>
#include <sentencepiece_processor.h>

struct opus_ct2_translator {
    std::unique_ptr<ctranslate2::Translator> translator;
    sentencepiece::SentencePieceProcessor source;
    sentencepiece::SentencePieceProcessor target;
};

namespace {

// Bounds a confused decoder that never ends the sentence.
constexpr size_t kMaxDecodingLength = 512;

// Greedy decoding: hover needs latency more than the small quality edge of a
// wider beam.
ctranslate2::TranslationOptions options() {
    ctranslate2::TranslationOptions options;
    options.beam_size = 1;
    options.max_decoding_length = kMaxDecodingLength;
    return options;
}

char* copy_text(const std::string& text) {
    auto* copy = static_cast<char*>(std::malloc(text.size() + 1));
    if (copy) {
        std::memcpy(copy, text.c_str(), text.size() + 1);
    }
    return copy;
}

}  // namespace

// No exception may cross the C interface, so each entry point catches them all.

int32_t opus_ct2_create(const char* model_dir,
                        int32_t threads,
                        opus_ct2_translator** out) {
    if (!model_dir || !out) {
        return OPUS_CT2_INVALID_ARGUMENT;
    }
    *out = nullptr;
    try {
        const std::string dir(model_dir);
        auto handle = std::make_unique<opus_ct2_translator>();
        if (!handle->source.Load(dir + "/source.spm").ok() ||
            !handle->target.Load(dir + "/target.spm").ok()) {
            return OPUS_CT2_FAILURE;
        }
        ctranslate2::ReplicaPoolConfig config;
        if (threads > 0) {
            config.num_threads_per_replica = static_cast<size_t>(threads);
        }
        handle->translator = std::make_unique<ctranslate2::Translator>(
            dir, ctranslate2::Device::CPU, ctranslate2::ComputeType::INT8,
            std::vector<int>{0}, /*tensor_parallel=*/false, config);
        *out = handle.release();
        return OPUS_CT2_OK;
    } catch (...) {
        return OPUS_CT2_FAILURE;
    }
}

void opus_ct2_destroy(opus_ct2_translator* translator) {
    try {
        delete translator;
    } catch (...) {
    }
}

int32_t opus_ct2_translate(const opus_ct2_translator* translator,
                           const char* text,
                           const char* target_token,
                           char** out) {
    if (!translator || !text || !target_token || !out) {
        return OPUS_CT2_INVALID_ARGUMENT;
    }
    *out = nullptr;
    try {
        std::vector<std::string> tokens;
        if (!translator->source.Encode(text, &tokens).ok()) {
            return OPUS_CT2_FAILURE;
        }
        if (target_token[0] != '\0') {
            tokens.insert(tokens.begin(), target_token);
        }
        // Without the end token, Marian models fall into repetition loops.
        tokens.emplace_back("</s>");
        const auto results =
            translator->translator->translate_batch({std::move(tokens)}, options());
        if (results.size() != 1 || results[0].hypotheses.empty()) {
            return OPUS_CT2_FAILURE;
        }
        std::string decoded;
        if (!translator->target.Decode(results[0].output(), &decoded).ok()) {
            return OPUS_CT2_FAILURE;
        }
        *out = copy_text(decoded);
        return *out ? OPUS_CT2_OK : OPUS_CT2_FAILURE;
    } catch (...) {
        return OPUS_CT2_FAILURE;
    }
}

void opus_ct2_result_destroy(char* result) {
    std::free(result);
}
