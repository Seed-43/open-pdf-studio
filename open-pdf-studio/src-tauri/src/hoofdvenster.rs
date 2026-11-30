//! The main window, made in code instead of from the config file, so it can
//! answer `window.open()` (WebView2 "new window" requests).
//!
//! An extension can then move a panel into a window of its own, which can be
//! dragged out of the app and onto another screen: it calls
//! `window.open('', 'name', 'popup=yes,width=..,height=..')` from a click and
//! moves its DOM into the window it gets back (both windows share one page
//! context, so the panel keeps working, events and all).
//!
//! Only that is allowed: one blank pop-up (`about:blank`) at a time, opened by
//! the page itself. Everything else a page asks for (a link with a target, a
//! URL to another site) is refused, as before.

use tauri::webview::NewWindowResponse;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// The label of the pop-up. One at a time, and the window-state plugin leaves
/// it alone (see `venstertoestand::herstel_plugin`).
pub const POPUP_LABEL: &str = "extensie-venster";

/// The config file says `create: false` for "main" (set in `lib.rs`); this
/// makes it, with the new-window handler. Call first in `setup`.
pub fn maak(app: &tauri::AppHandle) -> tauri::Result<()> {
    let Some(config) = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .cloned()
    else {
        return Ok(());
    };
    let handle = app.clone();
    WebviewWindowBuilder::from_config(app, &config)?
        .on_new_window(move |url, features| {
            if url.as_str() != "about:blank" || handle.get_webview_window(POPUP_LABEL).is_some() {
                return NewWindowResponse::Deny;
            }
            match WebviewWindowBuilder::new(&handle, POPUP_LABEL, WebviewUrl::External(url))
                .window_features(features)
                .title("Open PDF Studio")
                // No title bar: the page inside is a panel with its own bar (the
                // page drags the window by it).
                .decorations(false)
                .shadow(true)
                .build()
            {
                Ok(window) => NewWindowResponse::Create { window },
                Err(e) => {
                    log::warn!("[venster] pop-up could not be made: {e}");
                    NewWindowResponse::Deny
                }
            }
        })
        .build()?;
    Ok(())
}
