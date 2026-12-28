use super::*;

const INVALID: Result<(), DomainError> = Err(DomainError::InvalidValue);

fn shape(size: f64, points: &[f64], pressures: Option<&[f64]>) -> Result<(), DomainError> {
    let pressures = pressures.map(<[f64]>::to_vec);
    StrokeShape::new(size, points.to_vec(), pressures).map(|_| ())
}

#[test]
fn every_tool_is_read_back_from_its_tag() {
    for tool in [StrokeTool::Pen, StrokeTool::Marker] {
        assert_eq!(StrokeTool::from_tag(tool.tag()), Some(tool));
    }
    for unknown in ["", "Pen", "eraser"] {
        assert_eq!(StrokeTool::from_tag(unknown), None, "{unknown}");
    }
}

#[test]
fn only_a_pen_may_have_no_color_of_its_own() {
    let blue = Color::from_hex("#1e2a3b");
    assert_eq!(StrokeTool::Pen.check_color(None), Ok(()));
    assert_eq!(StrokeTool::Pen.check_color(blue), Ok(()));
    assert_eq!(StrokeTool::Marker.check_color(blue), Ok(()));
    let missing = StrokeTool::Marker.check_color(None);
    assert_eq!(missing, Err(DomainError::InvalidColor));
}

#[test]
fn a_stroke_has_a_width() {
    for fine in [1.0, 2.5, 100.0] {
        assert_eq!(shape(fine, &[0.0, 0.0], None), Ok(()), "{fine}");
    }
    for bad in [0.0, 0.9, 100.1, -4.0, f64::NAN, f64::INFINITY] {
        assert_eq!(shape(bad, &[0.0, 0.0], None), INVALID, "{bad}");
    }
}

#[test]
fn a_dot_is_a_stroke_and_nothing_is_not() {
    assert_eq!(shape(4.0, &[1.0, 2.0], None), Ok(()));
    assert_eq!(shape(4.0, &[], None), INVALID);
    assert_eq!(shape(4.0, &[1.0, 2.0, 3.0], None), INVALID, "half a point");
}

#[test]
fn every_point_is_on_the_board() {
    let edge = [-1_000_000.0, 1_000_000.0];
    assert_eq!(shape(4.0, &edge, None), Ok(()));
    for bad in [
        1_000_000.1,
        -1_000_000.1,
        f64::NAN,
        f64::INFINITY,
        f64::NEG_INFINITY,
    ] {
        assert_eq!(shape(4.0, &[0.0, 0.0, bad, 0.0], None), INVALID, "{bad}");
        assert_eq!(shape(4.0, &[0.0, 0.0, 0.0, bad], None), INVALID, "{bad}");
    }
}

#[test]
fn a_stroke_has_a_limit_of_points() {
    let long = vec![0.5; MAX_STROKE_POINTS * 2];
    assert_eq!(shape(4.0, &long, None), Ok(()));
    let longer = vec![0.5; MAX_STROKE_POINTS * 2 + 2];
    assert_eq!(shape(4.0, &longer, None), INVALID);
}

#[test]
fn there_is_one_pressure_for_each_point() {
    let points = [0.0, 0.0, 10.0, 10.0];
    assert_eq!(shape(4.0, &points, Some(&[0.0, 1.0])), Ok(()));
    for wrong in [&[][..], &[0.5], &[0.5, 0.5, 0.5]] {
        assert_eq!(shape(4.0, &points, Some(wrong)), INVALID, "{wrong:?}");
    }
    for bad in [-0.1, 1.1, f64::NAN] {
        assert_eq!(shape(4.0, &points, Some(&[0.5, bad])), INVALID, "{bad}");
    }
}

#[test]
fn what_is_too_fine_to_show_is_rounded_away() {
    let points = vec![10.123_456, -20.987_654, 3.0, 0.04];
    let shape = StrokeShape::new(4.0, points, Some(vec![0.123_456, 1.0])).unwrap();
    assert_eq!(shape.points(), [10.1, -21.0, 3.0, 0.0]);
    assert_eq!(shape.pressures(), Some(&[0.12, 1.0][..]));
    assert_eq!(shape.len(), 2);
    assert!(!shape.is_empty());
}

#[test]
fn the_time_of_a_stroke_is_one_a_screen_can_tell() {
    // The last moment a JavaScript date reaches.
    const LAST: i64 = 8_640_000_000_000_000;
    for fine in [0, 1_798_329_600_000, LAST] {
        assert_eq!(check_drawn_at(fine), Ok(()), "{fine}");
    }
    for bad in [-1, LAST + 1, i64::MIN, i64::MAX] {
        assert_eq!(check_drawn_at(bad), INVALID, "{bad}");
    }
}

#[test]
fn a_board_has_a_limit_of_strokes_and_of_points() {
    let full = Err(DomainError::CanvasFull);
    assert_eq!(check_drawing_size(0, 0), Ok(()));
    let most = check_drawing_size(MAX_CANVAS_STROKES, MAX_CANVAS_POINTS);
    assert_eq!(most, Ok(()));
    assert_eq!(check_drawing_size(MAX_CANVAS_STROKES + 1, 0), full);
    assert_eq!(check_drawing_size(1, MAX_CANVAS_POINTS + 1), full);
}
