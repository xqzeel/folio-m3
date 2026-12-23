// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    unsafe {
        if std::env::var("GDK_BACKEND").is_err() {
            std::env::set_var("GDK_BACKEND", "wayland,x11");
        }
        // Enable hardware DMA-BUF compositing and 120Hz frame pacing in WebKitGTK
        if std::env::var("WEBKIT_DISABLE_DMABUF_RENDERER").is_err() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "0");
        }
        if std::env::var("CLUTTER_DEFAULT_FPS").is_err() {
            std::env::set_var("CLUTTER_DEFAULT_FPS", "120");
        }
    }
    app_lib::run();
}
