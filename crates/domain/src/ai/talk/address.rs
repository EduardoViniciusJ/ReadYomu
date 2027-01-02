//! Which addresses are of the internet. A tool that opens pages could also open what runs
//! on the computer of the user and in their network. Only the plain form is taken: the
//! others (`http://2130706433`, `http:\\127.0.0.1`) are read by each program in its own way.

/// Names that no one outside has.
const PRIVATE: [&str; 10] = [
    "localhost",
    "localdomain",
    "local",
    "internal",
    "intranet",
    "private",
    "corp",
    "home",
    "lan",
    "arpa",
];

/// `http` or `https`, and a name with a dot: never a number, nor a name of the local
/// network. A public name may still lead there, which only who looks it up can tell.
pub(super) fn is_public(address: &str) -> bool {
    let Some((scheme, rest)) = address.split_once("://") else {
        return false;
    };
    let is_web = ["http", "https"]
        .iter()
        .any(|web| scheme.eq_ignore_ascii_case(web));
    let is_odd = |c: char| c == '\\' || c.is_whitespace() || c.is_control();
    if !is_web || rest.contains(is_odd) {
        return false;
    }
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let (name, port) = host.split_once(':').unwrap_or((host, ""));
    port.bytes().all(|byte| byte.is_ascii_digit()) && is_public_name(name)
}

fn is_public_name(name: &str) -> bool {
    let name = name.strip_suffix('.').unwrap_or(name).to_ascii_lowercase();
    let is_label = |label: &str| {
        let is_plain = |byte: u8| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_';
        !label.is_empty() && label.bytes().all(is_plain)
    };
    let Some((_, last)) = name.rsplit_once('.') else {
        return false;
    };
    // Numbers at the end are an address, in any of its forms.
    let is_word = last.starts_with(|c: char| c.is_ascii_lowercase());
    name.split('.').all(is_label) && is_word && !PRIVATE.contains(&last)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_of_the_internet_is_public() {
        for address in [
            "https://example.com",
            "HTTP://Example.com./a?b=http://127.0.0.1#c",
            "https://pt.wikipedia.org:443/wiki/Água",
            "https://xn--bcher-kva.example/a@b",
            "https://10.example.com/",
        ] {
            assert!(is_public(address), "{address}");
        }
    }

    #[test]
    fn what_is_on_the_computer_or_in_its_network_is_not() {
        for address in [
            "",
            "example.com",
            "//example.com",
            "file:///C:/a.txt",
            "file://example.com/a.txt",
            "ftp://example.com",
            "view-source:http://example.com",
            "http://",
            "http:///example.com",
            "http://localhost:8080",
            "http://LOCALHOST./",
            "http://app.localhost",
            "http://printer",
            "http://printer.local",
            "http://router.home.arpa",
            "http://127.0.0.1",
            "http://127.1",
            "http://127.0.0.1.",
            "http://0x7f.0.0.0x1",
            "http://2130706433",
            "http://192.168.0.1:80/a",
            "http://8.8.8.8",
            "http://[::1]/",
            "http://[::ffff:127.0.0.1]/",
            "http://example.com@127.0.0.1/",
            "http://example.com:80@127.0.0.1/",
            "http://127.0.0.1\\.example.com/",
            "http:\\\\127.0.0.1/",
            "http://local\thost.com/",
            "http://a b.com",
            "http://127%2e0.0.1.com/",
            "http://１２７.０.０.１/",
            "http://127。0。0。1/",
            "http://a..com",
        ] {
            assert!(!is_public(address), "{address}");
        }
    }
}
