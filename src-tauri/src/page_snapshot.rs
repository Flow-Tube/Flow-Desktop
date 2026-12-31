//! A small picture of the page a window shows, for its tab's hover card (#1189). Each web view
//! draws one of itself; nothing here reads the screen.

use std::time::Duration;

use serde::Deserialize;
use tauri::webview::PlatformWebview;
use tokio::sync::oneshot::Sender;

/// Twice the card's width, for screens with two pixels to a point.
#[cfg_attr(mobile, allow(dead_code))]
const WIDTH: u32 = 512;
/// A hidden window may never draw one.
const TIMEOUT: Duration = Duration::from_secs(3);

/// The part of the window to keep, in fractions of its size, so the interface size doesn't matter.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Area {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

impl Area {
    /// The area in a window `width` by `height`, kept inside it, as x, y, width and height.
    #[cfg_attr(mobile, allow(dead_code))]
    fn within(self, width: f64, height: f64) -> Option<(f64, f64, f64, f64)> {
        let left = self.left.clamp(0.0, 1.0);
        let top = self.top.clamp(0.0, 1.0);
        let w = self.width.min(1.0 - left) * width;
        let h = self.height.min(1.0 - top) * height;
        (w >= 1.0 && h >= 1.0).then_some((left * width, top * height, w, h))
    }
}

/// A JPEG of `area` of the page in `window`, or `None` when it can't be drawn.
pub async fn take<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    area: Area,
) -> Option<Vec<u8>> {
    let (done, picture) = tokio::sync::oneshot::channel();
    window
        .with_webview(move |webview| capture(&webview, area, done))
        .ok()?;
    let picture = tokio::time::timeout(TIMEOUT, picture).await.ok()?.ok()?;
    tokio::task::spawn_blocking(move || finish(picture, area))
        .await
        .ok()?
}

/// Phones have no tab bar to show a picture in, so none is drawn: dropping `done` answers `None`.
#[cfg(mobile)]
type Picture = Vec<u8>;

#[cfg(mobile)]
#[allow(clippy::unnecessary_wraps)]
fn finish(jpeg: Picture, _area: Area) -> Option<Vec<u8>> {
    Some(jpeg)
}

#[cfg(mobile)]
fn capture(_webview: &PlatformWebview, _area: Area, _done: Sender<Picture>) {}

#[cfg(target_os = "macos")]
type Picture = Vec<u8>;

#[cfg(target_os = "macos")]
#[allow(clippy::unnecessary_wraps)]
fn finish(jpeg: Picture, _area: Area) -> Option<Vec<u8>> {
    Some(jpeg)
}

#[cfg(target_os = "macos")]
fn capture(webview: &PlatformWebview, area: Area, done: Sender<Picture>) {
    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use objc2_core_foundation::{CGPoint, CGRect, CGSize};

    let done = std::cell::Cell::new(Some(done));
    // SAFETY: `inner()` is the live WKWebView, and this closure and the completion handler run on
    // the main thread, where AppKit objects may be used.
    unsafe {
        let Some(view) = webview.inner().cast::<AnyObject>().as_ref() else {
            return;
        };
        let bounds: CGRect = msg_send![view, bounds];
        let Some((x, y, width, height)) = area.within(bounds.size.width, bounds.size.height) else {
            return;
        };
        let rect = CGRect::new(CGPoint::new(x, y), CGSize::new(width, height));
        let points: Retained<AnyObject> =
            msg_send![class!(NSNumber), numberWithDouble: f64::from(WIDTH) / 2.0];
        let configuration: Retained<AnyObject> = msg_send![class!(WKSnapshotConfiguration), new];
        let _: () = msg_send![&configuration, setRect: rect];
        let _: () = msg_send![&configuration, setSnapshotWidth: &*points];
        let _: () = msg_send![&configuration, setAfterScreenUpdates: false];
        let handler = RcBlock::new(move |image: *mut AnyObject, _error: *mut AnyObject| {
            if let (Some(image), Some(done)) = (image.as_ref(), done.take())
                && let Some(jpeg) = jpeg_of(image)
            {
                let _ = done.send(jpeg);
            }
        });
        let _: () = msg_send![
            view,
            takeSnapshotWithConfiguration: &*configuration,
            completionHandler: &*handler
        ];
    }
}

/// # Safety
/// `image` is a live `NSImage`, used on the main thread.
#[cfg(target_os = "macos")]
unsafe fn jpeg_of(image: &objc2::runtime::AnyObject) -> Option<Vec<u8>> {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};

    /// `NSBitmapImageFileTypeJPEG`.
    const JPEG: usize = 3;
    // SAFETY: plain AppKit conversions, each checked for nil before the next.
    unsafe {
        let tiff: Option<Retained<AnyObject>> = msg_send![image, TIFFRepresentation];
        let bitmap: Option<Retained<AnyObject>> =
            msg_send![class!(NSBitmapImageRep), imageRepWithData: &*tiff?];
        let properties: Retained<AnyObject> = msg_send![class!(NSDictionary), dictionary];
        let data: Option<Retained<AnyObject>> =
            msg_send![&*bitmap?, representationUsingType: JPEG, properties: &*properties];
        let data = data?;
        let length: usize = msg_send![&data, length];
        let bytes: *const std::ffi::c_void = msg_send![&data, bytes];
        (!bytes.is_null() && length > 0)
            .then(|| std::slice::from_raw_parts(bytes.cast::<u8>(), length).to_vec())
    }
}

#[cfg(target_os = "linux")]
type Picture = image::DynamicImage;

#[cfg(target_os = "linux")]
#[allow(clippy::needless_pass_by_value)]
fn finish(picture: Picture, _area: Area) -> Option<Vec<u8>> {
    shrink(&picture)
}

#[cfg(target_os = "linux")]
#[allow(clippy::cast_possible_truncation)]
fn capture(webview: &PlatformWebview, area: Area, done: Sender<Picture>) {
    use gtk::prelude::WidgetExt;
    use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt};

    let view = webview.inner();
    let size = (
        f64::from(view.allocated_width()),
        f64::from(view.allocated_height()),
    );
    let Some((x, y, width, height)) = area.within(size.0, size.1) else {
        return;
    };
    view.snapshot(
        SnapshotRegion::Visible,
        SnapshotOptions::NONE,
        gtk::gio::Cancellable::NONE,
        move |surface| {
            let pixels = surface.ok().and_then(|surface| {
                gtk::gdk::pixbuf_get_from_surface(
                    &surface,
                    x as i32,
                    y as i32,
                    width as i32,
                    height as i32,
                )
            });
            if let Some(picture) = pixels.and_then(|pixels| rgb_of(&pixels)) {
                let _ = done.send(picture);
            }
        },
    );
}

#[cfg(target_os = "linux")]
fn rgb_of(pixels: &gtk::gdk_pixbuf::Pixbuf) -> Option<image::DynamicImage> {
    let width = usize::try_from(pixels.width()).ok()?;
    let channels = usize::try_from(pixels.n_channels()).ok()?;
    let stride = usize::try_from(pixels.rowstride()).ok()?;
    let bytes = pixels.read_pixel_bytes();
    // The last row may be shorter than the stride, but never shorter than its pixels.
    let rgb: Vec<u8> = bytes
        .chunks(stride)
        .flat_map(|row| row.chunks_exact(channels).take(width))
        .flat_map(|pixel| [pixel[0], pixel[1], pixel[2]])
        .collect();
    image::RgbImage::from_raw(
        u32::try_from(pixels.width()).ok()?,
        u32::try_from(pixels.height()).ok()?,
        rgb,
    )
    .map(image::DynamicImage::ImageRgb8)
}

/// `WebView2` only draws the whole window, so `finish` cuts the area out.
#[cfg(windows)]
type Picture = Vec<u8>;

#[cfg(windows)]
#[allow(clippy::needless_pass_by_value)]
fn finish(jpeg: Picture, area: Area) -> Option<Vec<u8>> {
    shrink(&cut(&image::load_from_memory(&jpeg).ok()?, area)?)
}

#[cfg(windows)]
fn capture(webview: &PlatformWebview, _area: Area, done: Sender<Picture>) {
    use webview2_com::CapturePreviewCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_JPEG;
    use windows::Win32::UI::Shell::SHCreateMemStream;

    // SAFETY: called on the thread the web view lives on, which also runs the handler.
    unsafe {
        let Ok(page) = webview.controller().CoreWebView2() else {
            return;
        };
        let Some(stream) = SHCreateMemStream(None) else {
            return;
        };
        let written = stream.clone();
        let handler = CapturePreviewCompletedHandler::create(Box::new(move |result| {
            if result.is_ok()
                && let Some(jpeg) = bytes_of(&written)
            {
                let _ = done.send(jpeg);
            }
            Ok(())
        }));
        if let Err(error) = page.CapturePreview(
            COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_JPEG,
            &stream,
            &handler,
        ) {
            tracing::debug!(%error, "page_snapshot_failed");
        }
    }
}

/// # Safety
/// `stream` is a memory stream used on its own thread.
#[cfg(windows)]
unsafe fn bytes_of(stream: &windows::Win32::System::Com::IStream) -> Option<Vec<u8>> {
    use windows::Win32::System::Com::{STREAM_SEEK_END, STREAM_SEEK_SET};

    let mut length = 0u64;
    // SAFETY: `bytes` holds `length` bytes, which is how much is read into it.
    unsafe {
        stream
            .Seek(0, STREAM_SEEK_END, Some(&raw mut length))
            .ok()?;
        stream.Seek(0, STREAM_SEEK_SET, None).ok()?;
        let size = u32::try_from(length).ok()?;
        let mut bytes = vec![0u8; size as usize];
        let mut read = 0u32;
        stream
            .Read(bytes.as_mut_ptr().cast(), size, Some(&raw mut read))
            .ok()
            .ok()?;
        bytes.truncate(read as usize);
        Some(bytes)
    }
}

#[cfg(any(windows, test))]
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn cut(picture: &image::DynamicImage, area: Area) -> Option<image::DynamicImage> {
    let (x, y, width, height) =
        area.within(f64::from(picture.width()), f64::from(picture.height()))?;
    Some(picture.crop_imm(x as u32, y as u32, width as u32, height as u32))
}

/// `picture` at the card's size, as a JPEG.
#[cfg(any(target_os = "linux", windows, test))]
fn shrink(picture: &image::DynamicImage) -> Option<Vec<u8>> {
    let small = picture.thumbnail(WIDTH, u32::MAX).into_rgb8();
    let mut jpeg = Vec::new();
    small
        .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(
            &mut jpeg, 80,
        ))
        .ok()?;
    Some(jpeg)
}

#[cfg(test)]
mod tests {
    use super::{Area, WIDTH, cut, shrink};

    const BELOW_THE_BARS: Area = Area {
        left: 0.0,
        top: 0.1,
        width: 1.0,
        height: 0.9,
    };

    #[test]
    fn the_area_stays_inside_the_window() {
        let too_big = Area {
            height: 2.0,
            ..BELOW_THE_BARS
        };
        assert_eq!(
            too_big.within(1000.0, 500.0),
            Some((0.0, 50.0, 1000.0, 450.0))
        );
        for bad in [0.0, -1.0, f64::NAN] {
            let area = Area {
                width: bad,
                ..BELOW_THE_BARS
            };
            assert!(!area.within(1000.0, 500.0).is_some_and(|a| a.2 < 1.0));
        }
    }

    #[test]
    fn a_picture_is_cut_and_shrunk() {
        let window = image::DynamicImage::new_rgb8(2000, 1000);
        let page = cut(&window, BELOW_THE_BARS).unwrap();
        assert_eq!((page.width(), page.height()), (2000, 900));
        let small = image::load_from_memory(&shrink(&page).unwrap()).unwrap();
        assert_eq!(small.width(), WIDTH);
    }
}
