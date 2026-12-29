use readyomu_domain::TranslatorId::{self, Bing, Google, Offline};

use crate::Scope;

/// Who may translate, in order. Nothing online comes after the offline one, so a
/// user who chose it never has text sent out.
pub(crate) fn order_for(chosen: TranslatorId, scope: Scope) -> &'static [TranslatorId] {
    match (scope, chosen) {
        (Scope::OfflineOnly, _) | (Scope::Chosen, Offline) => &[Offline],
        (Scope::Chosen, Google) => &[Google, Bing, Offline],
        (Scope::Chosen, Bing) => &[Bing, Google, Offline],
    }
}
