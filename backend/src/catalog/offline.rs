use super::{Package, PackageFile};

/// Where the author publishes the package, at a fixed commit: what the app downloads
/// never changes with the repository.
const HOME: &str = "https://huggingface.co/EduardoVinicius/readyomu-offline-translation/resolve/53a3236cb2bd9703e10dd98dda3e1d08c44fbfb4/en-pt";

const MODEL_LICENSE: &str = "CC-BY-4.0";

/// The packages of the offline translator. The first one has the model.
pub fn offline_packages() -> Vec<Package> {
    // Converted by native/opus-ct2/convert_model.py from Helsinki-NLP/opus-mt-tc-big-en-pt.
    let files = [
        (
            "config.json",
            233,
            "72901fbd8abd89fb5cf4a388f26fc681f5c4c58a1e1a88b30b879f107270e7ee",
        ),
        (
            "model.bin",
            235_625_373,
            "5c2b607d9f0c00e935a00a497aa4c523225288697fbca57ddb7f9ee96fe80006",
        ),
        (
            "shared_vocabulary.json",
            1_063_207,
            "c27223d6d29d670bfab4f6b7e073694ba1479ca9a3a9e723a5d0996989a84ff0",
        ),
        (
            "source.spm",
            802_741,
            "7a7fcf812cf03a5785daa35d4932bbbe69e7e605c0fe56fce5a3f731d6c355aa",
        ),
        (
            "target.spm",
            824_855,
            "b3cf20ccd4e48a89882cfdba157c05fa1cd71a6b69517dfc80e3a34d387ea91f",
        ),
    ];
    let files = files.map(|(name, size, sha256)| PackageFile {
        name,
        url: format!("{HOME}/{name}"),
        size,
        sha256: sha256.to_owned(),
        license: MODEL_LICENSE,
    });
    vec![Package {
        id: "en-pt",
        files: files.into(),
    }]
}
