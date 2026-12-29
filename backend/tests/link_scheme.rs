//! What the app writes for `readyomu://` links. The registry is never touched here.

use std::path::Path;

use readyomu_domain::APP_IDENTIFIER;
use readyomu_lib::link_scheme::{Entry, entries, should_register};

#[test]
fn only_the_release_build_of_the_app_takes_the_links() {
    assert!(should_register(false, APP_IDENTIFIER));
    assert!(!should_register(true, APP_IDENTIFIER));
    assert!(!should_register(false, "com.readyomu.desktop.test"));
    assert!(!should_register(true, "com.readyomu.desktop.test"));
}

#[test]
fn a_link_opens_this_program_with_the_link_as_one_argument() {
    let exe = Path::new(r"C:\Program Files\ReadYomu\readyomu.exe");
    let quoted = r#""C:\Program Files\ReadYomu\readyomu.exe""#;
    let entry = |key, name, value: String| Entry { key, name, value };
    let class = r"Software\Classes\readyomu";
    let expected = vec![
        entry(class, "", "URL:ReadYomu".into()),
        entry(class, "URL Protocol", String::new()),
        entry(
            r"Software\Classes\readyomu\DefaultIcon",
            "",
            format!("{quoted},0"),
        ),
        entry(
            r"Software\Classes\readyomu\shell\open\command",
            "",
            format!("{quoted} \"%1\""),
        ),
    ];
    assert_eq!(entries(exe), expected);
}
