//! An .ico for Windows shortcuts, holding PNG pictures as Windows reads them from Vista on.

use image::codecs::png::PngEncoder;
use image::imageops::FilterType;
use image::{ExtendedColorType, ImageEncoder, ImageFormat};

const SIZES: [u32; 7] = [16, 24, 32, 48, 64, 128, 256];

pub fn from_png(png: &[u8]) -> Option<Vec<u8>> {
    let source = image::load_from_memory_with_format(png, ImageFormat::Png)
        .ok()?
        .into_rgba8();
    let mut pictures = Vec::with_capacity(SIZES.len());
    for size in SIZES {
        let picture = if source.dimensions() == (size, size) {
            source.clone()
        } else {
            image::imageops::resize(&source, size, size, FilterType::Lanczos3)
        };
        let mut encoded = Vec::new();
        PngEncoder::new(&mut encoded)
            .write_image(picture.as_raw(), size, size, ExtendedColorType::Rgba8)
            .ok()?;
        pictures.push((size, encoded));
    }

    let count = u16::try_from(pictures.len()).ok()?;
    let mut ico = Vec::new();
    ico.extend_from_slice(&0u16.to_le_bytes());
    ico.extend_from_slice(&1u16.to_le_bytes());
    ico.extend_from_slice(&count.to_le_bytes());
    let mut offset = 6 + 16 * u32::from(count);
    for (size, encoded) in &pictures {
        // 256 is written as 0, the format's only way to say it.
        let side = u8::try_from(*size).unwrap_or(0);
        let length = u32::try_from(encoded.len()).ok()?;
        ico.extend_from_slice(&[side, side, 0, 0]);
        ico.extend_from_slice(&1u16.to_le_bytes());
        ico.extend_from_slice(&32u16.to_le_bytes());
        ico.extend_from_slice(&length.to_le_bytes());
        ico.extend_from_slice(&offset.to_le_bytes());
        offset += length;
    }
    for (_, encoded) in &pictures {
        ico.extend_from_slice(encoded);
    }
    Some(ico)
}

#[cfg(test)]
mod tests {
    use super::{SIZES, from_png};

    #[test]
    fn holds_every_size_as_png() {
        let png = include_bytes!("../../../icons/app-icons/window/ghost.png");
        let ico = from_png(png).unwrap();
        assert_eq!(&ico[..6], &[0, 0, 1, 0, 7, 0]);
        assert_eq!(SIZES.len(), 7);
        for (index, size) in SIZES.iter().enumerate() {
            let entry = &ico[6 + 16 * index..6 + 16 * (index + 1)];
            assert_eq!(u32::from(entry[0]), size % 256);
            let length = u32::from_le_bytes(entry[8..12].try_into().unwrap()) as usize;
            let offset = u32::from_le_bytes(entry[12..16].try_into().unwrap()) as usize;
            assert!(ico[offset..offset + length].starts_with(b"\x89PNG"));
        }
        assert!(from_png(b"not a png").is_none());
    }
}
