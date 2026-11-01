//! Reading the capture format: an extensible float header is float32, a format
//! whose arithmetic would divide by zero never reaches the ring, and the
//! canonical rewrite keeps the shape the chain stages walk.

use crate::audio::duplication::format::{
    canonical_float_format, validate_mix_format, SampleFormat,
};

#[test]
fn a_zero_block_align_or_sample_rate_never_reaches_the_ring_arithmetic() {
    // Trims, top-ups and ring bounds all divide by one of the two; a zero
    // panics on the render thread, so the format is refused at the start.
    assert!(validate_mix_format(8, 48_000).is_ok());
    assert!(validate_mix_format(0, 48_000).is_err());
    assert!(validate_mix_format(8, 0).is_err());
}

#[test]
fn an_extensible_float_format_is_recognized() {
    // 40 bytes: WAVEFORMATEX with cbSize=22 followed by the extensible
    // tail, whose SubFormat starts at offset 24.
    let mut format = vec![0u8; 40];
    format[0..2].copy_from_slice(&0xFFFEu16.to_le_bytes());
    format[14..16].copy_from_slice(&32u16.to_le_bytes());
    format[16..18].copy_from_slice(&22u16.to_le_bytes());
    format[24..28].copy_from_slice(&[0x03, 0x00, 0x00, 0x00]);
    assert_eq!(SampleFormat::parse(&format), SampleFormat::Float32);

    format[24..28].copy_from_slice(&[0x01, 0x00, 0x00, 0x00]);
    assert_eq!(SampleFormat::parse(&format), SampleFormat::Int(4));
}

/// A 16-bit stereo plain PCM header, the shape a non-float source format
/// arrives in.
fn int16_stereo_format() -> Vec<u8> {
    let mut format = vec![0u8; 18];
    format[0..2].copy_from_slice(&1u16.to_le_bytes()); // WAVE_FORMAT_PCM
    format[2..4].copy_from_slice(&2u16.to_le_bytes()); // stereo
    format[4..8].copy_from_slice(&96_000u32.to_le_bytes());
    format[12..14].copy_from_slice(&4u16.to_le_bytes());
    format[14..16].copy_from_slice(&16u16.to_le_bytes());
    format
}

#[test]
fn the_canonical_rewrite_is_float32_at_the_same_rate_and_channels() {
    let (format, block_align) = canonical_float_format(&int16_stereo_format(), 96_000).unwrap();
    assert_eq!(SampleFormat::parse(&format), SampleFormat::Float32);
    assert_eq!(block_align, 8);
    // Rate and channel count are the two numbers no stage may change, and the
    // rewrite copies them verbatim.
    assert_eq!(u32::from_le_bytes(format[4..8].try_into().unwrap()), 96_000);
    assert_eq!(u16::from_le_bytes(format[2..4].try_into().unwrap()), 2);
    // The extensible tail is complete, so the mirrors' Initialize sees a whole
    // format and not a bare header.
    assert_eq!(format.len(), 40);
    assert_eq!(u16::from_le_bytes(format[16..18].try_into().unwrap()), 22);
    // A plain stereo source gets the standard stereo mask.
    assert_eq!(u32::from_le_bytes(format[20..24].try_into().unwrap()), 0x3);
}

#[test]
fn the_canonical_rewrite_carries_an_extensible_source_mask_through() {
    let source = int16_stereo_format();
    // Widen to the extensible shape, 4 channels, and lay out a mask.
    let mut format = vec![0u8; 40];
    format[..18].copy_from_slice(&source);
    format[0..2].copy_from_slice(&0xFFFEu16.to_le_bytes());
    format[2..4].copy_from_slice(&4u16.to_le_bytes());
    format[16..18].copy_from_slice(&22u16.to_le_bytes());
    format[20..24].copy_from_slice(&0x60Fu32.to_le_bytes()); // 5.1
    let (format, block_align) = canonical_float_format(&format, 48_000).unwrap();
    assert_eq!(SampleFormat::parse(&format), SampleFormat::Float32);
    assert_eq!(block_align, 16);
    assert_eq!(u16::from_le_bytes(format[2..4].try_into().unwrap()), 4);
    assert_eq!(
        u32::from_le_bytes(format[20..24].try_into().unwrap()),
        0x60F
    );
}

#[test]
fn a_format_too_broken_to_name_channels_declines_the_rewrite() {
    // Two bytes name no channel count; the rewrite hands the decision back and
    // the engine keeps speaking what it read, byte-format paths and all.
    let stub = vec![0u8; 2];
    assert!(canonical_float_format(&stub, 48_000).is_none());
    // A zero channel count is the other decline: arithmetic on it would build
    // a frame of nothing.
    let mut empty = int16_stereo_format();
    empty[2..4].copy_from_slice(&0u16.to_le_bytes());
    assert!(canonical_float_format(&empty, 48_000).is_none());
}
