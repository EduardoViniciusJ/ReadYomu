//! The pages a publisher printed in a book, to name where a passage is.

use crate::Location;

/// Where the page `label` starts. Labels are text: they may be roman or skip numbers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PageMark {
    pub label: String,
    pub at: Location,
}

/// The label of the last mark, in the order of the list, that starts at or before `at`.
/// `None` before the first one: the book says nothing about those pages.
pub fn page_at(marks: &[PageMark], at: Location) -> Option<&str> {
    let before = marks.iter().rev().find(|mark| mark.at <= at);
    before.map(|mark| mark.label.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mark(label: &str, segment: u32, offset: u32) -> PageMark {
        PageMark {
            label: label.into(),
            at: Location { segment, offset },
        }
    }

    fn at(segment: u32, offset: u32) -> Location {
        Location { segment, offset }
    }

    fn marks() -> Vec<PageMark> {
        vec![mark("ii", 0, 10), mark("1", 0, 500), mark("2", 1, 0)]
    }

    #[test]
    fn a_point_takes_the_last_mark_before_it() {
        let marks = marks();
        assert_eq!(page_at(&marks, at(0, 700)), Some("1"));
        assert_eq!(page_at(&marks, at(1, 40)), Some("2"));
        assert_eq!(page_at(&marks, at(0, 20)), Some("ii"));
    }

    #[test]
    fn a_point_exactly_on_a_mark_is_on_that_page() {
        let marks = marks();
        assert_eq!(page_at(&marks, at(0, 500)), Some("1"));
        assert_eq!(page_at(&marks, at(1, 0)), Some("2"));
    }

    #[test]
    fn before_the_first_mark_or_without_marks_there_is_no_page() {
        assert_eq!(page_at(&marks(), at(0, 9)), None);
        assert_eq!(page_at(&[], at(3, 3)), None);
    }

    #[test]
    fn marks_out_of_order_keep_the_order_of_the_list() {
        let marks = vec![mark("5", 2, 0), mark("4", 1, 0), mark("9", 3, 0)];
        assert_eq!(page_at(&marks, at(2, 50)), Some("4"));
    }
}
