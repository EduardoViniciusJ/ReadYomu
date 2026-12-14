//! DRM is detected and refused; the reader never tries to remove it.

use quick_xml::events::Event;
use readyomu_domain::FormatError;

use super::{
    archive::{Archive, MAX_XML_SIZE},
    xml::{attribute, decode, reader},
};

/// Font obfuscation (IDPF and Adobe) only scrambles fonts; the text stays readable.
const FONT_OBFUSCATION: [&str; 2] = [
    "http://www.idpf.org/2008/embedding",
    "http://ns.adobe.com/pdf/enc#RC",
];

/// Adobe ADEPT leaves `rights.xml`; any encryption other than font obfuscation
/// in `encryption.xml` means the content cannot be read.
pub fn check(archive: &mut Archive) -> Result<(), FormatError> {
    if archive.contains("META-INF/rights.xml") {
        return Err(FormatError::DrmProtected);
    }
    match archive.read("META-INF/encryption.xml", MAX_XML_SIZE)? {
        Some(bytes) if encrypts_content(&decode(&bytes)) => Err(FormatError::DrmProtected),
        _ => Ok(()),
    }
}

/// An unreadable `encryption.xml` counts as encrypted: it cannot be ruled out.
fn encrypts_content(xml: &str) -> bool {
    let mut reader = reader(xml);
    loop {
        match reader.read_event() {
            Ok(Event::Start(element) | Event::Empty(element))
                if element.local_name().as_ref() == "EncryptionMethod" =>
            {
                let algorithm = attribute(&element, "Algorithm").unwrap_or_default();
                if !FONT_OBFUSCATION.contains(&algorithm.as_str()) {
                    return true;
                }
            }
            Ok(Event::Eof) => return false,
            Err(_) => return true,
            Ok(_) => {}
        }
    }
}
